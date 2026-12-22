// Streams the video inside a torrent over HTTP, while it downloads.
//
// One WebTorrent client for the process. A torrent is added on first play, its largest
// video file is served with Range support (so players can seek; seeking prioritizes the
// pieces needed), and it is removed, along with its downloaded data, after IDLE_MS
// without a request. At most MAX_ACTIVE torrents run at once (the least recently used
// one is dropped). Downloads go to CACHE_DIR/torrents.
const path = require("node:path");
const fs = require("node:fs");
const { CACHE_DIR } = require("./media");

const DOWNLOAD_DIR = path.join(CACHE_DIR, "torrents");
const METADATA_TIMEOUT_MS = 60_000;
const IDLE_MS = 10 * 60 * 1000;
const MAX_ACTIVE = 3;
const VIDEO_TYPES = { ".mp4": "video/mp4", ".m4v": "video/mp4", ".webm": "video/webm", ".mkv": "video/x-matroska" };

const notFound = (message) => Object.assign(new Error(message), { status: 404 });
const timedOut = (message) => Object.assign(new Error(message), { status: 504 });

let clientPromise = null;
// infoHash -> { torrent, ready: Promise<file>, lastUsed, streams }
const active = new Map();

// webtorrent is ESM with top-level await, so it can't be require()d: load it on first use.
function client() {
  clientPromise ??= import("webtorrent").then(({ default: WebTorrent }) => {
    fs.rmSync(DOWNLOAD_DIR, { recursive: true, force: true }); // leftovers from a previous run
    fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });
    const c = new WebTorrent();
    c.on("error", (err) => console.error(`[torrent] client error: ${err.message}`));
    return c;
  });
  return clientPromise;
}

const videoFile = (torrent) =>
  torrent.files
    .filter((f) => VIDEO_TYPES[path.extname(f.name).toLowerCase()])
    .sort((a, b) => b.length - a.length)[0];

function remove(infoHash) {
  const entry = active.get(infoHash);
  if (!entry) return;
  active.delete(infoHash);
  entry.torrent.destroy({ destroyStore: true });
}

function evictIfFull() {
  while (active.size >= MAX_ACTIVE) {
    const [oldest] = [...active.entries()].sort(([, a], [, b]) => a.lastUsed - b.lastUsed)[0];
    console.log(`[torrent] too many active torrents, dropping ${oldest}`);
    remove(oldest);
  }
}

// The torrent's video file, adding the torrent if needed. Resolves once metadata is in.
async function open(infoHash, magnet) {
  infoHash = infoHash.toLowerCase();
  let entry = active.get(infoHash);
  if (!entry) {
    evictIfFull();
    const c = await client();
    const torrent = c.add(magnet, { path: DOWNLOAD_DIR, destroyStoreOnDestroy: true });
    const ready = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(timedOut("No peers sent the torrent's metadata in time")), METADATA_TIMEOUT_MS);
      torrent.once("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });
      torrent.once("metadata", () => {
        clearTimeout(timer);
        const file = videoFile(torrent);
        if (!file) return reject(notFound("The torrent has no playable video file"));
        // Fetch only the video, not samples or extras.
        for (const f of torrent.files) if (f !== file) f.deselect();
        resolve(file);
      });
    });
    const created = { torrent, ready, file: null, lastUsed: Date.now(), streams: 0 };
    entry = created;
    active.set(infoHash, entry);
    ready.then((file) => (created.file = file), () => remove(infoHash));
  }
  entry.lastUsed = Date.now();
  return { entry, file: await entry.ready };
}

// Serve the video with HTTP Range support.
async function serve(req, res, { infoHash, magnet }) {
  const { entry, file } = await open(infoHash, magnet);
  const size = file.length;
  const type = VIDEO_TYPES[path.extname(file.name).toLowerCase()];
  res.set({ "Accept-Ranges": "bytes", "Content-Type": type, "Cache-Control": "no-store" });

  let start = 0;
  let end = size - 1;
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
  if (range && (range[1] || range[2])) {
    if (range[1]) {
      start = Number(range[1]);
      if (range[2]) end = Math.min(Number(range[2]), size - 1);
    } else {
      start = Math.max(0, size - Number(range[2])); // suffix range: the last N bytes
    }
    if (start > end || start >= size) {
      res.status(416).set("Content-Range", `bytes */${size}`).end();
      return;
    }
    res.status(206).set("Content-Range", `bytes ${start}-${end}/${size}`);
  }
  res.set("Content-Length", String(end - start + 1));
  if (req.method === "HEAD") return res.end();

  const stream = file.createReadStream({ start, end });
  entry.streams++;
  const done = () => {
    entry.lastUsed = Date.now();
    entry.streams = Math.max(0, entry.streams - 1);
    stream.destroy();
  };
  res.once("close", done);
  stream.on("error", () => res.destroy());
  stream.pipe(res);
}

// Progress for the player's buffering screen. null if the torrent isn't active.
function status(infoHash) {
  const entry = active.get(infoHash.toLowerCase());
  if (!entry) return null;
  const { torrent, file } = entry;
  return {
    ready: Boolean(file),
    peers: torrent.numPeers,
    downloadSpeed: Math.round(torrent.downloadSpeed),
    downloaded: file ? file.downloaded : 0,
    size: file ? file.length : null,
  };
}

// Drop torrents nobody has streamed for IDLE_MS.
setInterval(() => {
  for (const [infoHash, entry] of active) {
    if (entry.streams === 0 && Date.now() - entry.lastUsed > IDLE_MS) {
      console.log(`[torrent] idle, removing ${infoHash}`);
      remove(infoHash);
    }
  }
}, 60_000).unref();

async function close() {
  if (!clientPromise) return;
  const c = await clientPromise;
  await new Promise((resolve) => c.destroy(resolve));
  fs.rmSync(DOWNLOAD_DIR, { recursive: true, force: true });
}

module.exports = { serve, status, close };
