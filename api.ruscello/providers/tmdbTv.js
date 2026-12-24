// TMDB series (https://developer.themoviedb.org): TV shows, listed under API streaming and
// played episode by episode in the embed players (by TMDB or IMDb id, season and episode).
// Ids are "tmdbtv-<TMDB id>". Summaries and details carry `kind: "series"`; details list the
// seasons, and `catalog.episodes(nativeId, season)` a season's episodes.
//
// API quirks handled here:
// - Series genres differ from movie genres ("Action & Adventure", "Sci-Fi & Fantasy"), so
//   each maps to the names the other catalogues use: one genre filter covers both.
// - Season 0 is "Specials" (often hundreds of extras): left out. So are episodes and seasons
//   not aired yet (no player has them), and news and talk shows.
const { apiKey, api, image, trailer, listPage: listPageOf, today, LANGUAGES, MINUTE, HOUR } = require("./tmdbApi");

// TMDB series genre ids -> the genre names they count as.
const GENRES = {
  10759: ["Action", "Adventure"],
  16: ["Animation"],
  35: ["Comedy"],
  80: ["Crime"],
  99: ["Documentary"],
  18: ["Drama"],
  10751: ["Family"],
  10762: ["Kids"],
  9648: ["Mystery"],
  10764: ["Reality"],
  10765: ["Sci-Fi", "Fantasy"],
  10766: ["Soap"],
  10768: ["War"],
  37: ["Western"],
};
const GENRE_IDS = {};
for (const [id, names] of Object.entries(GENRES)) {
  for (const name of names) GENRE_IDS[name] = id;
}
const NEWS = 10763;
const TALK = 10767;
const NOT_SHOWN = [NEWS, TALK];

const genreNames = (ids) => [...new Set(ids.flatMap((id) => GENRES[id] ?? []))];

// --- Home rows ---------------------------------------------------------------------------

function rowDefinitions() {
  const aired = { "first_air_date.lte": today(), without_genres: NOT_SHOWN.join(",") };
  const discover = (params) => ({ path: "/discover/tv", params: { ...aired, sort_by: "popularity.desc", ...params } });
  const language = (key, title, code) => ({ key, title, ...discover({ with_original_language: code, "vote_count.gte": 20 }) });
  const genre = (key, title, name) => ({ key, title, ...discover({ with_genres: GENRE_IDS[name], "vote_count.gte": 100 }) });
  return [
    { key: "trending", title: "Trending series", path: "/trending/tv/week", params: {} },
    { key: "popular", title: "Popular series", ...discover({ "vote_count.gte": 100 }) },
    { key: "top", title: "Top rated series", ...discover({ sort_by: "vote_average.desc", "vote_count.gte": 1000 }) },
    language("korean", "Korean dramas", "ko"),
    language("hindi", "Hindi series", "hi"),
    language("tamil", "Tamil series", "ta"),
    { key: "anime", title: "Anime", ...discover({ with_genres: GENRE_IDS.Animation, with_original_language: "ja", "vote_count.gte": 100 }) },
    genre("crime", "Crime series", "Crime"),
    genre("comedy", "Comedy series", "Comedy"),
    genre("scifi", "Sci-fi and fantasy series", "Sci-Fi"),
    genre("documentary", "Docuseries", "Documentary"),
  ];
}

function listPage(data, page) {
  return listPageOf(data, page, isShowable, summary);
}

// Leave out adult series, ones with no picture for a card, ones not aired yet, and news and
// talk shows.
function isShowable(s) {
  const aired = Boolean(s.first_air_date) && s.first_air_date <= today();
  const genreIds = s.genre_ids ?? s.genres?.map((g) => g.id) ?? [];
  return !s.adult && aired && Boolean(s.poster_path || s.backdrop_path) && !genreIds.some((id) => NOT_SHOWN.includes(id));
}

// --- Search ------------------------------------------------------------------------------

const SORTS = {
  popular: { sort_by: "popularity.desc" },
  latest: { sort_by: "first_air_date.desc", "vote_count.gte": 10 },
  liked: { sort_by: "vote_count.desc" },
  rating: { sort_by: "vote_average.desc", "vote_count.gte": 100 },
};

const searchOptions = {
  genres: Object.keys(GENRE_IDS),
  qualities: [],
  languages: LANGUAGES,
  sorts: Object.keys(SORTS),
  minRating: true,
  year: true,
};

async function search({ query, genre, minRating, year, language, sort = "popular" }, page = 1) {
  if (!query) {
    // Without text, discover applies every filter itself.
    const params = {
      ...SORTS[sort],
      "first_air_date.lte": today(),
      without_genres: NOT_SHOWN.join(","),
      with_genres: genre ? GENRE_IDS[genre] : undefined,
      with_original_language: language,
      "vote_average.gte": minRating,
      first_air_date_year: year,
      include_adult: false,
      page,
    };
    if (minRating && !params["vote_count.gte"]) params["vote_count.gte"] = 50;
    return listPage(await api("/discover/tv", params, 30 * MINUTE), page);
  }

  // Text search (by relevance) only narrows by year; other filters apply to each page here.
  const data = await api("/search/tv", { query, first_air_date_year: year, include_adult: false, page }, 30 * MINUTE);
  const result = listPage(data, page);
  if (!genre && !language && !minRating) return result;
  const items = result.items.filter(
    (s) => (!genre || s.genres.includes(genre)) && (!language || s.language === language) && (!minRating || s.rating >= minRating)
  );
  return { items, total: null, hasMore: result.hasMore };
}

// --- Normalization -----------------------------------------------------------------------

function summary(s) {
  const genreIds = s.genres ? s.genres.map((g) => g.id) : (s.genre_ids ?? []);
  return {
    id: `tmdbtv-${s.id}`,
    kind: "series",
    title: s.name,
    year: s.first_air_date ? Number(s.first_air_date.slice(0, 4)) : null,
    rating: s.vote_count > 0 ? Math.round(s.vote_average * 10) / 10 : null,
    runtime: null,
    genres: genreNames(genreIds),
    summary: s.overview || "",
    certification: null,
    language: s.original_language || null,
    poster: image("w342", s.poster_path),
    backdrop: image("w1280", s.backdrop_path),
    thumb: image("w300", s.backdrop_path),
    thumbLarge: image("w1280", s.backdrop_path),
    trailer: null,
  };
}

// The US rating (e.g. "TV-MA"), else the Indian one, else null.
function certification(s) {
  for (const country of ["US", "IN"]) {
    const rating = s.content_ratings?.results?.find((r) => r.iso_3166_1 === country)?.rating;
    if (rating) return rating;
  }
  return null;
}

// Aired seasons, without "Specials": [{ number, name, episodeCount, year, poster }].
function seasons(s) {
  return (s.seasons ?? [])
    .filter((season) => season.season_number > 0 && season.episode_count > 0 && season.air_date && season.air_date <= today())
    .map((season) => ({
      number: season.season_number,
      name: season.name || `Season ${season.season_number}`,
      episodeCount: season.episode_count,
      year: Number(season.air_date.slice(0, 4)),
      poster: image("w342", season.poster_path),
    }));
}

function details(s) {
  const lastRuntime = s.last_episode_to_air?.runtime;
  return {
    ...summary(s),
    runtime: s.episode_run_time?.[0] || lastRuntime || null, // a typical episode, in minutes
    certification: certification(s),
    trailer: trailer(s),
    description: s.overview || "",
    imdbId: s.external_ids?.imdb_id || null,
    tmdbId: String(s.id),
    posterLarge: image("w780", s.poster_path),
    screenshots: (s.images?.backdrops ?? []).slice(0, 6).map((b) => image("w780", b.file_path)),
    cast: (s.credits?.cast ?? []).slice(0, 15).map((c) => ({
      name: c.name,
      character: c.character || null,
      photo: image("w185", c.profile_path),
    })),
    status: s.status || null, // "Returning Series", "Ended", …
    seasons: seasons(s),
    downloads: [],
  };
}

function episode(e) {
  return {
    season: e.season_number,
    episode: e.episode_number,
    title: e.name || `Episode ${e.episode_number}`,
    summary: e.overview || "",
    still: image("w300", e.still_path),
    stillLarge: image("w780", e.still_path),
    runtime: e.runtime || null,
    airDate: e.air_date || null,
    rating: e.vote_average > 0 ? Math.round(e.vote_average * 10) / 10 : null,
  };
}

const validId = (nativeId) => /^\d{1,9}$/.test(nativeId);

async function notFoundAsNull(request) {
  try {
    return await request();
  } catch (err) {
    if (err.upstreamStatus === 404) return null;
    throw err;
  }
}

module.exports = {
  id: "tmdbtv",
  name: "TMDB series",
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
      if (!validId(nativeId)) return null;
      const s = await notFoundAsNull(() =>
        api(
          `/tv/${nativeId}`,
          { append_to_response: "credits,videos,external_ids,content_ratings,images", include_image_language: "null" },
          6 * HOUR // new episodes air
        )
      );
      return s ? details(s) : null;
    },

    async similar(nativeId) {
      if (!validId(nativeId)) return [];
      const data = await api(`/tv/${nativeId}/recommendations`, {}, 24 * HOUR);
      return listPage(data, 1).items;
    },

    // A season's aired episodes, in order, or null when there's no such season.
    async episodes(nativeId, seasonNumber) {
      if (!validId(nativeId)) return null;
      const season = await notFoundAsNull(() => api(`/tv/${nativeId}/season/${seasonNumber}`, {}, 6 * HOUR));
      if (!season) return null;
      return (season.episodes ?? []).filter((e) => e.air_date && e.air_date <= today()).map(episode);
    },
  },
};
