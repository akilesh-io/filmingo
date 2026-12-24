// TMDB (https://developer.themoviedb.org): a movie catalogue without files, listed under
// API streaming. Its movies play in the embed players (by TMDB or IMDb id), and the API
// links in torrents from a torrent catalogue by IMDb id (routes/v1.js).
//
// API quirks handled here:
// - The key is either a v4 "API Read Access Token" (a JWT, sent as a Bearer header) or a
//   v3 "API Key" (sent as ?api_key=). Neither is part of the cache key.
// - Lists name genres by id, so the ids are mapped here (TMDB's ids are fixed).
// - Lists have no runtime, certification or trailer: details do.
// - Discover returns unreleased and barely-rated titles unless told not to.
// - Pages stop at 500.
const { cachedJson } = require("../lib/cachedJson");
const { imagePath } = require("../lib/media");
const { youtubeTrailer } = require("./trailer");
const config = require("../config");

const { apiUrl, imageUrl, apiKey } = config.catalogs.tmdb;
const BASE_URL = apiUrl.replace(/\/+$/, "");
const IMAGE_URL = imageUrl.replace(/\/+$/, "");
const MAX_PAGE = 500;
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

const usesBearerToken = apiKey.includes(".");

// TMDB genre ids. "Science Fiction" is called "Sci-Fi", as in the other catalogues, so a
// search for one genre covers both.
const GENRES = {
  28: "Action",
  12: "Adventure",
  16: "Animation",
  35: "Comedy",
  80: "Crime",
  99: "Documentary",
  18: "Drama",
  10751: "Family",
  14: "Fantasy",
  36: "History",
  27: "Horror",
  10402: "Music",
  9648: "Mystery",
  10749: "Romance",
  878: "Sci-Fi",
  10770: "TV Movie",
  53: "Thriller",
  10752: "War",
  37: "Western",
};
const GENRE_IDS = Object.fromEntries(Object.entries(GENRES).map(([id, name]) => [name, id]));

function api(path, params, ttlMs) {
  const query = new URLSearchParams(
    Object.entries(params)
      .filter(([, v]) => v !== undefined && v !== null && v !== "")
      .sort(([a], [b]) => a.localeCompare(b))
  ).toString();
  const cacheKey = `tmdb:${path}?${query}`;
  if (usesBearerToken) {
    return cachedJson(cacheKey, `${BASE_URL}${path}?${query}`, ttlMs, null, { Authorization: `Bearer ${apiKey}` });
  }
  const keyParam = `${query ? "&" : ""}api_key=${encodeURIComponent(apiKey)}`;
  return cachedJson(cacheKey, `${BASE_URL}${path}?${query}${keyParam}`, ttlMs);
}

const today = () => new Date().toISOString().slice(0, 10);

// --- Home rows ---------------------------------------------------------------------------

function rowDefinitions() {
  const released = { "primary_release_date.lte": today() };
  const discover = (params) => ({ path: "/discover/movie", params: { ...released, sort_by: "popularity.desc", ...params } });
  const language = (key, title, code) => ({ key, title, ...discover({ with_original_language: code, "vote_count.gte": 20 }) });
  const genre = (key, title, name) => ({ key, title, ...discover({ with_genres: GENRE_IDS[name], "vote_count.gte": 100 }) });
  return [
    { key: "trending", title: "Trending this week", path: "/trending/movie/week", params: {} },
    { key: "popular", title: "Popular right now", path: "/movie/popular", params: {} },
    // TMDB's own top_rated list lets in new titles with a handful of votes.
    { key: "top", title: "Top rated of all time", ...discover({ sort_by: "vote_average.desc", "vote_count.gte": 2000 }) },
    language("tamil", "Tamil", "ta"),
    language("hindi", "Hindi", "hi"),
    language("malayalam", "Malayalam", "ml"),
    language("telugu", "Telugu", "te"),
    language("korean", "Korean", "ko"),
    genre("action", "Action", "Action"),
    genre("comedy", "Comedy", "Comedy"),
    genre("thriller", "Thrillers", "Thriller"),
    genre("scifi", "Sci-fi", "Sci-Fi"),
    genre("horror", "Horror", "Horror"),
    genre("animation", "Animation", "Animation"),
    genre("romance", "Romance", "Romance"),
    genre("documentary", "Documentaries", "Documentary"),
  ];
}

// A page of TMDB list results, as { items, total, hasMore }.
function listPage(data, page) {
  const items = (data.results ?? []).filter(isShowable).map(summary);
  const lastPage = Math.min(data.total_pages ?? 0, MAX_PAGE);
  return { items, total: data.total_results ?? null, hasMore: page < lastPage };
}

// Leave out adult titles, ones with no picture to show on a card, and ones not released
// yet (lists like trending include upcoming films, which no player can stream).
function isShowable(m) {
  const released = Boolean(m.release_date) && m.release_date <= today();
  return !m.adult && !m.softcore && released && Boolean(m.poster_path || m.backdrop_path);
}

// --- Search ------------------------------------------------------------------------------

const SORTS = {
  popular: { sort_by: "popularity.desc" },
  latest: { sort_by: "primary_release_date.desc", "vote_count.gte": 10 },
  liked: { sort_by: "vote_count.desc" },
  rating: { sort_by: "vote_average.desc", "vote_count.gte": 100 },
};

const searchOptions = {
  genres: Object.values(GENRES),
  qualities: [],
  languages: ["en", "hi", "ta", "te", "ml", "kn", "bn", "mr", "ja", "ko", "zh", "fr", "es", "de", "it", "pt", "ru", "tr", "ar", "fa", "pl", "sv", "da", "no", "nl", "th", "id", "tl"],
  sorts: Object.keys(SORTS),
  minRating: true,
  year: true,
};

async function search({ query, genre, minRating, year, language, sort = "popular" }, page = 1) {
  if (!query) {
    // Without text, TMDB's discover applies every filter itself.
    const params = {
      ...SORTS[sort],
      "primary_release_date.lte": today(),
      with_genres: genre ? GENRE_IDS[genre] : undefined,
      with_original_language: language,
      "vote_average.gte": minRating,
      primary_release_year: year,
      include_adult: false,
      page,
    };
    if (minRating && !params["vote_count.gte"]) params["vote_count.gte"] = 50;
    return listPage(await api("/discover/movie", params, 30 * MINUTE), page);
  }

  // Text search (by relevance) only narrows by year; other filters apply to each page here.
  const data = await api("/search/movie", { query, primary_release_year: year, include_adult: false, page }, 30 * MINUTE);
  const result = listPage(data, page);
  const filtering = Boolean(genre || language || minRating);
  if (!filtering) return result;
  const items = result.items.filter(
    (m) => (!genre || m.genres.includes(genre)) && (!language || m.language === language) && (!minRating || m.rating >= minRating)
  );
  return { items, total: null, hasMore: result.hasMore };
}

// --- Normalization -----------------------------------------------------------------------

function image(size, path) {
  return path ? imagePath(`${IMAGE_URL}/${size}${path}`) : null;
}

function summary(m) {
  const genreIds = m.genres ? m.genres.map((g) => g.id) : (m.genre_ids ?? []);
  return {
    id: `tmdb-${m.id}`,
    title: m.title,
    year: m.release_date ? Number(m.release_date.slice(0, 4)) : null,
    rating: m.vote_count > 0 ? Math.round(m.vote_average * 10) / 10 : null,
    runtime: m.runtime || null,
    genres: genreIds.map((id) => GENRES[id]).filter(Boolean),
    summary: m.overview || "",
    certification: null,
    language: m.original_language || null,
    poster: image("w342", m.poster_path),
    // TMDB backdrops are sharp, so they serve as card stills too.
    backdrop: image("w1280", m.backdrop_path),
    thumb: image("w300", m.backdrop_path),
    thumbLarge: image("w1280", m.backdrop_path),
    trailer: null,
  };
}

// The US rating (e.g. "PG-13"), else the Indian one, else null.
function certification(m) {
  for (const country of ["US", "IN"]) {
    const entry = m.release_dates?.results?.find((r) => r.iso_3166_1 === country);
    const rating = entry?.release_dates.map((d) => d.certification).find(Boolean);
    if (rating) return rating;
  }
  return null;
}

// An official YouTube trailer first, then any YouTube trailer, then a teaser.
function trailer(m) {
  const videos = (m.videos?.results ?? []).filter((v) => v.site === "YouTube");
  const best =
    videos.find((v) => v.type === "Trailer" && v.official) ??
    videos.find((v) => v.type === "Trailer") ??
    videos.find((v) => v.type === "Teaser");
  return youtubeTrailer(best?.key);
}

function details(m) {
  return {
    ...summary(m),
    certification: certification(m),
    trailer: trailer(m),
    description: m.overview || "",
    imdbId: m.imdb_id || m.external_ids?.imdb_id || null,
    tmdbId: String(m.id),
    posterLarge: image("w780", m.poster_path),
    // Backdrops without text on them (language "null") read as stills. Cards play them as a
    // preview, so w780: sharp on a grown card, and quick to load.
    screenshots: (m.images?.backdrops ?? []).slice(0, 6).map((b) => image("w780", b.file_path)),
    cast: (m.credits?.cast ?? []).slice(0, 15).map((c) => ({
      name: c.name,
      character: c.character || null,
      photo: image("w185", c.profile_path),
    })),
    downloads: [],
  };
}

async function rawMovie(nativeId) {
  if (!/^\d{1,9}$/.test(nativeId)) return null;
  try {
    return await api(
      `/movie/${nativeId}`,
      { append_to_response: "credits,videos,external_ids,release_dates,images", include_image_language: "null" },
      24 * HOUR
    );
  } catch (err) {
    if (err.upstreamStatus === 404) return null;
    throw err;
  }
}

module.exports = {
  id: "tmdb",
  name: "TMDB",
  source: "api",
  enabled: Boolean(apiKey),
  disabledReason: "THE_MOVIE_DB_API_KEY is not set (put it in api.ruscello/.env)",
  ids: ["tmdbId", "imdbId"],
  mediaHosts: ["image.tmdb.org"],

  catalog: {
    rows: () => rowDefinitions().map(({ key, title }) => ({ key, title })),

    async row(key, page = 1) {
      const def = rowDefinitions().find((r) => r.key === key);
      if (!def) return null;
      const data = await api(def.path, { ...def.params, page }, HOUR);
      const { items, hasMore } = listPage(data, page);
      return { title: def.title, items, page, hasMore };
    },

    searchOptions,
    search,

    async movie(nativeId) {
      const m = await rawMovie(nativeId);
      return m ? details(m) : null;
    },

    async similar(nativeId) {
      if (!/^\d{1,9}$/.test(nativeId)) return [];
      const data = await api(`/movie/${nativeId}/recommendations`, {}, 24 * HOUR);
      return listPage(data, 1).items;
    },
  },
};
