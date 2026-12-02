---
title: "About"
description: "What Pixy Streams is, what it is not, and where everything comes from."
---

## A free, open-source way to find something to watch, read or follow

Pixy Streams brings films, TV series, anime, books, audiobooks and sport into one
place. It is free to use, has no accounts, no adverts and no trackers, and its
source code is open.

## What plays here, and what links out

- **Free films** play on this site only when they are in the public domain in the
  United States and their rights are on record: the source, the evidence, the
  reviewer and the date are shown on every watch page.
- **Audiobooks** play on this site from LibriVox, whose volunteer readers dedicate
  their recordings to the public domain. They stream from the Internet Archive.
- **Books** open on Project Gutenberg, which publishes them because they are no
  longer under copyright in the United States.
- **Everything else** - new films, series, anime - links to the official trailer
  and to the services that hold the rights, such as Netflix, Prime Video,
  Crunchyroll or Disney+. Nothing copyrighted is hosted, mirrored or embedded from
  unofficial sources.
- **Sport** shows fixtures and scores. A score is not a stream; broadcasters are
  listed, never re-streamed.

## Where the data comes from

- Film and television metadata and artwork: **TMDB**, and **TVmaze** for TV
  (TVmaze data is licensed CC BY-SA 4.0)
- Anime metadata, scores and airing schedules: **AniList**
- Books: **Project Gutenberg** (through the Gutendex API), with covers and
  publication years from **Open Library**
- Audiobooks: **LibriVox**, hosted by the **Internet Archive**
- Free films: the **Internet Archive**
- Sports fixtures, results and team crests: **ESPN** scoreboards, with
  **TheSportsDB** as a fallback source

This product uses the TMDB API but is not endorsed or certified by TMDB.

## Privacy

Your list, watch history, audiobook position, recent searches and theme choice are
stored in this browser only. Nothing is sent to a Pixy Streams server, because
there is none. Images and media load from the sources listed above when you view
them, and trailers use YouTube's privacy-enhanced player.

## How it is built

A Hugo static site, deployed to GitHub Pages. Catalogue data is fetched at build
time, so pages are static and fast, and no API key ever reaches your browser. A
strict Content Security Policy limits every page to the sources above.
