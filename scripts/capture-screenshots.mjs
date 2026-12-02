#!/usr/bin/env node
/**
 * Captures the README screenshots from a running build, with no npm packages.
 *
 *   hugo server --environment production --port 1314 \
 *     --baseURL http://localhost:1314/pixy-streams/ --appendPort=false
 *   node scripts/capture-screenshots.mjs [--base=http://localhost:1314/pixy-streams/]
 *
 * Writes JPEGs to docs/screenshots/. Reduced motion is emulated so the billboard
 * and hover effects are never caught mid-animation. Needs Chrome or Edge.
 */

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "docs", "screenshots");
const BASE = (process.argv.find((arg) => arg.startsWith("--base="))?.slice(7) || "http://localhost:1314/pixy-streams/").replace(/\/?$/, "/");
const DEBUG_PORT = 9333;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const browserPath = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "google-chrome",
  "chromium",
].filter(Boolean).find((candidate) =>
  candidate.includes("/") ? existsSync(candidate) : spawnSync(candidate, ["--version"], { stdio: "ignore" }).status === 0,
);

if (!browserPath) {
  console.error("✗ Chrome or Edge not found (set CHROME_PATH).");
  process.exit(1);
}

const shots = [
  { file: "home.jpg", path: "", width: 1440, height: 900 },
  { file: "title.jpg", path: "tv/", width: 1440, height: 900, pick: "#trending .rail-card" },
  { file: "books.jpg", path: "books/", width: 1440, height: 900, scrollTo: "#audiobooks" },
  { file: "audiobook.jpg", path: "books/pride-and-prejudice-austen/", width: 1440, height: 900, scrollTo: "#listen" },
  { file: "mobile.jpg", path: "", width: 390, height: 844, mobile: true },
];

function connect(url) {
  const ws = new WebSocket(url);
  let id = 0;
  const pending = new Map();
  const listeners = new Set();
  ws.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    } else if (message.method) {
      listeners.forEach((listener) => listener(message));
    }
  });
  const ready = new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  const send = async (method, params = {}) => {
    await ready;
    const current = ++id;
    return new Promise((resolve, reject) => {
      pending.set(current, { resolve, reject });
      ws.send(JSON.stringify({ id: current, method, params }));
    });
  };
  const once = (method, timeout = 20_000) =>
    new Promise((resolve) => {
      const timer = setTimeout(() => { listeners.delete(handler); resolve(null); }, timeout);
      const handler = (message) => {
        if (message.method !== method) return;
        clearTimeout(timer);
        listeners.delete(handler);
        resolve(message);
      };
      listeners.add(handler);
    });
  return { send, once, close: () => ws.close() };
}

const profile = mkdtempSync(path.join(tmpdir(), "pixy-shots-"));
const browser = spawn(browserPath, [
  "--headless=new",
  "--disable-gpu",
  "--hide-scrollbars",
  "--mute-audio",
  "--no-first-run",
  "--no-default-browser-check",
  `--user-data-dir=${profile}`,
  `--remote-debugging-port=${DEBUG_PORT}`,
  "about:blank",
], { stdio: "ignore" });

let cdp;
try {
  let target;
  for (let attempt = 0; attempt < 40 && !target; attempt++) {
    await sleep(250);
    try {
      const targets = await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json/list`)).json();
      target = targets.find((entry) => entry.type === "page");
    } catch {
      // The browser is still starting.
    }
  }
  if (!target) throw new Error("could not reach the browser's debugging port");

  cdp = connect(target.webSocketDebuggerUrl);
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Emulation.setEmulatedMedia", {
    features: [
      { name: "prefers-reduced-motion", value: "reduce" },
      { name: "prefers-color-scheme", value: "dark" },
    ],
  });
  mkdirSync(OUT, { recursive: true });

  const evaluate = async (expression) =>
    (await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.value;

  for (const shot of shots) {
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: shot.width,
      height: shot.height,
      deviceScaleFactor: 1,
      mobile: Boolean(shot.mobile),
    });
    let url = new URL(shot.path, BASE).href;
    const loaded = cdp.once("Page.loadEventFired");
    await cdp.send("Page.navigate", { url });
    await loaded;

    if (shot.pick) {
      const href = await evaluate(`document.querySelector(${JSON.stringify(shot.pick)})?.href || ""`);
      if (href) {
        url = href;
        const next = cdp.once("Page.loadEventFired");
        await cdp.send("Page.navigate", { url });
        await next;
      }
    }
    if (shot.scrollTo) {
      await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(shot.scrollTo)}); if (el) window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 90); })()`);
    }

    // Let lazy artwork arrive, then wait (up to 8 s) for images that are
    // actually inside the viewport to decode. Lazy images off to the side of a
    // horizontal rail never start loading, so they are left out.
    await sleep(3500);
    await evaluate(`Promise.race([
      Promise.all([...document.images].filter((img) => {
        const box = img.getBoundingClientRect();
        return box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth;
      }).map((img) => img.decode().catch(() => {}))),
      new Promise((resolve) => setTimeout(resolve, 8000)),
    ])`);
    await sleep(500);

    const { data } = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 82 });
    const file = path.join(OUT, shot.file);
    writeFileSync(file, Buffer.from(data, "base64"));
    console.log(`✓ docs/screenshots/${shot.file}  ${shot.width}×${shot.height}  ${url}`);
  }
} catch (error) {
  console.error(`✗ ${error.message}`);
  process.exitCode = 1;
} finally {
  cdp?.close();
  browser.kill();
  await sleep(500);
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* profile cleanup is best effort */ }
}
