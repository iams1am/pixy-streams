# Pixy Streams

**A static discovery site for films, TV series, anime, books, audiobooks and sport.**

Pixy Streams brings catalogue metadata, artwork, trailers and where-to-watch
links into one interface. It plays public-domain films and audiobooks, links
public-domain books to Project Gutenberg, and reports sports fixtures and
scores from public scoreboards. It does not host, mirror or embed copyrighted
video from unofficial sources, and it never presents a score as a live stream.

The site is built with Hugo and deployed to GitHub Pages. There is no
application server, account system or analytics; personal lists, watch progress
and preferences stay in the visitor's browser.

## Features

| Area | What it provides |
|---|---|
| Catalogue | Films, TV series, anime, books and sports in one responsive interface, with artwork, ratings, genres, trailers and where-to-watch links |
| Free films | A verified public-domain library on `/watch/`, native HTML5 playback, resume prompts and a Continue Watching rail |
| Books and audio | Project Gutenberg reading links, Open Library covers, and a LibriVox chapter player with saved position |
| Sport | Fixtures, results and score states from public scoreboards, per-event pages, local kick-off times and calendar exports |
| Search | A build-time index with original-title matching, accent folding, in-place match highlighting, type filters, genre discovery and recent searches |
| Personalization | My List, watch history, audiobook progress, recent searches and theme choice, all stored locally |
| Delivery | Static HTML, self-hosted variable fonts, an app manifest, a strict Content Security Policy and no client-side framework |

## Stack

| Piece | Choice |
|---|---|
| Static site generator | Hugo extended 0.154+ |
| Theme | `alert`, a custom theme in `themes/alert/` |
| Styling | Hand-written CSS with light and dark tokens; no framework |
| Hosting | GitHub Pages, built and published by GitHub Actions |
| Catalogue build | `node scripts/fetch-catalog.mjs`, using Node built-ins only |
| Data | TMDB, TVmaze, AniList, Gutendex/Project Gutenberg, Open Library, LibriVox and ESPN/TheSportsDB |
| Fonts | Inter and Space Grotesk, self-hosted variable WOFF2 under the SIL Open Font License |
| Security | Content Security Policy with Trusted Types, Subresource Integrity and pinned CI actions |

## Quick start

### Requirements

- Hugo extended 0.154 or newer
- Node.js 22 or newer for catalogue refreshes and the check scripts
- Chrome or Edge for the headless browser test

There is no `npm install` step. The scripts use Node built-ins and the generated
catalogue is committed, so a plain `hugo` build works without Node or network
access.

### Local preview

```bash
git clone https://github.com/iams1am/pixy-streams.git
cd pixy-streams
hugo server -D
```

The development server prints the local URL, normally
<http://localhost:1313/>. For a production build:

```bash
hugo --gc --minify
```

The output is written to `public/`. Internal links use the site base path, so
the same build works from a project subpath such as `/pixy-streams/`.

### Refresh the catalogue

```bash
node scripts/fetch-catalog.mjs                  # all verticals
node scripts/fetch-catalog.mjs --only=anime     # one vertical
node scripts/fetch-catalog.mjs --only=movies    # films (needs a TMDB key)
node scripts/fetch-catalog.mjs --only=series    # TV (TMDB, or TVmaze without a key)
node scripts/fetch-catalog.mjs --only=books     # Gutenberg, Open Library and LibriVox
node scripts/fetch-catalog.mjs --status         # coverage report, no writes
```

## Configuration

Configuration is read from the environment and, when present, a local `.env`
file. Copy `.env.example` to `.env`; `.env` is git-ignored and shell values take
precedence over the file.

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `TMDB_API_KEY` | One of the two TMDB values | — | TMDB v3 API key for film and TV metadata |
| `TMDB_READ_TOKEN` | One of the two TMDB values | — | TMDB v4 read token; an alternative to the v3 key |
| `TMDB_REGION` | No | `US` | ISO 3166-1 region for watch-provider availability |
| `SPORTSDB_KEY` | No | `123` | TheSportsDB fallback key; the public test key is rate-limited |

Keys are used at build time only. No API key is shipped to the browser, which
is why the catalogue is fetched by a build step rather than by client-side
`fetch()` calls.

### Getting a TMDB key

TMDB is free for non-commercial use and requires an account.

1. Sign in at <https://www.themoviedb.org>, open **Settings → API**, and request
   a developer key.
2. Copy either the **API Key (v3 auth)**, a 32-character hex string, or the
   **API Read Access Token (v4 auth)**, a JWT beginning with `eyJ`.
3. Add the value to `.env` as `TMDB_API_KEY` or `TMDB_READ_TOKEN`. Set
   `TMDB_REGION` if the default `US` region is not appropriate.
4. Verify the configuration before refreshing a large vertical:

   ```bash
   node scripts/fetch-catalog.mjs --status
   ```

   The report shows whether TMDB is configured, which region is active, and how
   many catalogue entries have posters, trailers, watch links and episode
   guides. A key in the wrong variable is rejected by name, so a swapped pair
   does not surface as a bare `401`.

For GitHub Actions, add `TMDB_API_KEY` or `TMDB_READ_TOKEN` as a repository
secret and `TMDB_REGION` as an optional repository variable. The deploy log
prints the same coverage report on every run.

Without a TMDB key, the movies vertical keeps its curated seed and the series
vertical uses TVmaze. A missing key therefore degrades gracefully rather than
failing the build.

## Catalogue pipeline

`scripts/fetch-catalog.mjs` talks to each source, normalizes the result into one
shape, and writes `data/catalog/<vertical>.json`. Hugo reads those files and
generates the rails, section pages and one page per title.

| Source | Key | Data |
|---|---|---|
| TMDB | Yes | Trending, top-rated and now-playing films; trending, top-rated and on-air TV; artwork, runtime, trailers, season guides and regional watch availability |
| TVmaze | No | TV catalogue when TMDB is not configured: shows airing this week, top-rated classics, posters, size-capped backdrops, ratings, network links and episode guides |
| AniList | No | Seasonal, trending and top anime; films, trailers and official streaming links |
| Gutendex / Project Gutenberg | No | Most-read public-domain books, shelved by subject, with read-online and EPUB/Kindle links |
| Open Library | No | Book covers and first-publication years, cached for 90 days |
| LibriVox | No | Public-domain audiobook recordings matched to books by Gutenberg ebook number; chapters stream from the Internet Archive |
| ESPN | No | Football, NBA and Formula 1 fixtures, results, score states and team crests |
| TheSportsDB | Optional | Fallback fixtures source when ESPN is unavailable |

Free and volunteer-run services are called sequentially with a delay between
requests. TVmaze allows 20 calls per 10 seconds; Gutendex, Open Library and
LibriVox are queried conservatively. Gutendex filter queries are uncached and can
take a minute, so shelves are built locally from the popular pages' subjects.

### Reliability

Every fetch has a 25-second timeout, two retries and honours `Retry-After` with a
20-second cap. A source that fails leaves its previous JSON file untouched, so a
temporary provider outage never replaces valid data with an empty catalogue.
Sports refreshes merge per league and mark carried fixtures as cached. A failed
per-title detail request keeps the cached trailer, providers, runtime and
episode guide for that title.

`scripts/check-catalog.mjs` validates the committed files: schema, duplicate
ids and slugs, score states, fixture links and freshness. Movie, TV, anime and
book pages show the snapshot time and warn when a cache is older than its
freshness window.

## Playback and rights

Playback status is separate from catalogue metadata. Every title resolves to one
of four states:

| State | Meaning |
|---|---|
| `play_here` | A verified full-length source is available on this site |
| `official_provider` | The title is available from an official rights holder |
| `trailer_only` | Only an official trailer is available |
| `unavailable` | No verified playback source is recorded |

Only a record in `data/playback/registry.json` can produce `play_here`. TMDB
availability and AniList links never do. The registry currently holds a
public-domain film library including *Night of the Living Dead* (1968), *Detour*
(1945) and *The Little Shop of Horrors* (1960).

A playback record must include a recorded rights basis, HTTPS evidence, a named
reviewer, an availability region, and a provider/method pair that matches.
Internet Archive sources may use the official embed or a native MP4 record; a
native record must name the exact file its download URL points at.
`node scripts/check-playback.mjs` fails the build when any required evidence is
missing. The full schema and review rules are in `docs/PLAYBACK_MODEL.md`.

On `/watch/`, films play with native HTML5 controls and every page also links to
the archive's official player. The player stores progress in `localStorage`,
offers a resume prompt and lists in-progress films in Continue Watching. Cards
show a watched percentage or a completed state; a confirmed **Clear watch
history** control removes both. If a stream provides no metadata within 20
seconds, the page shows a slow-stream notice and the official-player link; a
hard source error replaces the player.

## Sports desk

`/sports/` shows fixtures, results and score states from ESPN scoreboards, with
TheSportsDB as a fallback. Each event page includes the scoreline, team records
and form where the provider supplies them, venue, sessions, fixture links,
official highlights and broadcaster listings. Kick-off times are stored in UTC
and converted to the visitor's local time by `main.js`; without JavaScript the
UTC value remains readable.

The page keeps **live scores** and **live video** separate. A score is an
informational snapshot from the last catalogue build. Pixy Streams does not
host, mirror or link to live sports streams. Broadcaster names are listings
only, and a broadcaster link is rendered only when the provider publishes one.
The section also shows the refresh time, per-league counts, cached league
statuses and an explicit partial-refresh note.

Scheduled event pages offer an **Add to calendar** download. The `.ics` file is
generated at build time from the same UTC kick-off data; motorsport weekends
include each session. The sports desk also publishes
`/sports/calendar.ics`, one combined feed of every scheduled fixture with the
same times and session handling. Both are schedule exports, not streams or
rights claims.

## Search and personalization

The header search reads a build-time `/search.json` index. Focusing the field
shows the most common genres with counts and a link to `/genres/`. Typing two or
more characters returns categorized results (Movie, TV Series, Anime, Sport,
Free film) with a live result count.

- **Original titles.** The index carries alternate titles, so a romanized anime
  title such as "Kusuriya no Hitorigoto" finds *The Apothecary Diaries* and the
  matching result shows the source title.
- **Accent folding.** `atletico` finds *Atlético Madrid* without changing the
  displayed title.
- **Match highlighting.** Matches are wrapped in `<mark>` elements in both the
  header and the full results page, including original-title lines. The
  highlighter maps folded characters back to the source text, so an
  accent-folded hit still marks the accented characters.
- **Recent searches.** Up to six queries are stored locally, newest first, and
  shown when the field is empty. Choosing one reruns it; Clear removes the
  shared record.
- **Keyboard support.** Arrow keys, Home, End, Enter and Escape work without
  leaving the field, and `/` focuses search from anywhere. On mobile the
  shortcut opens the menu first.
- **Full results.** When a query has more than eight matches, the header offers
  "View all N results" and opens `/search/?q=...`. The page supports a
  single-select type filter (`All`, `Movie`, `TV Series`, `Anime`, `Sport`,
  `Free film`), keeps the filter in `&type=...`, updates the URL and document
  title as you type, and has a no-JavaScript fallback.

Local records are versioned and read defensively:

| Key | Shape | Purpose |
|---|---|---|
| `pixy-my-list` | `{ version: 1, items: [...] }` | Saved titles |
| `pixy:watch:progress:<id>` | `{ version: 1, t, d, at }` | Native-player position |
| `pixy:watch:completed` | `{ version: 1, items: [...] }` | Finished films |
| `pixy:search:recent` | `{ version: 1, items: [...] }` | Recent search queries |
| `pixy:listen:<book id>` | `{ version: 1, chapter, t, at }` | Audiobook chapter and position |
| `theme` | `"dark"` or `"light"` | Saved theme choice |

Malformed or blocked storage falls back to empty data. Completed titles are
excluded from Continue Watching and recommendations, and personal rails stay
hidden until local data exists. There are no accounts or cloud synchronization.

## Architecture

```text
hugo.toml                     site config, menus, taxonomies and CSP hosts
scripts/
  fetch-catalog.mjs           catalogue fetch and normalization
  check-config.mjs            config, required files and secret scan
  check-catalog.mjs           offline catalogue validation
  check-site.mjs              post-build links, metadata, accessibility and CSP
  check-playback.mjs          verified-rights playback registry
  check-browser.mjs           headless Chrome smoke test
  lib/                        shared playback, sports and catalogue models
  sources/                    TVmaze and books/audiobook adapters
data/catalog/                 generated anime, books, movies, series and sports JSON
data/playback/                rights registry and curated sample library
docs/                         deployment, playback, phase status and planning
content/                      homepage, generated catalogue pages and section copy
layouts/                      catalogue, sport, book, search and 404 templates
themes/alert/
  assets/css/main.css         "Pixy Cinema" tokens and components
  assets/js/                  navigation, search, billboard, player and theme init
  layouts/                    shared header, footer, cards, rails and security meta
static/
  fonts/                      Inter and Space Grotesk variable WOFF2 plus their OFL texts
  icons/                      generated app icons and favicon
  manifest.webmanifest        web app manifest
```

### Design system

`themes/alert/assets/css/main.css` is a token-based system. Dark is the default;
`[data-theme="light"]` swaps surfaces and text. Artwork-backed areas such as the
billboard, title heroes and mastheads stay dark in both themes. One accent,
Pixy ember, is used for calls to action, with dark ink text for contrast.

Inter handles interface and body text, Space Grotesk handles display text, and a
fluid `clamp()` scale controls type. Rails run edge to edge with scroll snapping
and gutter-aligned padding. Motion is disabled under `prefers-reduced-motion`,
including billboard auto-rotation.

### Performance

The production build self-hosts Inter and Space Grotesk as two variable WOFF2
files, preloads the fonts, and uses responsive anime cover variants with
intrinsic image dimensions. CSS and JavaScript are fingerprinted and deferred.
Cold-load lab measurements at 1440×950 and DPR 1 reduced the home page from
2,089 KB, LCP 1,400 ms and CLS 0.13 to 1,131 KB, 288 ms and 0. These are local
lab numbers, not field data. At 390 px the home LCP is 312 ms, the sports and
detail LCPs are under 110 ms, and there is no horizontal overflow.

### Security and privacy

The site is static, has no accounts and stores nothing about visitors on a
server.

- **Content Security Policy.** `_partials/security-headers.html` limits scripts
  to the site itself, images, media and frames to the hosts listed in
  `hugo.toml` under `[params.security]`, and forms to the site. Production builds
  add `require-trusted-types-for 'script'`.
- **Subresource Integrity.** Fingerprinted stylesheets and scripts carry SRI
  hashes in production.
- **Referrer and external links.** The referrer policy is
  `strict-origin-when-cross-origin`; external links use
  `rel="noopener noreferrer"`; trailers use `youtube-nocookie.com`.
- **Build-time keys.** TMDB credentials are read from GitHub Actions secrets and
  never reach the browser. `check-config.mjs` and `check-site.mjs` scan for
  leaked credentials.
- **Validated data.** API text is reduced to plain text, URLs must be HTTPS, book
  links must point at `gutenberg.org` and audio at `archive.org`.
- **CI supply chain.** Actions are pinned to commit SHAs, checkout credentials
  are not persisted, the build job is read-only and only the deploy job can
  publish. Dependabot proposes action updates.

GitHub Pages cannot send custom response headers, so `frame-ancestors`, HSTS
preload and CSP reporting are unavailable there. A CDN or custom domain would
allow them.

## Deployment

The site is live at <https://iams1am.github.io/pixy-streams/>. The workflow in
`.github/workflows/deploy.yml` runs on every push to `main`, daily at 05:00 UTC
and on manual dispatch. It:

1. runs the unit tests and the configuration/secret scan;
2. refreshes the catalogue;
3. validates the committed catalogue;
4. builds with Hugo;
5. runs the site, playback and browser checks;
6. uploads the Pages artifact and deploys it.

Pages uses `build_type: workflow`, so `actions/deploy-pages` publishes the
artifact; no `gh-pages` branch is required. A missing source secret leaves that
source on its committed JSON, so the site still builds. The build emits
`robots.txt`, a per-event `event.ics` for each scheduled fixture and the
combined `sports/calendar.ics` feed.

See `docs/DEPLOYMENT.md` for the full flow, required secrets, local previews,
rollback and troubleshooting.

## Quality checks

```bash
node scripts/check-config.mjs     # config, required files and secret scan
node scripts/check-catalog.mjs    # catalogue schema and freshness
node scripts/check-site.mjs       # links, base path, metadata, a11y and CSP
node scripts/check-playback.mjs   # registry, evidence and playback states
node scripts/check-browser.mjs    # headless browser smoke test
node --test scripts/*.test.mjs    # unit tests
```

`check-site.mjs` fails on dead or unprefixed internal links, incorrect
`aria-current`, missing image dimensions, heading-order jumps, missing skip
links or landmark ids, duplicate ids, a malformed search index, CSP host
violations and leaked credentials. `check-browser.mjs` drives the built site in
headless Chrome or Edge to prove search, keyboard flow, the mobile drawer, genre
discovery, local watch history and the 404 recovery path.

The deploy workflow runs the unit tests, the secret scan, the catalogue
validation, the site checks, the playback checks and the browser suite before
uploading, so a broken or leaking build never publishes.

## License and attribution

Original source code is licensed under the **MIT License**. See [`LICENSE`](LICENSE).
The MIT license does not apply to third-party data, artwork or fonts.

### Fonts

Inter and Space Grotesk are self-hosted variable WOFF2 files licensed under the
**SIL Open Font License, Version 1.1**:

- [`static/fonts/OFL-Inter.txt`](static/fonts/OFL-Inter.txt)
  — Copyright (c) 2016 The Inter Project Authors
- [`static/fonts/OFL-SpaceGrotesk.txt`](static/fonts/OFL-SpaceGrotesk.txt)
  — Copyright 2020 The Space Grotesk Project Authors

Both files reproduce the official OFL 1.1 text from
<https://openfontlicense.org/>. The license text ships alongside the font files
in the built site under `/fonts/`.

### Interface icons

Some inline SVG icons are adapted from [Feather](https://feathericons.com/),
Copyright (c) 2013–2023 Cole Bemis, under the MIT License. See
[`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) for the full notice.

### Data and artwork

Pixy Streams aggregates metadata, artwork and links from third-party services.
It does not claim ownership of that material; posters, backdrops, crests, book
covers and provider marks remain the property of their respective rights
holders and are displayed for identification and discovery.

- **TMDB** supplies film and TV metadata and artwork. *This product uses the
  TMDB API but is not endorsed or certified by TMDB.*
- **TVmaze** supplies TV data under
  [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). TVmaze data in
  `data/catalog/series.json` is normalized and truncated for display and remains
  subject to that license; it is not covered by the MIT code license.
- **AniList**, **Project Gutenberg**, **Open Library**, **LibriVox**, the
  **Internet Archive**, **ESPN** and **TheSportsDB** are attributed in the site
  footer and on the About page. Their terms and the rights status of individual
  items continue to apply.

See [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) for the full attribution
and provider notes. Provider terms can change; review them before commercial use
or redistribution.

## Roadmap

**Implemented**

- Static Hugo catalogue with generated film, TV, anime, book, sport and watch pages
- Verified-rights playback registry, native player, resume prompts and Continue Watching
- Project Gutenberg books, Open Library covers and a LibriVox audiobook player
- ESPN fixtures, results, score states, per-event pages and calendar exports
- Search with original titles, accent folding, highlighting, type filters, genre discovery and recent searches
- "Pixy Cinema" design system, billboard, rails, mobile tab bar and reduced-motion support
- CSP with Trusted Types, SRI, pinned CI actions, Dependabot, app manifest and generated icons

**Next**

- Free-film expansion with a two-source rights check (Internet Archive license plus Wikidata copyright status)
- Open movies, NASA videos, official live channels and sports highlights, subject to recorded rights

**Skipped by owner**

- Phase 5 content-request backend (5.1–5.4). The proposed Cloudflare Workers + D1 decision remains in `docs/BACKEND_DECISION.md` and nothing was deployed.

**Blocked**

- Live TMDB credentials for movie artwork, film trailers and episode guides.

**Later**

- More verified public-domain films, and Vimeo or self-hosted playback when authorized content requires it.

See `docs/PHASE_STATUS.md` for the per-phase implementation and verification
record, and `docs/MODERNIZATION_PLAN.md` for the current redesign and free-source
plan.

## Documentation

| Document | Contents |
|---|---|
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | Deployment flow, secrets, previews, rollback and troubleshooting |
| [`docs/PLAYBACK_MODEL.md`](docs/PLAYBACK_MODEL.md) | Playback states, registry schema and rights requirements |
| [`docs/PHASE_STATUS.md`](docs/PHASE_STATUS.md) | Per-phase implementation and verification record |
| [`docs/MODERNIZATION_PLAN.md`](docs/MODERNIZATION_PLAN.md) | Redesign, free sources, security and publishing plan |
| [`docs/RELEASE_REPORT.md`](docs/RELEASE_REPORT.md) | Phase 6 release-readiness evidence and limitations |
| [`docs/BACKEND_DECISION.md`](docs/BACKEND_DECISION.md) | Proposed content-request backend decision, not built |

## Contributing

- Keep the rights boundary: never add a playable source without recorded rights
  evidence, a named reviewer and a matching provider/method record.
- Never invent playback sources, permissions or rights evidence, and never
  present a sports score as a live stream.
- Preserve valid cached catalogue data when a provider or network request fails.
- Run the unit tests, the configuration/secret scan and the site checks before
  opening a pull request.
- Do not commit credentials, `.env` files or generated `public/` output.
