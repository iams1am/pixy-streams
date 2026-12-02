/**
 * Free books and audiobooks.
 *
 *   Books       Project Gutenberg metadata through Gutendex (gutendex.com).
 *               Only titles Gutenberg marks as not under copyright in the US
 *               (`copyright: false`). Reading and downloads link to
 *               gutenberg.org itself; nothing is copied or re-hosted.
 *   Audiobooks  LibriVox recordings, which LibriVox dedicates to the public
 *               domain. A recording is attached to a book only when its text
 *               source points at the same Gutenberg ebook number (or, failing
 *               that, the same title and author). Chapters stream from the
 *               Internet Archive, where LibriVox hosts them.
 *
 * Both services are free and volunteer-run, so requests are sequential and
 * spaced out, and audiobook matches are cached between runs.
 */

import { shorten, stripHtml, uniqueSlugFactory } from "../lib/text-utils.mjs";

const GUTENDEX = "https://gutendex.com/books/";
const LIBRIVOX = "https://librivox.org/api/feed/audiobooks/";
const OPEN_LIBRARY = "https://openlibrary.org/search.json";
const OPEN_LIBRARY_COVERS = "https://covers.openlibrary.org/b/id";
const COVER_LOOKUPS = 220;
const COVER_CACHE_DAYS = 90;
const COVER_MATCHER_VERSION = 2;
/* Open Library's first hit is sometimes a blank scan, a library binding or
   another book's jacket. Keyed by Gutenberg id: a cover id swaps in a better
   scan of the same work, while 0 keeps the typographic fallback (or LibriVox
   album art). Recheck before removing an entry. */
const COVER_OVERRIDES = new Map([
  [1497, 15223028], // blank library binding; use the 2019 edition jacket
  [6593, 14980965], // blank cloth scan; use the 1963 edition jacket
  [8492, 15282245], // blank white scan; use the 2015 edition jacket
  [63469, 0], // blank cloth scan
  [78009, 0], // blank cloth scan
  [78053, 0], // cover belongs to another book
]);
const SPACING_MS = 700;
const GUTENDEX_TIMEOUT_MS = 30_000;
/* Popular English pages are cached by Gutendex and answer in well under a
   second; filtered queries (topic, copyright, mime type) are uncached and can
   take a minute or fail. So shelves are built locally from subjects. */
const POPULAR_PAGES = 6;
const AUDIO_LOOKUPS = 48;
const AUDIO_CACHE_DAYS = 30;
/* Bump when the LibriVox matching rules change, so cached misses are retried. */
const AUDIO_MATCHER_VERSION = 2;
const MAX_CHAPTERS = 150;

/** Shelves become rails on /books/. `match` runs against Gutenberg subjects and bookshelves. */
export const BOOK_SHELVES = [
  { list: "popular", label: "Most read" },
  { list: "scifi", label: "Science fiction & fantasy", match: /science fiction|fantasy|utopias|time travel|imaginary voyages/i },
  { list: "mystery", label: "Mystery & detective", match: /detective|mystery|crime|murder|sherlock/i },
  { list: "adventure", label: "Adventure", match: /adventure|sea stories|pirates|voyages|robinsonades|western/i },
  { list: "horror", label: "Horror & gothic", match: /horror|gothic|ghost|vampire|supernatural/i },
  { list: "romance", label: "Romance", match: /love stories|romance|courtship/i },
  { list: "children", label: "Children's classics", match: /children|juvenile/i },
  { list: "drama", label: "Plays & drama", match: /drama|tragedies|comedies|plays/i },
  { list: "philosophy", label: "Philosophy & ideas", match: /philosophy|ethics|political science|psychology/i },
  { list: "poetry", label: "Poetry", match: /poetry|poems/i },
];

const GENRE_RULES = [
  [/science fiction|fantasy|utopia|time travel/i, "Sci-Fi & Fantasy"],
  [/detective|mystery|crime|murder/i, "Mystery"],
  [/horror|gothic|ghost|vampire|supernatural/i, "Horror"],
  [/adventure|sea stories|pirates|voyages/i, "Adventure"],
  [/love stories|romance|courtship/i, "Romance"],
  [/children|juvenile/i, "Children's"],
  [/philosophy|ethics|political science/i, "Philosophy"],
  [/poetry|poems/i, "Poetry"],
  [/drama|tragedies|comedies|plays/i, "Drama"],
  [/humor|humorous|satire/i, "Humour"],
  [/history|historical/i, "History"],
  [/war\b|world war/i, "War"],
  [/biography|autobiography|memoir/i, "Biography"],
  [/fiction|novel/i, "Fiction"],
];

const https = (value) => {
  if (typeof value !== "string" || !value) return "";
  const upgraded = value.replace(/^http:\/\//i, "https://");
  try {
    return new URL(upgraded).protocol === "https:" ? upgraded : "";
  } catch {
    return "";
  }
};

/** "Doyle, Arthur Conan" → "Arthur Conan Doyle"; "Wells, H. G. (Herbert George)" → "H. G. Wells". */
export function personName(raw) {
  const name = stripHtml(raw).replace(/\s*\([^)]*\)\s*/g, " ").replace(/\s+/g, " ").trim();
  const comma = name.indexOf(", ");
  if (comma < 0) return name;
  const last = name.slice(0, comma);
  const rest = name.slice(comma + 2).replace(/,\s*(Sir|Baron|Lord|Jr\.?|Sr\.?)$/i, "");
  return `${rest} ${last}`.trim();
}

/** Gutenberg titles carry alternates after a semicolon and sometimes line breaks. */
export function splitTitle(raw) {
  const full = stripHtml(String(raw || "").replace(/[\r\n]+/g, " "));
  const main = full.split(/;\s*/)[0].replace(/[:,]\s*$/, "").trim();
  return { title: main || full, full };
}

export function bookGenres(book) {
  const haystack = [...(book.subjects || []), ...(book.bookshelves || [])].join(" | ");
  const genres = [];
  for (const [pattern, label] of GENRE_RULES) {
    if (pattern.test(haystack) && !genres.includes(label)) genres.push(label);
    if (genres.length === 3) break;
  }
  return genres.length ? genres : ["Classic"];
}

/** Dictionaries, indexes and similar references are not something to "watch next". */
export function isReferenceWork(book) {
  const haystack = [book.title || "", ...(book.subjects || []), ...(book.bookshelves || [])].join(" | ");
  return /dictionar|encyclop|thesaurus|glossar|gazetteer|concordance|index of the project gutenberg|catalog(ue)? of/i.test(haystack);
}

/** Lower-case title without a leading article, punctuation or "(version 2)". */
export function comparableTitle(value) {
  return stripHtml(value)
    .toLowerCase()
    .replace(/\(version \d+\)/g, "")
    .replace(/^(the|a|an)\s+/, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function lifespan(author) {
  if (!author) return "";
  const born = author.birth_year;
  const died = author.death_year;
  if (born && died) return `${born < 0 ? `${-born} BC` : born}–${died < 0 ? `${-died} BC` : died}`;
  return "";
}

/** Gutenberg ebook number from a LibriVox text-source URL, if it has one. */
export function gutenbergIdFromUrl(url) {
  const match = String(url || "").match(/gutenberg\.org\/(?:etext|ebooks|files|cache\/epub)\/(\d+)/i);
  return match ? Number(match[1]) : null;
}

function normaliseAudiobook(book) {
  const sections = (book.sections || [])
    .map((section, index) => ({
      n: Number(section.section_number) || index + 1,
      title: stripHtml(section.title) || `Chapter ${index + 1}`,
      url: https(section.listen_url),
      seconds: Number(section.playtime) || 0,
      reader: stripHtml(section.readers?.[0]?.display_name || ""),
    }))
    .filter((section) => /^https:\/\/([a-z0-9-]+\.)*archive\.org\//i.test(section.url))
    .slice(0, MAX_CHAPTERS);
  if (!sections.length) return null;

  const archiveId = String(book.url_iarchive || "").match(/archive\.org\/details\/([^/?#]+)/i)?.[1] || "";
  const readers = [...new Set(sections.map((section) => section.reader).filter(Boolean))];
  return {
    librivox_id: String(book.id),
    title: stripHtml(book.title),
    url: https(book.url_librivox),
    archive_url: https(book.url_iarchive),
    cover: archiveId ? `https://archive.org/services/img/${encodeURIComponent(archiveId)}` : "",
    total_time: book.totaltime || "",
    total_seconds: Number(book.totaltimesecs) || 0,
    chapters: sections.length,
    readers: readers.slice(0, 6),
    solo: readers.length === 1,
    sections,
    checked_at: new Date().toISOString(),
  };
}

async function findAudiobook({ fetchJson, sleep }, item) {
  // LibriVox titles often drop a leading article ("Adventures of Sherlock
  // Holmes"), so search without it and compare normalised titles.
  const bare = stripHtml(item.title).replace(/^(the|a|an)\s+/i, "");
  const query = new URLSearchParams({ format: "json", extended: "1", limit: "10", title: `^${bare}` });
  let payload;
  try {
    payload = await fetchJson(`${LIBRIVOX}?${query}`, { retries: 1 });
  } catch {
    return null; // LibriVox answers 404 when nothing matches
  } finally {
    await sleep(SPACING_MS);
  }
  const books = Array.isArray(payload?.books) ? payload.books : [];
  const lastName = item.author.split(" ").pop()?.toLowerCase() || "";
  const wanted = comparableTitle(item.title);
  const english = (book) => String(book.language || "").toLowerCase() === "english";
  const byAuthor = (book) => (book.authors || []).some((author) => String(author.last_name || "").toLowerCase() === lastName);
  const exact =
    books.find((book) => english(book) && gutenbergIdFromUrl(book.url_text_source) === item.gutenberg_id) ||
    books.find((book) => english(book) && byAuthor(book) && comparableTitle(book.title) === wanted);
  return exact ? normaliseAudiobook(exact) : null;
}

export async function booksCatalog({ fetchJson, sleep, previous }) {
  const get = async (url) => {
    // Gutendex is volunteer-run and sometimes answers 503 under load, so each
    // page gets several attempts with a growing pause between them.
    const data = await fetchJson(url, { timeoutMs: GUTENDEX_TIMEOUT_MS, retries: 3, backoff: 2500 });
    await sleep(SPACING_MS);
    return data;
  };

  const cached = new Map((previous?.items || []).map((item) => [item.gutenberg_id, item]));
  const raw = new Map();
  const listsById = new Map();
  let pagesLoaded = 0;
  let pagesWanted = POPULAR_PAGES;

  for (let page = 1; page <= POPULAR_PAGES; page++) {
    const params = new URLSearchParams({ languages: "en" });
    if (page > 1) params.set("page", String(page));
    let payload;
    try {
      payload = await get(`${GUTENDEX}?${params}`);
    } catch (error) {
      if (page === 1) throw error; // no first page means no catalogue
      continue; // a missing page only costs depth; try the next one
    }
    pagesLoaded++;
    for (const book of payload?.results || []) {
      // Public domain in the US, a real text, and readable as HTML on gutenberg.org.
      if (!book || book.copyright !== false || book.media_type !== "Text") continue;
      if (isReferenceWork(book)) continue;
      if (!book.formats || !(book.formats["text/html"] || book.formats["text/html; charset=utf-8"])) continue;
      if (raw.has(book.id)) continue;
      raw.set(book.id, book);

      const haystack = [...(book.subjects || []), ...(book.bookshelves || [])].join(" | ");
      const lists = BOOK_SHELVES.filter((shelf) => shelf.match && shelf.match.test(haystack)).map((shelf) => shelf.list);
      listsById.set(book.id, lists);
    }
    if (!payload?.next) {
      pagesWanted = page; // the catalogue really ends here
      break;
    }
  }

  if (!raw.size) throw new Error("Gutendex returned no books");

  const nextSlug = uniqueSlugFactory();
  const items = [...raw.values()]
    .sort((a, b) => (b.download_count || 0) - (a.download_count || 0))
    .map((book) => {
      const { title, full } = splitTitle(book.title);
      const author = book.authors?.[0] ? personName(book.authors[0].name) : "Anonymous";
      const genres = bookGenres(book);
      const formats = book.formats || {};
      const summary = stripHtml((book.summaries || [])[0] || "").replace(/\s*\(This is an automatically generated summary\.\)\s*$/i, "");
      // Gutenberg's own cover images are not hotlinked (gutenberg.org answers
      // automated and embedded requests with 503s); Open Library or the
      // LibriVox album art fill this in below, or the typographic cover shows.
      const cover = "";
      return {
        slug: nextSlug(`${title} ${author.split(" ").pop() || ""}`.trim()),
        id: `gutenberg-${book.id}`,
        gutenberg_id: book.id,
        title,
        original_title: full !== title ? full : "",
        author,
        author_years: lifespan(book.authors?.[0]),
        kind: "book",
        year: null,
        score: null,
        overview: shorten(summary, 520),
        poster: cover,
        poster_small: "",
        backdrop: "",
        accent: "",
        genres,
        subjects: (book.subjects || []).slice(0, 8).map((subject) => stripHtml(subject)),
        languages: book.languages || [],
        meta: [author, genres[0]].filter(Boolean).join(" · "),
        badge: "",
        downloads: book.download_count || 0,
        read_url: https(formats["text/html"] || formats["text/html; charset=utf-8"] || ""),
        epub_url: https(formats["application/epub+zip"] || ""),
        kindle_url: https(formats["application/x-mobipocket-ebook"] || ""),
        text_url: https(formats["text/plain; charset=utf-8"] || formats["text/plain; charset=us-ascii"] || ""),
        has_audio: false,
        audiobook: null,
        lists: listsById.get(book.id) || [],
        source: "Project Gutenberg",
        source_url: `https://www.gutenberg.org/ebooks/${book.id}`,
        rights: "Public domain in the USA (Project Gutenberg)",
      };
    });

  /* A partial refresh must never shrink the library: when some popular pages
     failed, books from the previous build that were not seen this time are
     carried over unchanged (they are still public domain). */
  let carried = 0;
  if (pagesLoaded < pagesWanted && previous?.items?.length) {
    const seenIds = new Set(items.map((item) => item.gutenberg_id));
    const usedSlugs = new Set(items.map((item) => item.slug));
    for (const old of previous.items) {
      if (!old?.gutenberg_id || seenIds.has(old.gutenberg_id) || usedSlugs.has(old.slug)) continue;
      items.push({ ...old, lists: (old.lists || []).filter((list) => list !== "popular") });
      usedSlugs.add(old.slug);
      carried++;
    }
    items.sort((a, b) => (b.downloads || 0) - (a.downloads || 0));
  }
  if (previous?.items?.length && items.length < previous.items.length * 0.5) {
    throw new Error(`only ${items.length} books this run against ${previous.items.length} cached; keeping the cache`);
  }

  /* Covers and first-publication years from Open Library. Gutenberg's own cover
     images are hotlink-hostile (it answers with 503s), while the Open Library
     Covers API is meant for exactly this and serves from the Internet Archive.
     Lookups by cover id are not rate limited; search results are cached. */
  const coverFresh = (stamp) => stamp && Date.now() - Date.parse(stamp) < COVER_CACHE_DAYS * 86_400_000;
  const searchOpenLibrary = async (params) => {
    try {
      const payload = await fetchJson(`${OPEN_LIBRARY}?${params}`, { retries: 1 });
      return Array.isArray(payload?.docs) ? payload.docs : [];
    } catch {
      return null;
    } finally {
      await sleep(Math.round(SPACING_MS / 2));
    }
  };
  let coverLookups = 0;
  for (const item of items) {
    const old = cached.get(item.gutenberg_id);
    const cachedHit = old && coverFresh(old.ol_checked_at) && (old.ol_matcher === COVER_MATCHER_VERSION || old.ol_cover_id);
    let hit = null;
    if (cachedHit) {
      hit = { cover: old.ol_cover_id || 0, year: old.year || null, key: old.ol_key || "" };
    } else if (coverLookups < COVER_LOOKUPS) {
      coverLookups++;
      const lastName = item.author !== "Anonymous" ? item.author.split(" ").pop() || "" : "";
      const fields = "key,cover_i,first_publish_year";
      // Exact title plus author first, then a looser keyword search.
      const strict = new URLSearchParams({ title: item.title, limit: "1", fields });
      if (lastName) strict.set("author", lastName);
      let docs = await searchOpenLibrary(strict);
      let doc = docs?.[0];
      if (docs && !doc?.cover_i) {
        const loose = new URLSearchParams({ q: `${item.title} ${lastName}`.trim(), limit: "5", fields });
        const more = await searchOpenLibrary(loose);
        doc = more?.find((candidate) => candidate.cover_i) || doc;
        if (more) docs = more;
      }
      hit = docs ? { cover: Number(doc?.cover_i) || 0, year: Number(doc?.first_publish_year) || null, key: doc?.key || "" } : null;
    }
    item.ol_checked_at = hit ? (cachedHit ? old.ol_checked_at : new Date().toISOString()) : "";
    item.ol_matcher = COVER_MATCHER_VERSION;
    if (!hit) continue;
    item.ol_cover_id = hit.cover || 0;
    item.ol_key = hit.key || "";
    if (hit.cover) {
      item.poster = `${OPEN_LIBRARY_COVERS}/${hit.cover}-L.jpg`;
      item.poster_small = `${OPEN_LIBRARY_COVERS}/${hit.cover}-M.jpg`;
    }
    if (COVER_OVERRIDES.has(item.gutenberg_id)) {
      const replacement = COVER_OVERRIDES.get(item.gutenberg_id);
      item.poster = replacement ? `${OPEN_LIBRARY_COVERS}/${replacement}-L.jpg` : "";
      item.poster_small = replacement ? `${OPEN_LIBRARY_COVERS}/${replacement}-M.jpg` : "";
      item.ol_cover_id = replacement;
    }
    // A first-publication year after the author's death usually means a later
    // edition or translation matched; keep it out of the metadata then.
    const died = Number(String(item.author_years).split("–")[1]) || 0;
    if (hit.year && (!died || hit.year <= died + 5)) item.year = hit.year;
    item.meta = [item.author, item.year || "", item.genres[0]].filter(Boolean).join(" · ");
  }

  /* Popular list is the top of the download ranking, whatever shelf it came from. */
  items.slice(0, 24).forEach((item) => {
    if (!item.lists.includes("popular")) item.lists.unshift("popular");
  });

  /* Audiobooks: reuse fresh matches, look up the most-read books first. */
  const fresh = (stamp) => stamp && Date.now() - Date.parse(stamp) < AUDIO_CACHE_DAYS * 86_400_000;
  let lookups = 0;
  for (const item of items) {
    const old = cached.get(item.gutenberg_id);
    const sameMatcher = old?.audio_matcher === AUDIO_MATCHER_VERSION || Boolean(old?.audiobook);
    if (old && sameMatcher && (old.audiobook || old.audio_checked_at) && fresh(old.audiobook?.checked_at || old.audio_checked_at)) {
      item.audiobook = old.audiobook || null;
      item.audio_checked_at = old.audio_checked_at || old.audiobook?.checked_at || "";
      item.audio_matcher = AUDIO_MATCHER_VERSION;
    } else if (lookups < AUDIO_LOOKUPS) {
      lookups++;
      item.audiobook = await findAudiobook({ fetchJson, sleep }, item);
      item.audio_checked_at = new Date().toISOString();
      item.audio_matcher = AUDIO_MATCHER_VERSION;
    } else if (old?.audiobook) {
      item.audiobook = old.audiobook;
      item.audio_checked_at = old.audio_checked_at || "";
    }
    item.has_audio = Boolean(item.audiobook);
    if (item.has_audio && !item.poster && item.audiobook.cover) {
      item.poster = item.audiobook.cover; // LibriVox album art from the Internet Archive
    }
    if (item.has_audio) {
      item.badge = "Audiobook";
      if (!item.lists.includes("audiobooks")) item.lists.push("audiobooks");
      item.meta = [item.author, `Audiobook ${item.audiobook.total_time}`.trim()].filter(Boolean).join(" · ");
    }
  }

  return {
    source: "Project Gutenberg",
    source_url: "https://www.gutenberg.org",
    attribution: "Books from Project Gutenberg via Gutendex; audiobooks from LibriVox, hosted by the Internet Archive.",
    shelves: BOOK_SHELVES.map(({ list, label }) => ({ list, label })),
    generated_at: new Date().toISOString(),
    partial: pagesLoaded < pagesWanted,
    pages: { loaded: pagesLoaded, wanted: pagesWanted, carried },
    count: items.length,
    audiobooks: items.filter((item) => item.has_audio).length,
    items,
  };
}
