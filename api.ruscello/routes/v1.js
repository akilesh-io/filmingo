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
//   GET /api/v1/images/:key                       a provider image (cached)
const express = require("express");
const { describe, primaryCatalog, providers, resolveId } = require("../providers");
const { getImage, sendDownload } = require("../lib/media");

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

// Responses change slowly and are cached server-side; let browsers reuse them briefly too.
router.use((req, res, next) => {
  res.set("Cache-Control", "public, max-age=300");
  next();
});

router.get("/", (req, res) => {
  res.json({ name: "Filmingo API", version: 1, providers: describe() });
});

router.get("/home", async (req, res) => {
  const rows = primaryCatalog.catalog.rows().map((r) => ({ id: `${primaryCatalog.id}.${r.key}`, title: r.title }));
  // Hero: the first movie with a backdrop from the first row (shares that row's cached request).
  const first = rows[0] && (await primaryCatalog.catalog.row(rows[0].id.split(".")[1], 1).catch(() => null));
  const hero = first?.items.find((m) => m.backdrop && m.summary) ?? first?.items[0] ?? null;
  res.json({ hero, rows });
});

router.get("/rows/:rowId", async (req, res) => {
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
  const { provider, nativeId } = withCatalog(req.params.id);
  const movie = await provider.catalog.movie(nativeId);
  if (!movie) throw notFound("Movie not found");
  res.json(movie);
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

router.get("/images/:key", async (req, res) => {
  const { file, contentType } = await getImage(req.params.key);
  // Keyed by source URL, so the content never changes: cache for a month.
  res.set({ "Content-Type": contentType, "Cache-Control": "public, max-age=2592000, immutable" });
  res.sendFile(file);
});

module.exports = router;
