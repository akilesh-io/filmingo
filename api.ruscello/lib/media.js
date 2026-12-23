// Third-party media (images, .torrent files) served through this API, so the browser
// never contacts provider hosts. Only hosts that a provider declares are fetched.
//
// Images are cached on disk (CACHE_DIR, default data/cache/images) and served with long
// browser-cache headers. Provider data refers to them as `/api/v1/images/<key>` URLs,
// where <key> is the base64url-encoded source URL (see imagePath()).
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { Readable } = require("node:stream");
const { upstreamError } = require("./cachedJson");

const CACHE_DIR = process.env.CACHE_DIR || path.join(__dirname, "..", "data", "cache");
const IMAGE_DIR = path.join(CACHE_DIR, "images");
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 15_000;
const IMAGE_MAX_AGE_DAYS = 30;

fs.mkdirSync(IMAGE_DIR, { recursive: true });

// Hosts media may be fetched from: filled in by the provider registry.
const allowedHosts = new Set();
function allowHosts(hosts) {
  for (const host of hosts) allowedHosts.add(host.toLowerCase());
}

function isAllowed(url) {
  return (url.protocol === "https:" || url.protocol === "http:") && allowedHosts.has(url.hostname.toLowerCase());
}

const notFound = (message) => Object.assign(new Error(message), { status: 404 });

// The URL a client uses for a provider image (relative to the API's origin).
function imagePath(sourceUrl) {
  return sourceUrl ? `/api/v1/images/${Buffer.from(sourceUrl).toString("base64url")}` : null;
}

function decodeImageKey(key) {
  let url;
  try {
    url = new URL(Buffer.from(key, "base64url").toString("utf8"));
  } catch {
    throw notFound("Unknown image");
  }
  if (!isAllowed(url)) throw notFound("Unknown image");
  return url;
}

// GET an allowlisted URL, following redirects only to allowlisted hosts.
async function fetchAllowed(url) {
  let current = new URL(url);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!isAllowed(current)) throw upstreamError(`refusing to fetch ${current.hostname}`);
    let res;
    try {
      res = await fetch(current, { redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (err) {
      throw upstreamError(`media request failed: ${err.message}`, err);
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      current = new URL(res.headers.get("location"), current);
      continue;
    }
    if (!res.ok) throw upstreamError(`media upstream responded with HTTP ${res.status}`);
    return res;
  }
  throw upstreamError("too many redirects");
}

async function readLimited(res, maxBytes) {
  if (Number(res.headers.get("content-length")) > maxBytes) throw upstreamError("media too large");
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.length;
    if (size > maxBytes) throw upstreamError("media too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

const imagesInFlight = new Map();

// Resolve an image key to a cached file: { file, contentType }. Downloads it on first use.
async function getImage(key) {
  const url = decodeImageKey(key);
  const name = crypto.createHash("sha256").update(url.href).digest("hex");
  const file = path.join(IMAGE_DIR, name);
  const metaFile = `${file}.json`;

  try {
    const { contentType } = JSON.parse(await fs.promises.readFile(metaFile, "utf8"));
    return { file, contentType };
  } catch {
    // Not cached yet.
  }
  if (imagesInFlight.has(name)) return imagesInFlight.get(name);

  const pending = (async () => {
    const res = await fetchAllowed(url);
    const contentType = res.headers.get("content-type") || "";
    // Raster images only: an SVG can carry script.
    if (!contentType.startsWith("image/") || contentType.includes("svg")) {
      throw upstreamError(`not a raster image (${contentType || "no type"})`);
    }
    const body = await readLimited(res, MAX_IMAGE_BYTES);

    // Write to temp files, then rename: a crash never leaves a half-written image cached.
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.promises.writeFile(tmp, body);
    await fs.promises.rename(tmp, file);
    await fs.promises.writeFile(`${metaFile}.tmp`, JSON.stringify({ contentType, source: url.href }));
    await fs.promises.rename(`${metaFile}.tmp`, metaFile);
    return { file, contentType };
  })().finally(() => imagesInFlight.delete(name));

  imagesInFlight.set(name, pending);
  return pending;
}

// Stream an allowlisted file (e.g. a .torrent) to the client as a download.
async function sendDownload(res, sourceUrl, { filename, contentType }) {
  const upstream = await fetchAllowed(sourceUrl);
  const safeName = filename.replace(/[^\w .()[\]-]+/g, "_");
  res.set({
    "Content-Type": contentType,
    "Content-Disposition": `attachment; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    "Cache-Control": "private, max-age=3600",
  });
  const length = upstream.headers.get("content-length");
  if (length) res.set("Content-Length", length);
  Readable.fromWeb(upstream.body)
    .on("error", () => res.destroy())
    .pipe(res);
}

// Delete cached images not refreshed in IMAGE_MAX_AGE_DAYS.
async function pruneImageCache() {
  const cutoff = Date.now() - IMAGE_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
  let removed = 0;
  for (const entry of await fs.promises.readdir(IMAGE_DIR)) {
    const full = path.join(IMAGE_DIR, entry);
    const stat = await fs.promises.stat(full).catch(() => null);
    if (stat && stat.mtimeMs < cutoff) {
      await fs.promises.rm(full, { force: true });
      removed++;
    }
  }
  return removed;
}

module.exports = { CACHE_DIR, allowHosts, imagePath, getImage, sendDownload, pruneImageCache };
