#!/usr/bin/env node
/**
 * Draws the Pixy Streams app icons without any image dependencies.
 *
 *   node scripts/make-icons.mjs
 *
 * Writes static/icons/*.png, static/icons/icon.svg and static/favicon.ico: an
 * ember-gradient rounded square with a dark play mark, the same mark the
 * header logo draws in CSS. PNGs are rendered with 4x4 supersampling and
 * encoded with node:zlib, so the output is reproducible on any machine.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "static", "icons");

const EMBER = [0xff, 0x6b, 0x35];
const AMBER = [0xff, 0x9a, 0x3c];
const INK = [0x1b, 0x0a, 0x03];
const STAGE = [0x07, 0x08, 0x0b];

/* ------------------------------------------------------------ geometry */

function insideRoundedSquare(x, y, inset, radius) {
  const min = inset;
  const max = 1 - inset;
  if (x < min || x > max || y < min || y > max) return false;
  const cx = Math.min(Math.max(x, min + radius), max - radius);
  const cy = Math.min(Math.max(y, min + radius), max - radius);
  return (x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2;
}

/** Play triangle centred optically (shifted right) and scaled around 0.5. */
function insideTriangle(x, y, scale) {
  const ax = 0.5 + (0.38 - 0.5) * scale + 0.02 * scale;
  const ay = 0.5 + (0.27 - 0.5) * scale;
  const bx = ax;
  const by = 0.5 + (0.73 - 0.5) * scale;
  const cx = 0.5 + (0.75 - 0.5) * scale + 0.02 * scale;
  const cy = 0.5;
  const sign = (px, py, qx, qy, rx, ry) => (px - rx) * (qy - ry) - (qx - rx) * (py - ry);
  const d1 = sign(x, y, ax, ay, bx, by);
  const d2 = sign(x, y, bx, by, cx, cy);
  const d3 = sign(x, y, cx, cy, ax, ay);
  const negative = d1 < 0 || d2 < 0 || d3 < 0;
  const positive = d1 > 0 || d2 > 0 || d3 > 0;
  return !(negative && positive);
}

function mix(a, b, t) {
  return a.map((value, i) => Math.round(value + (b[i] - value) * t));
}

/**
 * kind: "any"      rounded square on transparency (browser and desktop icons)
 *       "maskable" full-bleed square, mark inside the safe zone
 *       "apple"    full-bleed square (iOS applies its own mask)
 */
function render(size, kind) {
  const pixels = Buffer.alloc(size * size * 4);
  const samples = 4;
  const fullBleed = kind !== "any";
  const markScale = kind === "maskable" ? 0.72 : 1;

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const x = (px + (sx + 0.5) / samples) / size;
          const y = (py + (sy + 0.5) / samples) / size;
          let color = null;
          if (fullBleed || insideRoundedSquare(x, y, 0.04, 0.22)) {
            color = mix(EMBER, AMBER, (x + y) / 2);
            if (insideTriangle(x, y, markScale)) color = INK;
          }
          if (color) {
            r += color[0];
            g += color[1];
            b += color[2];
            a += 255;
          }
        }
      }
      const n = samples * samples;
      const offset = (py * size + px) * 4;
      const coverage = a / n;
      // Premultiplied average back to straight alpha.
      pixels[offset] = coverage ? Math.round((r / n) * (255 / coverage)) : 0;
      pixels[offset + 1] = coverage ? Math.round((g / n) * (255 / coverage)) : 0;
      pixels[offset + 2] = coverage ? Math.round((b / n) * (255 / coverage)) : 0;
      pixels[offset + 3] = Math.round(coverage);
    }
  }
  return pixels;
}

/* ------------------------------------------------------------ encoders */

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(body) >>> 0);
  return Buffer.concat([length, body, crc]);
}

function png(size, pixels) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 6; // RGBA
  const rows = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    rows[y * (size * 4 + 1)] = 0; // no filter
    pixels.copy(rows, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", zlib.deflateSync(rows, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** A single-image .ico that embeds a PNG, which every current browser reads. */
function ico(size, pngData) {
  const header = Buffer.from([0, 0, 1, 0, 1, 0]);
  const entry = Buffer.alloc(16);
  entry[0] = size >= 256 ? 0 : size;
  entry[1] = size >= 256 ? 0 : size;
  entry.writeUInt16LE(1, 4); // planes
  entry.writeUInt16LE(32, 6); // bits per pixel
  entry.writeUInt32LE(pngData.length, 8);
  entry.writeUInt32LE(header.length + entry.length, 12);
  return Buffer.concat([header, entry, pngData]);
}

/* ------------------------------------------------------------ output */

mkdirSync(OUT, { recursive: true });

const targets = [
  ["icon-192.png", 192, "any"],
  ["icon-512.png", 512, "any"],
  ["maskable-512.png", 512, "maskable"],
  ["apple-touch-icon.png", 180, "apple"],
];

for (const [name, size, kind] of targets) {
  writeFileSync(path.join(OUT, name), png(size, render(size, kind)));
  console.log(`✓ static/icons/${name}`);
}

writeFileSync(path.join(ROOT, "static", "favicon.ico"), ico(32, png(32, render(32, "any"))));
console.log("✓ static/favicon.ico");

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ff6b35"/>
      <stop offset="1" stop-color="#ff9a3c"/>
    </linearGradient>
  </defs>
  <rect x="2.5" y="2.5" width="59" height="59" rx="14" fill="url(#g)"/>
  <path d="M25.6 17.3v29.4L49.3 32z" fill="#1b0a03"/>
</svg>
`;
writeFileSync(path.join(OUT, "icon.svg"), svg);
console.log("✓ static/icons/icon.svg");
void STAGE;
