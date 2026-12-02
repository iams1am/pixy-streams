/**
 * TVmaze TV catalogue: the keyless fallback used when no TMDB credentials are
 * configured.
 *
 * TVmaze data is licensed CC BY-SA; the catalogue carries an attribution line
 * and every title page links back to its TVmaze entry. Images are hotlinked
 * from static.tvmaze.com, which TVmaze explicitly allows. The API allows at
 * least 20 calls every 10 seconds per IP, so calls are spaced out.
 *
 * Lists produced (the same names the TMDB pipeline uses):
 *   trending     English-language shows airing this week, by TVmaze weight
 *   on_the_air   the same pool ordered by rating
 *   top_rated    well-known scripted shows with the highest ratings
 *   new_series   shows that premiered in the last six months
 */

import { isoDate, shorten, stripHtml, uniqueSlugFactory } from "../lib/text-utils.mjs";

const API = "https://api.tvmaze.com";
const SPACING_MS = 600;
const SCHEDULE_DAYS = 7;
const SHOW_PAGES = 8;
const LIST_LIMIT = 18;
const DETAIL_LIMIT = 40;
const EPISODE_SERIES_LIMIT = 8;
const EPISODE_SEASON_LIMIT = 2;
const EPISODE_LIMIT = 24;
const KEEP_TYPES = new Set(["Scripted", "Animation", "Documentary"]);
const BACKDROP_MAX_BYTES = 650_000;
const BACKDROP_CANDIDATES = 4;

const https = (value) => {
  if (typeof value !== "string" || !value) return "";
  const upgraded = value.replace(/^http:\/\//i, "https://");
  try {
    return new URL(upgraded).protocol === "https:" ? upgraded : "";
  } catch {
    return "";
  }
};

function isCandidate(show) {
  return Boolean(
    show &&
      show.id &&
      show.name &&
      show.language === "English" &&
      KEEP_TYPES.has(show.type) &&
      show.image &&
      (show.image.medium || show.image.original),
  );
}

function watchLinks(show) {
  const site = https(show.officialSite);
  if (!site) return [];
  const provider = show.webChannel?.name || show.network?.name || "Official site";
  return [{ name: stripHtml(provider), url: site, type: show.webChannel ? "Stream" : "TV" }];
}

function seasonGuide(embedded) {
  const seasons = (embedded?.seasons || []).filter((season) => season.number > 0);
  const episodes = (embedded?.episodes || []).filter((episode) => episode.type === "regular");
  const latest = seasons.slice(-EPISODE_SEASON_LIMIT).map((season) => season.number);

  return seasons.map((season) => {
    const inSeason = episodes.filter((episode) => episode.season === season.number);
    return {
      season_number: season.number,
      name: stripHtml(season.name) || `Season ${season.number}`,
      episode_count: season.episodeOrder || inSeason.length || 0,
      air_date: isoDate(season.premiereDate),
      episodes: latest.includes(season.number)
        ? inSeason.slice(0, EPISODE_LIMIT).map((episode) => ({
            episode_number: episode.number,
            name: stripHtml(episode.name) || `Episode ${episode.number}`,
            air_date: isoDate(episode.airdate),
            runtime: episode.runtime || null,
            overview: shorten(stripHtml(episode.summary), 280),
          }))
        : [],
    };
  });
}

export async function tvmazeSeriesCatalog({ fetchJson, sleep, previous, userAgent = "", today = new Date() }) {
  const get = async (pathname) => {
    const data = await fetchJson(`${API}${pathname}`);
    await sleep(SPACING_MS);
    return data;
  };

  const cached = new Map(
    (previous?.items || []).filter((item) => item.tvmaze_id).map((item) => [item.tvmaze_id, item]),
  );

  /* 1. What is airing this week: streaming originals and US network TV. */
  const airing = new Map();
  const now = today.getTime();
  for (let day = 0; day < SCHEDULE_DAYS; day++) {
    const date = new Date(now + day * 86_400_000).toISOString().slice(0, 10);
    const feeds = [`/schedule/web?date=${date}`];
    if (day < 2) feeds.push(`/schedule?country=US&date=${date}`);
    for (const feed of feeds) {
      let episodes = [];
      try {
        episodes = await get(feed);
      } catch {
        continue; // one missing day is not worth failing the vertical over
      }
      for (const episode of episodes || []) {
        const show = episode?._embedded?.show || episode?.show;
        if (!isCandidate(show)) continue;
        const entry = airing.get(show.id) || { show, episodes: 0 };
        entry.episodes += 1;
        airing.set(show.id, entry);
      }
    }
  }

  /* 2. Well-known shows: the earliest TVmaze ids are the most-followed shows. */
  const classics = [];
  for (let page = 0; page < SHOW_PAGES; page++) {
    let shows = [];
    try {
      shows = await get(`/shows?page=${page}`);
    } catch {
      break;
    }
    for (const show of shows || []) {
      if (isCandidate(show) && (show.weight || 0) >= 90 && (show.rating?.average || 0) >= 8) {
        classics.push(show);
      }
    }
  }

  const byWeight = (a, b) => (b.weight || 0) - (a.weight || 0) || (b.rating?.average || 0) - (a.rating?.average || 0);
  const byRating = (a, b) => (b.rating?.average || 0) - (a.rating?.average || 0) || (b.weight || 0) - (a.weight || 0);

  const airingShows = [...airing.values()].map((entry) => entry.show);
  const lists = {
    trending: [...airingShows].sort(byWeight).slice(0, LIST_LIMIT),
    on_the_air: [...airingShows].filter((show) => show.rating?.average).sort(byRating).slice(0, LIST_LIMIT),
    top_rated: [...classics].sort(byRating).slice(0, LIST_LIMIT),
    new_series: airingShows
      .filter((show) => show.premiered && now - Date.parse(show.premiered) < 183 * 86_400_000)
      .sort(byWeight)
      .slice(0, LIST_LIMIT),
  };

  /* 3. Normalise in list order so the most visible shows get details first. */
  const nextSlug = uniqueSlugFactory();
  const byId = new Map();
  for (const [listName, shows] of Object.entries(lists)) {
    for (const show of shows) {
      let item = byId.get(show.id);
      if (!item) {
        const title = stripHtml(show.name);
        const premiered = isoDate(show.premiered);
        const year = premiered ? Number(premiered.slice(0, 4)) : null;
        const genres = (show.genres || []).map((genre) => (genre === "Science-Fiction" ? "Sci-Fi" : genre));
        const provider = show.webChannel?.name || show.network?.name || "";
        item = {
          slug: nextSlug(title),
          id: `tvmaze-${show.id}`,
          tvmaze_id: show.id,
          title,
          original_title: "",
          kind: "series",
          year,
          first_air_date: premiered,
          last_air_date: isoDate(show.ended),
          score: show.rating?.average ? Number(Number(show.rating.average).toFixed(1)) : null,
          votes: 0,
          overview: shorten(stripHtml(show.summary), 460),
          poster: https(show.image.original || show.image.medium),
          poster_small: https(show.image.medium || ""),
          backdrop: "",
          accent: "",
          genres,
          network: stripHtml(provider),
          meta: [year || "", genres[0] || "", provider].filter(Boolean).join(" · "),
          badge: "",
          trailer: "",
          watch: watchLinks(show),
          watch_link: https(show.officialSite),
          watch_region: show.network?.country?.code || show.webChannel?.country?.code || "",
          watch_attribution: "Official listing from TVmaze.",
          status: show.status || "",
          number_of_seasons: null,
          number_of_episodes: null,
          runtime: show.averageRuntime || show.runtime || null,
          seasons: [],
          lists: [],
          source: "TVmaze",
          source_url: https(show.url) || `https://www.tvmaze.com/shows/${show.id}`,
        };
        byId.set(show.id, item);
      }
      if (!item.lists.includes(listName)) item.lists.push(listName);
      if (listName === "new_series") item.badge = "New";
      else if (listName === "on_the_air" && !item.badge && show.status === "Running") item.badge = "On air";
    }
  }

  const items = [...byId.values()];
  if (!items.length) throw new Error("TVmaze returned no shows");

  /* 4. Backdrops for the most visible shows (cached between runs). TVmaze only
        serves backgrounds at full size, and some are almost 2 MB, so each
        candidate is sized with a HEAD request to the image CDN and the first
        one under the budget wins. A show with no light enough backdrop keeps
        the blurred-poster treatment instead. */
  const headBytes = async (url) => {
    try {
      const res = await fetch(url, {
        method: "HEAD",
        headers: userAgent ? { "User-Agent": userAgent } : {},
        signal: AbortSignal.timeout(15_000),
      });
      return res.ok ? Number(res.headers.get("content-length")) || 0 : 0;
    } catch {
      return 0;
    }
  };

  let detailCalls = 0;
  for (const item of items.slice(0, DETAIL_LIMIT)) {
    const old = cached.get(item.tvmaze_id);
    if (old?.backdrop && old.backdrop_bytes && old.backdrop_bytes <= BACKDROP_MAX_BYTES) {
      item.backdrop = old.backdrop;
      item.backdrop_bytes = old.backdrop_bytes;
      continue;
    }
    try {
      const images = await get(`/shows/${item.tvmaze_id}/images`);
      detailCalls++;
      const backgrounds = images
        .filter((image) => image.type === "background" && image.resolutions?.original?.url)
        .sort((a, b) => Number(Boolean(b.main)) - Number(Boolean(a.main)))
        .slice(0, BACKDROP_CANDIDATES);
      for (const background of backgrounds) {
        const url = https(background.resolutions.original.url);
        const bytes = url ? await headBytes(url) : 0;
        if (bytes && bytes <= BACKDROP_MAX_BYTES) {
          item.backdrop = url;
          item.backdrop_bytes = bytes;
          break;
        }
      }
    } catch {
      // Leave the backdrop empty; the title page falls back to the poster.
    }
  }

  /* 5. Episode guides for the first few trending shows; others keep cache. */
  const guideIds = new Set(lists.trending.slice(0, EPISODE_SERIES_LIMIT).map((show) => show.id));
  for (const item of items) {
    const old = cached.get(item.tvmaze_id);
    if (!guideIds.has(item.tvmaze_id)) {
      if (old?.seasons?.length) {
        item.seasons = old.seasons;
        item.number_of_seasons = old.number_of_seasons;
        item.number_of_episodes = old.number_of_episodes;
      }
      continue;
    }
    try {
      const show = await get(`/shows/${item.tvmaze_id}?embed[]=seasons&embed[]=episodes`);
      detailCalls++;
      const seasons = seasonGuide(show._embedded);
      item.seasons = seasons;
      item.number_of_seasons = seasons.length || null;
      item.number_of_episodes = seasons.reduce((total, season) => total + (season.episode_count || 0), 0) || null;
    } catch {
      if (old?.seasons?.length) {
        item.seasons = old.seasons;
        item.number_of_seasons = old.number_of_seasons;
        item.number_of_episodes = old.number_of_episodes;
      }
    }
    if (item.number_of_seasons) {
      item.meta = [item.year || "", item.genres[0] || "", `${item.number_of_seasons} season${item.number_of_seasons === 1 ? "" : "s"}`]
        .filter(Boolean)
        .join(" · ");
    }
  }

  return {
    source: "TVmaze",
    source_url: "https://www.tvmaze.com",
    attribution: "TV data from TVmaze, licensed CC BY-SA 4.0.",
    licence_url: "https://creativecommons.org/licenses/by-sa/4.0/",
    generated_at: new Date().toISOString(),
    count: items.length,
    calls: { schedule_days: SCHEDULE_DAYS, show_pages: SHOW_PAGES, details: detailCalls },
    items,
  };
}
