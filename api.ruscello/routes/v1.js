// The app's API. Provider-neutral: responses use the shapes documented in providers/index.js,
// and every image/file URL points back here, so clients never contact a provider.
//
//   GET /api/v1                                   API info and providers
//   GET /api/v1/home                              { hero, rows: [{ id, title }] }
//   GET /api/v1/rows/:rowId?page=                 { id, title, items, page, hasMore }
//   GET /api/v1/search?q=&page=                   { query, items, total, page, hasMore }
//   GET /api/v1/movies/:id                        Details
//   GET /api/v1/movies/:id/similar                { items }
//   GET /api/v1/movies/:id/downloads/:dl.torrent  the .torrent file
//   GET /api/v1/movies/:id/downloads/:dl/stream   the video, streamed from the torrent (Range)
//   GET /api/v1/movies/:id/downloads/:dl/status   { ready, peers, downloadSpeed, downloaded, size }
//   GET /api/v1/images/:key                       a provider image (cached)
//
// The viewer's own data (single user, no accounts; never cached):
//   GET    /api/v1/me/movies/:id                  { inList, progress: { downloadId, position, duration } | null }
//   PUT    /api/v1/me/list/:id, DELETE same      add to / remove from "My list"
//   PUT    /api/v1/me/progress/:id               { position, duration, downloadId } (seconds)
//   DELETE /api/v1/me/progress/:id
// Home also lists personal rows (me.continue, me.list, me.because) when they have movies.
const express = require("express");
const { describe, primaryCatalog, providers, resolveId } = require("../providers");
const { getImage, sendDownload } = require("../lib/media");
const me = require("../lib/me");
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
async function movieDetails(id) {
  const { provider, nativeId } = withCatalog(id);
  const movie = await provider.catalog.movie(nativeId);
  if (!movie) throw notFound("Movie not found");
  return {
    ...movie,
    downloads: movie.downloads.map((d) => ({
      ...d,
      stream: infoHashOf(d.magnet) ? `/api/v1/movies/${movie.id}/downloads/${d.id}/stream` : null,
    })),
  };
}

async function findDownload(id, downloadId) {
  const movie = await movieDetails(id);
  const download = movie.downloads.find((d) => d.id === downloadId);
  if (!download?.stream) throw notFound("Download not found");
  return { movie, download, infoHash: infoHashOf(download.magnet) };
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
  res.json({ name: "Filmingo API", version: 1, providers: describe() });
});

router.get("/home", async (req, res) => {
  const mine = (await personalRows()).map((r) => ({ id: `me.${r.key}`, title: r.title }));
  const rows = primaryCatalog.catalog.rows().map((r) => ({ id: `${primaryCatalog.id}.${r.key}`, title: r.title }));
  // Hero: the first movie with a backdrop from the first row (shares that row's cached request).
  const first = rows[0] && (await primaryCatalog.catalog.row(rows[0].id.split(".")[1], 1).catch(() => null));
  const hero = first?.items.find((m) => m.backdrop && m.summary) ?? first?.items[0] ?? null;
  res.json({ hero, rows: [...mine, ...rows] });
});

router.get("/rows/:rowId", async (req, res) => {
  if (req.params.rowId.startsWith("me.")) {
    const row = (await personalRows()).find((r) => `me.${r.key}` === req.params.rowId);
    // A personal row can empty out (e.g. last movie removed from the list): send it empty.
    return res.json({ id: req.params.rowId, title: row?.title ?? "", items: row?.items ?? [], page: 1, hasMore: false });
  }
  const { provider, key } = resolveRow(req.params.rowId);
  const row = await provider.catalog.row(key, pageParam(req.query.page));
  if (!row) throw notFound("Unknown row");
  res.json({ id: req.params.rowId, ...row });
});

router.get("/search", async (req, res) => {
  const query = String(req.query.q ?? "").trim();
  if (!query || query.length > 100) throw badRequest("q must be 1 to 100 characters");
  const result = await primaryCatalog.catalog.search(query, pageParam(req.query.page));
  res.json({ query, ...result });
});

router.get("/movies/:id", async (req, res) => {
  res.json(await movieDetails(req.params.id));
});

router.get("/movies/:id/similar", async (req, res) => {
  const { provider, nativeId } = withCatalog(req.params.id);
  res.json({ items: await provider.catalog.similar(nativeId) });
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
  const { position, duration, downloadId } = req.body ?? {};
  const valid = (n) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n < 24 * 3600;
  if (!valid(position) || (duration != null && !valid(duration))) throw badRequest("position and duration must be seconds");
  if (downloadId != null && (typeof downloadId !== "string" || downloadId.length > 100)) throw badRequest("invalid downloadId");
  me.saveProgress(await movieDetails(req.params.id), { position, duration, downloadId });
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
