# Modernization plan: a free, open-source streaming front end

**Status:** in progress (started 2026-12-02)
**Goal:** make Pixy Streams look and feel like a modern streaming app, add more
free and legal things to watch, read and listen to, and keep the site static,
secure and free to host.

## What stays the same

- **Static site, no backend.** Hugo builds every page; GitHub Pages hosts it.
  Catalogue data is fetched at build time by `scripts/fetch-catalog.mjs`, so API
  keys never reach the browser and visitors' IP addresses are not sent to
  metadata providers just by opening a page.
- **Fonts.** Inter (interface and body) and Space Grotesk (display), self-hosted
  as variable WOFF2.
- **The rights model.** Only content with a recorded rights basis plays on the
  site. Everything else links to the service that holds the rights. No pirate
  embeds, scrapers or "free movie" mirror sites, ever.
- **Zero npm dependencies** for the site and its scripts.

## 1. Design system: "Pixy Cinema"

| Area | Before | After |
|---|---|---|
| Theme | Light by default, blue/orange template look | Dark, cinematic by default; light theme kept as an option |
| Surfaces | Flat white cards with borders | Layered ink surfaces, glass header and panels, soft depth |
| Accent | Blue links, orange buttons | One ember accent (`#ff6b35` → amber gradient) for actions, progress and focus |
| Type | Fixed sizes | Fluid scale with `clamp()`; tight display tracking |
| Motion | Basic hover lifts | Spring easing, card hover zoom, cross-page view transitions; all off under `prefers-reduced-motion` |

## 2. Layout patterns

- **Header:** transparent over artwork, turns into frosted glass on scroll.
- **Billboard:** a full-bleed rotating hero of featured titles with backdrop
  art, play/details actions, progress dots and a pause control (auto-rotation
  stops for reduced motion and while focused or hovered).
- **Rails:** edge-to-edge rows with peeking cards, overlay arrows on desktop,
  native swipe on touch, hover-zoom cards with metadata.
- **Top 10:** a numbered rail built from the trending lists.
- **Continue watching:** progress bars on cards (existing local-only history).
- **Title pages:** backdrop-led layout with poster, metadata pills, primary
  action chosen by the playback state, episodes and "More like this".
- **Mobile:** a bottom tab bar (Home, Search, Free, My List), like streaming
  apps, plus the existing menu drawer.

## 3. Free and legal content sources (no backend needed)

| Vertical | Source | Key | What visitors get |
|---|---|---|---|
| Free films | Internet Archive, cross-checked with Wikidata copyright status | none | Full films in the built-in player (pinned MP4) |
| Open movies | Blender Studio open films (CC BY) | none | Official embeds |
| TV series | TVmaze (CC BY-SA) | none | Posters, ratings, summaries, episode guides, official network links |
| Movies | TMDB | free key, stored as a GitHub secret | Artwork, trailers, where to watch, including free-with-ads services |
| Anime | AniList | none | Seasonal and top anime, trailers, official streaming links |
| Books | Project Gutenberg via Gutendex | none | Read online or download EPUB from gutenberg.org |
| Audiobooks | LibriVox (public-domain recordings) | none | Chapter player on the site, streamed from archive.org |
| Sports | ESPN scoreboards, TheSportsDB | none (test key) | Fixtures, scores, official highlight videos |
| Live channels | Official broadcaster YouTube live streams | none | Embedded official live news (later phase) |

Rules for every source:

1. The source must publish the content itself, or hold the rights, or state a
   licence that allows embedding (public domain, Creative Commons, official
   embed player).
2. Text from APIs is stripped to plain text at build time; URLs must be HTTPS.
3. A failed or rate-limited source keeps its previous JSON, so a build never
   ships an empty catalogue.
4. Attribution for every source appears in the footer and on the relevant pages.

### Free films: two-source rights check

A film is added to the free library only when **both** sources agree:

- the Internet Archive item declares a public-domain or CC0 licence, **and**
- the Wikidata item that names that exact Archive identifier has the copyright
  status "public domain", with United States jurisdiction where stated.

The exact MP4 file is pinned from the Archive's file list. The evidence URLs
for both sources are stored with each record and shown on the watch page.
Records produced this way are labelled as machine-checked, separate from the
hand-reviewed registry, and limited to the US region.

## 4. Security

- No secrets in the repository or the build output (existing scans stay).
- A Content Security Policy in a `<meta>` tag: scripts from the site only (the
  first-paint theme script is allowed by hash), images and media only from the
  catalogue hosts, frames only from official players, no plugins, no form posts
  to other origins.
- `Referrer-Policy: strict-origin-when-cross-origin`, `rel="noopener
  noreferrer"` on external links, sandboxed and lazy official iframes.
- GitHub Actions: least-privilege permissions, actions pinned to commit SHAs,
  no persisted checkout credentials, Dependabot updates for actions.
- A post-build check fails if any image, media or frame host is missing from
  the CSP allowlist, so a new source cannot silently break or widen it.
- GitHub Pages cannot send custom headers, so `frame-ancestors` and HSTS are
  not available there; a custom domain behind Cloudflare can add them later.

## 5. Publishing

- Installable web app: manifest, maskable icons, theme colour.
- GitHub Pages deployment via the existing workflow (daily catalogue refresh).
- Optional custom domain: add a `CNAME`, update `baseURL`, keep HTTPS on.

## Phases

| Phase | Scope | Status |
|---|---|---|
| A | Design system, header, billboard, rails, cards, title and watch pages, mobile tab bar | done |
| B | TVmaze TV catalogue without a TMDB key (posters, backdrops capped at 650 KB, episode guides) | done |
| C | Books and audiobooks (Gutendex + Open Library covers + LibriVox) with an audio player | done |
| D | Security hardening (CSP with Trusted Types, CSP host check, pinned actions, Dependabot) and the web app manifest | done |
| E | Free-film expansion with the two-source rights check | next |
| F | Open movies, NASA videos, official live channels, sports highlights | next |
| G | Optional: client-side search across the full Gutenberg and TVmaze catalogues | later |

### Notes from the build

- Gutenberg's own cover images answer embedded requests with 503s, so covers
  come from the Open Library Covers API (served by the Internet Archive), then
  LibriVox album art, then the typographic cover.
- Gutendex filter queries are uncached and slow; shelves are built locally from
  the popular pages. A failed page is retried, books from the previous build are
  carried over, and a run that would shrink the library by more than half keeps
  the cache instead.
- TVmaze serves backdrops only at full size (some near 2 MB); each candidate is
  sized with a HEAD request and the first under 650 KB is used.
