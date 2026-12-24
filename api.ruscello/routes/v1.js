// The app's API. Provider-neutral: responses use the shapes documented in providers/index.js,
// and every image/file URL points back here, so clients never contact a provider.
//
//   GET /api/v1                                   API info and providers
//   GET /api/v1/home?source=                      { hero, rows: [{ id, title }] }; `source`
//                                                 limits it to torrent catalogues, or (api) to
//                                                 those an embed player can play, and leaves
//                                                 out the personal rows
//   GET /api/v1/rows/:rowId?page=                 { id, title, items, page, hasMore }
//   GET /api/v1/search/options                    filter values, merged from every catalog
//   GET /api/v1/search?q=&genre=&quality=&rating=&year=&language=&sort=&page=
//                                                 { items, total | null, page, hasMore }, from
//                                                 every catalog that supports the filters
//   GET /api/v1/movies/:id                        Details, with `stream` on each download and
//                                                 `streams` (embed players, for API streaming)
//   GET /api/v1/movies/:id/seasons/:season        { season, episodes: [Episode + streams] }: a
//                                                 series' aired episodes in that season
//   GET /api/v1/movies/:id/similar                { items }
//   GET /api/v1/movies/:id/downloads/:dl.torrent  the .torrent file
//   GET /api/v1/movies/:id/downloads/:dl/stream   the video, streamed from the torrent (Range)
//   GET /api/v1/movies/:id/downloads/:dl/status   { ready, peers, downloadSpeed, downloaded, size }
//   GET /api/v1/movies/:id/downloads/:dl/info     { container, codec, width, height, bitDepth,
//                                                 hdr }: what the video file is (HDR format
//                                                 "Dolby Vision" | "HDR10+" | "HDR10" | "HLG" | null)
//   GET /api/v1/movies/:id/downloads/:dl/subtitles  { items: [{ id, label, language, file }] }:
//                                                 subtitle files in the torrent
//   GET /api/v1/movies/:id/downloads/:dl/subtitles/:n.vtt  one of them, as WebVTT
//   GET /api/v1/movies/:id/downloads/:dl/subtitles/search?language=eng
//                                                 { items: [{ id, label, fileName, language,
//                                                 languageName, downloads, hearingImpaired,
//                                                 matchesVideo, file }] }: OpenSubtitles, best
//                                                 match for this video first
//   GET /api/v1/subtitles/online/:key.vtt         one of those, as WebVTT
//   GET /api/v1/images/:key                       a provider image (cached)
//
// The viewer's own data (single user, no accounts; never cached):
//   GET    /api/v1/me/movies/:id                  { inList, progress: { downloadId, position, duration,
//                                                 season, episode } | null } (season and episode
//                                                 for a series: the episode last watched)
//   PUT    /api/v1/me/list/:id, DELETE same      add to / remove from "My list"
//   PUT    /api/v1/me/progress/:id               { position, duration, downloadId, season?, episode? }
//   DELETE /api/v1/me/progress/:id
// Home also lists personal rows (me.continue, me.list, me.because) when they have movies.
const express = require("express");
const { describe, primaryCatalog, providers, resolveId } = require("../providers");
const { describePlayers, playableIds, streamsFor } = require("../providers/players");

const catalogs = providers.filter((p) => p.catalog);
const { getImage, sendDownload } = require("../lib/media");
const me = require("../lib/me");
const { onlineSubtitle, searchSubtitles } = require("../lib/onlineSubtitles");
const { outsideRequest } = require("../lib/requestLog");
const torrents = require("../lib/torrentStream");

const router = express.Router();

const badRequest = (message) => Object.assign(new Error(message), { status: 400 });
const notFound = (message) => Object.assign(new Error(message), { status: 404 });

function pageParam(value) {
  if (value === undefined) return 1;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 500) throw badRequest("page must be an integer from 1 to 500");
  return n;
}

// Row ids are "<provider>.<key>", e.g. "yts.popular".
function resolveRow(rowId) {
  const [providerId, key] = rowId.split(".", 2);
  const provider = providers.find((p) => p.id === providerId && p.catalog);
  if (!provider || !key) throw notFound("Unknown row");
  return { provider, key };
}

function withCatalog(id) {
  const { provider, nativeId } = resolveId(id);
  if (!provider.catalog) throw notFound("Unknown id");
  return { provider, nativeId };
}

// Catalogue responses change slowly and are cached server-side; let browsers reuse them
// briefly too. Anything personal (home, me.* rows, /me) must not be cached.
router.use((req, res, next) => {
  const personal = req.path === "/home" || req.path.startsWith("/me/") || req.path.startsWith("/rows/me.");
  res.set("Cache-Control", personal ? "no-store" : "public, max-age=300");
  next();
});

const infoHashOf = (magnet) => /xt=urn:btih:([a-f0-9]{40})/i.exec(magnet ?? "")?.[1]?.toLowerCase() ?? null;

// Details plus a `stream` path on each download that can be streamed (has a magnet).
// A movie without downloads of its own (e.g. from TMDB) gets the torrents a torrent
// catalogue has for the same IMDb id. A series has neither: it plays episode by episode
// (/seasons/:season).
async function movieDetails(id) {
  const { provider, nativeId } = withCatalog(id);
  const movie = await provider.catalog.movie(nativeId);
  if (!movie) throw notFound("Movie not found");
  if (movie.kind === "series") return { ...movie, streams: [], downloads: [] };
  const downloads = movie.downloads.length > 0 ? movie.downloads : await linkedDownloads(movie.imdbId);
  return {
    ...movie,
    streams: streamsFor({ imdbId: movie.imdbId, tmdbId: movie.tmdbId }),
    downloads: downloads.map((d) => ({
      ...d,
      stream: infoHashOf(d.magnet) ? `/api/v1/movies/${movie.id}/downloads/${d.id}/stream` : null,
    })),
  };
}

// Downloads of the same movie in a torrent catalogue. Their `file` paths keep pointing at
// that catalogue's movie; `stream` paths are built on the movie asked for.
async function linkedDownloads(imdbId) {
  if (!imdbId) return [];
  for (const provider of catalogs.filter((p) => p.catalog.findByImdbId)) {
    const match = await provider.catalog.findByImdbId(imdbId).catch(() => null);
    if (match?.downloads.length) return match.downloads;
  }
  return [];
}

async function findDownload(id, downloadId) {
  const movie = await movieDetails(id);
  const download = movie.downloads.find((d) => d.id === downloadId);
  if (!download?.stream) throw notFound("Download not found");
  return { movie, download, infoHash: infoHashOf(download.magnet) };
}

// A card hovered (or focused on a TV) plays its movie's stills. A card whose list doesn't
// carry them (`stills`, e.g. TMDB's) gets them from the movie's details, which take about a
// second the first time (the provider, then the linked-torrent lookup). So whenever a list
// goes out, its movies' details are built here in the background, a few at a time, and are
// cached by the time a card is hovered. Details already cached cost nothing.
const PREFETCH_AT_ONCE = 8;
const PREFETCH_QUEUE_MAX = 200;
const prefetchQueue = [];
let prefetching = 0;

function prefetchDetails(movies) {
  // First come, first fetched: a page asks for its top rows first, and those are the cards
  // seen first. When the queue is full (a page of many rows), later ones wait for a hover.
  for (const movie of movies) {
    if (movie.stills?.length) continue;
    if (prefetchQueue.length < PREFETCH_QUEUE_MAX && !prefetchQueue.includes(movie.id)) prefetchQueue.push(movie.id);
  }
  while (prefetching < PREFETCH_AT_ONCE && prefetchQueue.length > 0) {
    prefetching++;
    // Outside the request that queued it: its work isn't part of that request's log.
    outsideRequest(() => movieDetails(prefetchQueue.shift()))
      .catch(() => {}) // only a head start: a hover asks again if this failed
      .finally(() => {
        prefetching--;
        prefetchDetails([]);
      });
  }
}

// Personal rows, in order, only when they have movies: [{ key, title, items }].
async function personalRows() {
  const rows = [
    { key: "continue", title: "Continue watching", items: me.continueWatching() },
    { key: "list", title: "My list", items: me.list() },
  ];
  const last = me.lastWatched();
  if (last) {
    const items = await similarTo(last.id).catch(() => []);
    rows.push({ key: "because", title: `Because you watched ${last.title}`, items });
  }
  return rows.filter((r) => r.items.length > 0);
}

function similarTo(id) {
  const { provider, nativeId } = withCatalog(id);
  return provider.catalog.similar(nativeId);
}

router.get("/", (req, res) => {
  res.json({ name: "Filmingo API", version: 1, providers: describe(), players: describePlayers() });
});

router.get("/home", async (req, res) => {
  const source = req.query.source;
  if (source !== undefined && !["torrent", "api"].includes(source)) throw badRequest("source must be torrent or api");
  // The common home: personal rows, then every catalog's rows, the primary one first.
  // In a section, its own kind of catalogue comes first (TMDB before YTS under API streaming).
  // Catalogues of the same standing (TMDB's movies and series) take turns, row by row, so
  // series don't wait below every movie row.
  const rowsOf = (catalogList) => interleave(catalogList.map((p) => p.catalog.rows().map((r) => ({ id: `${p.id}.${r.key}`, title: r.title }))));
  const rows = source
    ? [...rowsOf(catalogs.filter((p) => p.source === source)), ...rowsOf(catalogs.filter((p) => p.source !== source && inSection(p, source)))]
    : [...rowsOf([primaryCatalog]), ...rowsOf(catalogs.filter((p) => p !== primaryCatalog))];
  const mine = source ? [] : (await personalRows()).map((r) => ({ id: `me.${r.key}`, title: r.title }));
  // Hero: the first movie with a backdrop from the first row (shares that row's cached request).
  const first = rows[0] && (await resolveRowData(rows[0].id).catch(() => null));
  const hero = first?.items.find((m) => m.backdrop && m.summary) ?? first?.items[0] ?? null;
  res.json({ hero, rows: [...mine, ...rows] });
});

// [[a1, a2, a3], [b1]] -> [a1, b1, a2, a3]
function interleave(lists) {
  const result = [];
  const longest = Math.max(0, ...lists.map((list) => list.length));
  for (let i = 0; i < longest; i++) {
    for (const list of lists) if (i < list.length) result.push(list[i]);
  }
  return result;
}

// Torrent streaming lists torrent catalogues; API streaming lists API catalogues and any
// other catalogue whose movies an embed player can play (by IMDb or TMDB id).
function inSection(provider, source) {
  if (provider.source === source) return true;
  return source === "api" && (provider.ids ?? []).some((id) => playableIds().includes(id));
}

function resolveRowData(rowId, page = 1) {
  const { provider, key } = resolveRow(rowId);
  return provider.catalog.row(key, page);
}

router.get("/rows/:rowId", async (req, res) => {
  if (req.params.rowId.startsWith("me.")) {
    const row = (await personalRows()).find((r) => `me.${r.key}` === req.params.rowId);
    // A personal row can empty out (e.g. last movie removed from the list): send it empty.
    prefetchDetails(row?.items ?? []);
    return res.json({ id: req.params.rowId, title: row?.title ?? "", items: row?.items ?? [], page: 1, hasMore: false });
  }
  const row = await resolveRowData(req.params.rowId, pageParam(req.query.page));
  if (!row) throw notFound("Unknown row");
  prefetchDetails(row.items);
  res.json({ id: req.params.rowId, ...row });
});

// Filter values offered by any catalog, merged.
function searchOptions() {
  const union = (key) => [...new Set(catalogs.flatMap((p) => p.catalog.searchOptions?.[key] ?? []))];
  return {
    genres: union("genres").sort(),
    qualities: union("qualities"),
    languages: union("languages"),
    sorts: union("sorts"),
    minRating: catalogs.some((p) => p.catalog.searchOptions?.minRating),
    year: catalogs.some((p) => p.catalog.searchOptions?.year),
  };
}

router.get("/search/options", (req, res) => {
  res.json(searchOptions());
});

// Parse and check search filters against the offered options.
function searchFilters(q) {
  const options = searchOptions();
  const pick = (name, allowed) => {
    const value = q[name] === undefined || q[name] === "" ? undefined : String(q[name]);
    if (value !== undefined && !allowed.includes(value)) throw badRequest(`unknown ${name}: ${value}`);
    return value;
  };
  const query = String(q.q ?? "").trim();
  if (query.length > 100 || /[<>]/.test(query)) throw badRequest("q must be at most 100 characters, without < or >");
  const minRating = q.rating ? Number(q.rating) : undefined;
  if (minRating !== undefined && !(Number.isInteger(minRating) && minRating >= 1 && minRating <= 9)) throw badRequest("rating must be 1 to 9");
  const year = q.year ? Number(q.year) : undefined;
  if (year !== undefined && !(Number.isInteger(year) && year >= 1900 && year <= new Date().getFullYear() + 1)) throw badRequest("invalid year");
  return {
    query: query || undefined,
    genre: pick("genre", options.genres),
    quality: pick("quality", options.qualities),
    language: pick("language", options.languages),
    sort: pick("sort", options.sorts),
    minRating,
    year,
  };
}

// Can this catalog apply every filter that's set?
function supports(provider, filters) {
  const o = provider.catalog.searchOptions ?? {};
  return (
    (!filters.genre || o.genres?.includes(filters.genre)) &&
    (!filters.quality || o.qualities?.includes(filters.quality)) &&
    (!filters.language || o.languages?.includes(filters.language)) &&
    (!filters.sort || o.sorts?.includes(filters.sort)) &&
    (!filters.minRating || o.minRating) &&
    (!filters.year || o.year)
  );
}

// Search every catalog that supports the filters and merge the results.
router.get("/search", async (req, res) => {
  const filters = searchFilters(req.query);
  const page = pageParam(req.query.page);
  const results = await Promise.all(
    catalogs.filter((p) => p.catalog.search && supports(p, filters)).map((p) => p.catalog.search(filters, page))
  );
  // Catalogues take turns, so each one's best matches (a series among movies) come early.
  // A provider's list can shift between the pages it fetches (new movies arrive), so the same
  // movie may come back twice: keep the first.
  const seen = new Set();
  const items = interleave(results.map((r) => r.items)).filter((m) => !seen.has(m.id) && seen.add(m.id));
  prefetchDetails(items);
  res.json({
    items,
    total: results.some((r) => r.total == null) ? null : results.reduce((n, r) => n + r.total, 0),
    page,
    hasMore: results.some((r) => r.hasMore),
  });
});

router.get("/movies/:id", async (req, res) => {
  res.json(await movieDetails(req.params.id));
});

router.get("/movies/:id/seasons/:season", async (req, res) => {
  const { provider, nativeId } = withCatalog(req.params.id);
  const season = Number(req.params.season);
  if (!provider.catalog.episodes || !Number.isInteger(season) || season < 0 || season > 9999) throw notFound("Season not found");
  const [series, episodes] = await Promise.all([movieDetails(req.params.id), provider.catalog.episodes(nativeId, season)]);
  if (!episodes) throw notFound("Season not found");
  const ids = { imdbId: series.imdbId, tmdbId: series.tmdbId };
  res.json({
    season,
    episodes: episodes.map((e) => ({ ...e, streams: streamsFor({ ...ids, season: e.season, episode: e.episode }) })),
  });
});

router.get("/movies/:id/similar", async (req, res) => {
  const { provider, nativeId } = withCatalog(req.params.id);
  const items = await provider.catalog.similar(nativeId);
  prefetchDetails(items);
  res.json({ items });
});

router.get("/movies/:id/downloads/:file", async (req, res) => {
  const { provider, nativeId } = resolveId(req.params.id);
  const match = /^([a-z0-9]+)\.torrent$/.exec(req.params.file);
  const file = match && provider.downloads && (await provider.downloads.file(nativeId, match[1]));
  if (!file) throw notFound("Download not found");
  await sendDownload(res, file.url, file);
});

router.get("/movies/:id/downloads/:dl/stream", async (req, res) => {
  const { download, infoHash } = await findDownload(req.params.id, req.params.dl);
  await torrents.serve(req, res, { infoHash, magnet: download.magnet });
});

router.get("/movies/:id/downloads/:dl/status", async (req, res) => {
  const { infoHash } = await findDownload(req.params.id, req.params.dl);
  res.set("Cache-Control", "no-store").json(torrents.status(infoHash) ?? { ready: false, peers: 0, downloadSpeed: 0, downloaded: 0, size: null });
});

router.get("/movies/:id/downloads/:dl/info", async (req, res) => {
  const { download, infoHash } = await findDownload(req.params.id, req.params.dl);
  // A file never changes: browsers may keep this for a day.
  res.set("Cache-Control", "public, max-age=86400").json(await torrents.mediaInfo(infoHash, download.magnet));
});

router.get("/movies/:id/downloads/:dl/subtitles", async (req, res) => {
  const { movie, download, infoHash } = await findDownload(req.params.id, req.params.dl);
  const items = await torrents.subtitles(infoHash, download.magnet);
  res.json({
    items: items.map((s) => ({
      id: String(s.index),
      label: s.label,
      language: s.language,
      file: `/api/v1/movies/${movie.id}/downloads/${download.id}/subtitles/${s.index}.vtt`,
    })),
  });
});

// Before /subtitles/:file, which would take "search" for a file name.
router.get("/movies/:id/downloads/:dl/subtitles/search", async (req, res) => {
  const { movie, download, infoHash } = await findDownload(req.params.id, req.params.dl);
  const video = await torrents.videoFileOf(infoHash, download.magnet);
  const items = await searchSubtitles(movie, String(req.query.language || "eng"), video);
  res.json({ items });
});

router.get("/subtitles/online/:file", async (req, res) => {
  const match = /^([A-Za-z0-9_-]{1,2000})\.vtt$/.exec(req.params.file);
  if (!match) throw notFound("Subtitle not found");
  const vtt = await onlineSubtitle(match[1]);
  res.set({ "Content-Type": "text/vtt; charset=utf-8", "Cache-Control": "public, max-age=86400" }).send(vtt);
});

router.get("/movies/:id/downloads/:dl/subtitles/:file", async (req, res) => {
  const match = /^(\d{1,4})\.vtt$/.exec(req.params.file);
  if (!match) throw notFound("Subtitle not found");
  const { download, infoHash } = await findDownload(req.params.id, req.params.dl);
  await torrents.serveSubtitle(res, { infoHash, magnet: download.magnet, index: Number(match[1]) });
});

// --- The viewer's own data ---------------------------------------------------------------

router.get("/me/movies/:id", (req, res) => {
  resolveId(req.params.id);
  res.json(me.movieState(req.params.id));
});

router.put("/me/list/:id", async (req, res) => {
  me.addToList(await movieDetails(req.params.id));
  res.json(me.movieState(req.params.id));
});

router.delete("/me/list/:id", (req, res) => {
  me.removeFromList(req.params.id);
  res.json(me.movieState(req.params.id));
});

router.put("/me/progress/:id", express.json(), async (req, res) => {
  const { position, duration, downloadId, season, episode } = req.body ?? {};
  const valid = (n) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n < 24 * 3600;
  if (!valid(position) || (duration != null && !valid(duration))) throw badRequest("position and duration must be seconds");
  if (downloadId != null && (typeof downloadId !== "string" || downloadId.length > 100)) throw badRequest("invalid downloadId");
  const episodeNumber = (n) => n == null || (Number.isInteger(n) && n >= 0 && n <= 99999);
  if (!episodeNumber(season) || !episodeNumber(episode) || (season == null) !== (episode == null)) {
    throw badRequest("season and episode must be given together, as whole numbers");
  }
  me.saveProgress(await movieDetails(req.params.id), { position, duration, downloadId, season, episode });
  res.json(me.movieState(req.params.id));
});

router.delete("/me/progress/:id", (req, res) => {
  me.removeProgress(req.params.id);
  res.json(me.movieState(req.params.id));
});

router.get("/images/:key", async (req, res) => {
  const { file, contentType } = await getImage(req.params.key);
  // Keyed by source URL, so the content never changes: cache for a month.
  res.set({ "Content-Type": contentType, "Cache-Control": "public, max-age=2592000, immutable" });
  res.sendFile(file);
});

module.exports = router;
