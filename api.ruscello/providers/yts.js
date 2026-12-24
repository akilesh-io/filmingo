// YTS (https://yts.pw/api): movie catalogue with torrents.
//
// API quirks handled here, so nothing above this file needs to know them:
// - sort_by=seeds/peers are ignored (results come back in date_added order), so "what's
//   popular now" is this year's releases by download count.
// - list_movies omits `movies` when there are no results.
// - movie_details for an unknown id returns a movie with id 0.
// - movie_suggestions reports movie_count 0 even when it returns movies.
// - images and .torrent URLs on yts.pw redirect to img.yts.pw.
// - `language` and `year` parameters are ignored. Search with those filters (or sorted by
//   year) uses the local index (providers/ytsIndex.js) once it has been built; until then a
//   year alone works as `query_term`, and otherwise we filter each fetched page.
// - sort_by=year/title return junk (year 0, empty titles) first, so they aren't offered.
const { cachedJson, fetchJson, upstreamError } = require("../lib/cachedJson");
const { createYtsIndex } = require("./ytsIndex");
const { imagePath } = require("../lib/media");
const { youtubeTrailer } = require("./trailer");
const config = require("../config");

const BASE_URL = config.catalogs.yts.apiUrl.replace(/\/+$/, "");
const PAGE_SIZE = 20;
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

// Magnet trackers recommended by the YTS API docs.
const TRACKERS = [
  "udp://tracker.opentrackr.org:1337/announce",
  "udp://tracker.torrent.eu.org:451/announce",
  "udp://tracker.dler.org:6969/announce",
  "udp://open.stealth.si:80/announce",
  "udp://open.demonii.com:1337/announce",
  "https://tracker.moeblog.cn:443/announce",
  "udp://open.dstud.io:6969/announce",
  "udp://tracker.srv00.com:6969/announce",
  "https://tracker.zhuqiy.com:443/announce",
  "https://tracker.pmman.tech:443/announce",
];

function queryString(params) {
  return new URLSearchParams(
    Object.entries(params)
      .filter(([, v]) => v !== undefined && v !== null && v !== "")
      .sort(([a], [b]) => a.localeCompare(b))
  ).toString();
}

function readData(json) {
  if (json?.status !== "ok") throw upstreamError(`YTS error: ${json?.status_message || "invalid response"}`);
  return json.data;
}

function api(endpoint, params, ttlMs) {
  const query = queryString(params);
  return cachedJson(`yts:${endpoint}?${query}`, `${BASE_URL}/${endpoint}.json?${query}`, ttlMs, readData);
}

// Crawling reads thousands of pages once each: not worth caching.
const searchIndex = createYtsIndex({
  fetchList: (params) => fetchJson(`${BASE_URL}/list_movies.json?${queryString(params)}`, readData),
  summary: (m) => summary(m),
});

// --- Home rows: key -> list_movies params -------------------------------------------------

function rowDefinitions() {
  const year = new Date().getFullYear();
  const genre = (key, title) => ({ key, title, params: { genre: key, sort_by: "download_count" } });
  return [
    { key: "now", title: `Popular in ${year}`, params: { query_term: String(year), sort_by: "download_count" } },
    { key: "new", title: "Recently added", params: { sort_by: "date_added" } },
    { key: "lastyear", title: `Biggest of ${year - 1}`, params: { query_term: String(year - 1), sort_by: "download_count" } },
    { key: "popular", title: "All-time popular", params: { sort_by: "download_count" } },
    { key: "top", title: "Top rated", params: { minimum_rating: 8, sort_by: "download_count" } },
    { key: "liked", title: "Fan favourites", params: { sort_by: "like_count" } },
    genre("action", "Action"),
    genre("comedy", "Comedy"),
    genre("sci-fi", "Sci-fi"),
    genre("thriller", "Thrillers"),
    genre("horror", "Horror"),
    genre("animation", "Animation"),
    genre("romance", "Romance"),
    genre("documentary", "Documentaries"),
  ];
}

// --- Search -----------------------------------------------------------------------------

const SEARCH_PAGE_SIZE = 50;
// Filters YTS can't apply (language, year with a text query) are applied here, over this
// many YTS pages per results page, so rare languages still find matches.
const FILTER_SCAN_PAGES = 10;
const SORTS = { latest: "date_added", popular: "download_count", liked: "like_count", rating: "rating", year: "year" };

const searchOptions = {
  genres: ["Action", "Adventure", "Animation", "Biography", "Comedy", "Crime", "Documentary", "Drama", "Family", "Fantasy", "Film-Noir", "History", "Horror", "Music", "Musical", "Mystery", "Romance", "Sci-Fi", "Sport", "Thriller", "War", "Western"],
  qualities: ["480p", "720p", "1080p", "1080p.x265", "2160p", "3D"],
  // Languages YTS has many titles in (ISO 639-1, as in its `language` field).
  languages: ["en", "hi", "ta", "te", "ml", "kn", "bn", "mr", "ja", "ko", "zh", "fr", "es", "de", "it", "pt", "ru", "tr", "ar", "fa", "pl", "sv", "da", "no", "nl", "th", "id", "tl"],
  sorts: Object.keys(SORTS),
  minRating: true,
  year: true,
};

// Filters the YTS API can't apply go to the local index, once it's built.
function needsIndex({ year, language, sort }) {
  return Boolean(year || language || sort === "year");
}

async function search(filters, page = 1) {
  if (needsIndex(filters) && searchIndex.isReady()) return searchIndex.search(filters, page);
  return searchApi(filters, page);
}

async function searchApi({ query, genre, quality, minRating, year, language, sort = "popular" }, page = 1) {
  const yearAsQuery = year && !query; // the only way YTS narrows by year
  const params = {
    query_term: query || (yearAsQuery ? String(year) : undefined),
    genre: genre?.toLowerCase(),
    quality,
    minimum_rating: minRating || undefined,
    sort_by: SORTS[sort] ?? SORTS.popular,
    order_by: "desc",
    limit: SEARCH_PAGE_SIZE,
  };
  const fetchPage = (n) => api("list_movies", { ...params, page: n }, 30 * MINUTE);

  if (!language && !year) {
    const data = await fetchPage(page);
    return { items: (data.movies ?? []).map(summary), total: data.movie_count, hasMore: page * SEARCH_PAGE_SIZE < data.movie_count };
  }

  // Filter ourselves over a window of YTS pages. Totals are then unknown.
  const first = (page - 1) * FILTER_SCAN_PAGES + 1;
  const head = await fetchPage(first);
  const lastPage = Math.ceil(head.movie_count / SEARCH_PAGE_SIZE);
  const rest = await Promise.all(
    Array.from({ length: Math.max(0, Math.min(FILTER_SCAN_PAGES, lastPage - first + 1) - 1) }, (_, i) => fetchPage(first + 1 + i))
  );
  const items = [head, ...rest]
    .flatMap((d) => d.movies ?? [])
    .map(summary)
    .filter((m) => (!language || m.language === language) && (!year || m.year === Number(year))); // a year query also matches titles
  return { items, total: null, hasMore: first + FILTER_SCAN_PAGES <= lastPage };
}

// --- Normalization -------------------------------------------------------------------------

function summary(m) {
  return {
    id: `yts-${m.id}`,
    title: m.title,
    year: m.year,
    rating: m.rating,
    runtime: m.runtime || null,
    genres: m.genres ?? [],
    summary: m.summary || m.description_full || "",
    certification: m.mpa_rating || null,
    language: m.language || null,
    poster: imagePath(m.medium_cover_image),
    backdrop: imagePath(m.background_image_original || m.background_image),
    thumb: imagePath(still(m, "medium")),
    thumbLarge: imagePath(still(m, "large")),
    // The card's hover preview plays these straight away, without fetching the details.
    stills: [1, 2, 3].map((n) => imagePath(still(m, "large", n))).filter(Boolean),
    trailer: youtubeTrailer(m.yt_trailer_code),
  };
}

// A sharp landscape still for cards. YTS's background images are pre-blurred (they're its
// site's page backgrounds); its screenshots aren't, and list results don't name them, but
// they sit beside the background with fixed names (medium ~350px wide, large ~1280px;
// numbered 1 to 3). Unverified per movie: the frontend falls back to `backdrop`, then
// `poster`, if one fails, and the hover preview skips a still that doesn't load.
function still(m, size, number = 1) {
  const bg = m.background_image_original || m.background_image;
  return bg && /\/background(_original)?\.jpg$/.test(bg) ? bg.replace(/background(_original)?\.jpg$/, `${size}-screenshot${number}.jpg`) : null;
}

function magnet(m, t) {
  const name = `${m.title_long} [${t.quality}] [${t.type}]`;
  return `magnet:?xt=urn:btih:${t.hash}&dn=${encodeURIComponent(name)}${TRACKERS.map((tr) => `&tr=${encodeURIComponent(tr)}`).join("")}`;
}

function details(m) {
  const base = summary(m);
  return {
    ...base,
    description: m.description_full || m.description_intro || base.summary,
    imdbId: m.imdb_code || null,
    posterLarge: imagePath(m.large_cover_image),
    screenshots: [1, 2, 3].map((n) => imagePath(m[`large_screenshot_image${n}`])).filter(Boolean),
    cast: (m.cast ?? []).map((c) => ({ name: c.name, character: c.character_name || null, photo: imagePath(c.url_small_image) })),
    downloads: (m.torrents ?? []).map((t) => {
      const id = t.hash.toLowerCase();
      return {
        id,
        quality: t.quality,
        kind: t.type,
        codec: t.video_codec,
        audioChannels: t.audio_channels,
        size: t.size,
        sizeBytes: t.size_bytes,
        seeds: t.seeds,
        peers: t.peers,
        uploadedAt: t.date_uploaded_unix ? t.date_uploaded_unix * 1000 : null,
        magnet: magnet(m, t),
        file: `/api/v1/movies/${base.id}/downloads/${id}.torrent`,
      };
    }),
  };
}

async function rawMovie(nativeId) {
  if (!/^\d{1,9}$/.test(nativeId)) return null;
  const data = await api("movie_details", { movie_id: nativeId, with_images: true, with_cast: true }, 24 * HOUR);
  return data.movie?.id ? data.movie : null;
}

module.exports = {
  id: "yts",
  name: "YTS",
  source: "torrent",
  // Details carry an IMDb id, so embed players keyed by it can play these movies too.
  ids: ["imdbId"],
  mediaHosts: ["yts.pw", "img.yts.pw"],

  startBackgroundJobs() {
    if (config.catalogs.yts.searchIndex) searchIndex.start();
  },
  searchIndexStatus: () => (config.catalogs.yts.searchIndex ? searchIndex.status() : null),

  catalog: {
    rows: () => rowDefinitions().map(({ key, title }) => ({ key, title })),

    async row(key, page = 1) {
      const def = rowDefinitions().find((r) => r.key === key);
      if (!def) return null;
      const data = await api("list_movies", { ...def.params, limit: PAGE_SIZE, page }, HOUR);
      const items = (data.movies ?? []).map(summary);
      return { title: def.title, items, page, hasMore: page * PAGE_SIZE < data.movie_count };
    },

    searchOptions,
    search,

    async movie(nativeId) {
      const m = await rawMovie(nativeId);
      return m ? details(m) : null;
    },

    async similar(nativeId) {
      if (!/^\d{1,9}$/.test(nativeId)) return [];
      const data = await api("movie_suggestions", { movie_id: nativeId }, 24 * HOUR);
      return (data.movies ?? []).map(summary);
    },

    // The same movie by IMDb id (YTS search matches IMDb codes), so other catalogues can link
    // to its torrents. List results carry the torrents, so this is one request.
    async findByImdbId(imdbId) {
      if (!/^tt\d{5,10}$/.test(imdbId)) return null;
      const data = await api("list_movies", { query_term: imdbId }, 24 * HOUR);
      const m = (data.movies ?? []).find((x) => x.imdb_code === imdbId);
      return m ? details(m) : null;
    },
  },

  downloads: {
    async file(nativeId, downloadId) {
      const m = await rawMovie(nativeId);
      const t = m?.torrents?.find((x) => x.hash.toLowerCase() === downloadId);
      if (!t) return null;
      return {
        url: t.url,
        filename: `${m.title_long} [${t.quality}] [${t.type}].torrent`,
        contentType: "application/x-bittorrent",
      };
    },
  },
};
