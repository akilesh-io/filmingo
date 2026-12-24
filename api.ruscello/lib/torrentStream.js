// Streams the video inside a torrent over HTTP, while it downloads.
//
// One WebTorrent client for the process. A torrent is added on first play, its largest
// video file is served with Range support (so players can seek; seeking prioritizes the
// pieces needed), and it is removed, along with its downloaded data, after IDLE_MS
// without a request. At most MAX_ACTIVE torrents run at once (the least recently used
// one is dropped). Downloads go to CACHE_DIR/torrents.
//
// Subtitle files shipped in the torrent (.srt/.vtt, e.g. YTS's Subs/ folder) are listed by
// `subtitles()` and served as WebVTT by `serveSubtitle()`, without ad cues (lib/subtitleAds.js);
// only the one asked for downloads.
const path = require("node:path");
const fs = require("node:fs");
const { CACHE_DIR } = require("./media");
const { removeSubtitleAds } = require("./subtitleAds");
const { readMediaInfo } = require("./mediaInfo");

const DOWNLOAD_DIR = path.join(CACHE_DIR, "torrents");
const METADATA_TIMEOUT_MS = 60_000;
const IDLE_MS = 10 * 60 * 1000;
const MAX_ACTIVE = 3;
const VIDEO_TYPES = { ".mp4": "video/mp4", ".m4v": "video/mp4", ".webm": "video/webm", ".mkv": "video/x-matroska" };
const SUBTITLE_TYPES = new Set([".srt", ".vtt"]);
const MAX_SUBTITLE_BYTES = 5 * 1024 * 1024;
// After a seek, fetch this much ahead of the read position first.
const CRITICAL_BYTES = 24 * 1024 * 1024;
// How much of the video's start mediaInfo() reads: the container header and first frames.
const MEDIA_INFO_BYTES = 4 * 1024 * 1024;
const MEDIA_INFO_CACHE_SIZE = 200;

const notFound = (message) => Object.assign(new Error(message), { status: 404 });
const timedOut = (message) => Object.assign(new Error(message), { status: 504 });

let clientPromise = null;
// infoHash -> { torrent (null until added), ready: Promise<file>, file, lastUsed, streams }
const active = new Map();

// webtorrent is ESM with top-level await, so it can't be require()d: load it on first use.
function client() {
  clientPromise ??= import("webtorrent").then(({ default: WebTorrent }) => {
    fs.rmSync(DOWNLOAD_DIR, { recursive: true, force: true }); // leftovers from a previous run
    fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });
    // No uTP: with utp-native built, webtorrent dials every IPv4 peer over uTP only, and on
    // this network those connections all close before the handshake (no peer ever connects).
    // Over TCP the same peers answer within seconds.
    const c = new WebTorrent({ utp: false });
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
  // Still being added: addTorrent() destroys it once it's there.
  entry.torrent?.destroy({ destroyStore: true });
}

function evictIfFull() {
  while (active.size >= MAX_ACTIVE) {
    const [oldest] = [...active.entries()].sort(([, a], [, b]) => a.lastUsed - b.lastUsed)[0];
    console.log(`[torrent] too many active torrents, dropping ${oldest}`);
    remove(oldest);
  }
}

// The torrent's video file, adding the torrent if needed. Resolves once metadata is in.
// The entry is registered before anything is awaited, so requests arriving together (the
// player asks for the stream, its status and its subtitles at once) share one torrent.
async function open(infoHash, magnet) {
  infoHash = infoHash.toLowerCase();
  let entry = active.get(infoHash);
  if (!entry) {
    evictIfFull();
    const created = { torrent: null, ready: null, file: null, lastUsed: Date.now(), streams: 0 };
    created.ready = addTorrent(infoHash, magnet, created);
    entry = created;
    active.set(infoHash, entry);
    created.ready.then((file) => (created.file = file), () => remove(infoHash));
  }
  entry.lastUsed = Date.now();
  return { entry, file: await entry.ready };
}

async function addTorrent(infoHash, magnet, entry) {
  const c = await client();
  const torrent = c.add(magnet, { path: DOWNLOAD_DIR, destroyStoreOnDestroy: true });
  entry.torrent = torrent;
  // Dropped while the client was loading (evicted or idle): don't keep it.
  if (active.get(infoHash) !== entry) {
    torrent.destroy({ destroyStore: true });
    throw notFound("The torrent was closed");
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(timedOut("No peers sent the torrent's metadata in time")), METADATA_TIMEOUT_MS);
    torrent.once("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    torrent.once("metadata", () => {
      clearTimeout(timer);
      const file = videoFile(torrent);
      if (!file) return reject(notFound("The torrent has no playable video file"));
      // Fetch only the video, not samples or extras (a subtitle downloads when asked for).
      for (const f of torrent.files) if (f !== file) f.deselect();
      resolve(file);
    });
  });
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

  // Seeking: ask the swarm for the pieces right after the new position before anything else.
  const pieceLength = entry.torrent.pieceLength;
  const first = Math.floor((file.offset + start) / pieceLength);
  const last = Math.floor((file.offset + Math.min(end, start + CRITICAL_BYTES)) / pieceLength);
  entry.torrent.critical(first, last);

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

// --- Subtitles shipped in the torrent ---------------------------------------------------

const subtitleFiles = (torrent) =>
  torrent.files.filter((f) => SUBTITLE_TYPES.has(path.extname(f.name).toLowerCase()) && f.length <= MAX_SUBTITLE_BYTES);

// "Subs/English [SDH].eng.srt" -> { label: "English [SDH]", language: "eng" };
// "Movie.2026.720p.WEBRip.x264.srt" (next to the video) -> { label: "Subtitles", language: null }.
function describeSubtitle(file, video) {
  const base = path.basename(file.name, path.extname(file.name));
  const videoBase = path.basename(video.name, path.extname(video.name));
  if (base === videoBase) return { label: "Subtitles", language: null };
  const m = /^(.*?)[._ ]([a-z]{2,3})$/i.exec(base);
  if (m && m[1].trim()) return { label: m[1].trim(), language: m[2].toLowerCase() };
  return { label: base, language: null };
}

// The torrent's subtitle files: [{ index, label, language }], sorted by label.
async function subtitles(infoHash, magnet) {
  const { entry, file } = await open(infoHash, magnet);
  return subtitleFiles(entry.torrent)
    .map((f, index) => ({ index, ...describeSubtitle(f, file) }))
    .sort((a, b) => (a.language === null) - (b.language === null) || a.label.localeCompare(b.label));
}

// SRT (or VTT) bytes -> WebVTT text. Decodes UTF-8, falling back to Windows-1252.
function toVtt(bytes) {
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder("windows-1252").decode(bytes);
  }
  text = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (!text.startsWith("WEBVTT")) {
    // SRT timestamps use a comma before the milliseconds.
    text = "WEBVTT\n\n" + text.replace(/(\d{1,2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2");
  }
  return removeSubtitleAds(text);
}

async function serveSubtitle(res, { infoHash, magnet, index }) {
  const { entry } = await open(infoHash, magnet);
  const file = subtitleFiles(entry.torrent)[index];
  if (!file) throw notFound("Subtitle not found");
  entry.lastUsed = Date.now();
  const bytes = Buffer.from(await file.arrayBuffer());
  res.set({ "Content-Type": "text/vtt; charset=utf-8", "Cache-Control": "public, max-age=86400" }).send(toVtt(bytes));
}

// What the video is (container, codec, size, bit depth, HDR format; see lib/mediaInfo.js),
// from its first MEDIA_INFO_BYTES. Remembered per torrent, also after the torrent is removed.
const mediaInfoCache = new Map(); // infoHash -> Promise<info>

function mediaInfo(infoHash, magnet) {
  infoHash = infoHash.toLowerCase();
  if (!mediaInfoCache.has(infoHash)) {
    const pending = readVideoStart(infoHash, magnet).then(readMediaInfo);
    pending.catch(() => mediaInfoCache.delete(infoHash)); // try again next time
    mediaInfoCache.set(infoHash, pending);
    if (mediaInfoCache.size > MEDIA_INFO_CACHE_SIZE) mediaInfoCache.delete(mediaInfoCache.keys().next().value);
  }
  return mediaInfoCache.get(infoHash);
}

async function readVideoStart(infoHash, magnet) {
  const { entry, file } = await open(infoHash, magnet);
  entry.lastUsed = Date.now();
  const end = Math.min(file.length, MEDIA_INFO_BYTES) - 1;
  const chunks = [];
  for await (const chunk of file.createReadStream({ start: 0, end })) chunks.push(chunk);
  return Buffer.concat(chunks);
}

// Progress for the player's buffering screen. null if the torrent isn't active.
function status(infoHash) {
  const entry = active.get(infoHash.toLowerCase());
  if (!entry) return null;
  const { torrent, file } = entry;
  return {
    ready: Boolean(file),
    peers: torrent?.numPeers ?? 0,
    downloadSpeed: Math.round(torrent?.downloadSpeed ?? 0),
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

module.exports = { serve, status, subtitles, serveSubtitle, mediaInfo, close };
