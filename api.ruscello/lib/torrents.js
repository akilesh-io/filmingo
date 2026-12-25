// Streams the video inside a torrent over HTTP, while it downloads.
//
// One WebTorrent client for the process. A torrent is added on first play, its largest
// video file is served with Range support (so players can seek; seeking prioritizes the
// pieces needed), and it is removed, along with its downloaded data, after IDLE_MS
// without a request. At most MAX_ACTIVE torrents run at once (the least recently used
// one is dropped). Downloads go to CACHE_DIR/torrents.
//
// Subtitle files shipped in the torrent (.srt/.vtt, e.g. YTS's Subs/ folder) are listed by
// `subtitles()` and served as WebVTT by `serveSubtitle()`, without ad cues (lib/subtitles.js);
// only the one asked for downloads.
const path = require("node:path");
const fs = require("node:fs");
const { CACHE_DIR } = require("./media");
const { toVtt } = require("./subtitles");

// What a video file is, read from its first few megabytes: container, codec, picture size,
// bit depth and HDR format. The player uses it to label the stream (e.g. "4K · HDR10") and to
// say when HDR will show as SDR on the device.
//
// Two sources, because files don't always declare their colour in the container:
// 1. The container's own description: Matroska's video track (CodecID, PixelWidth/Height,
//    Colour) or MP4's sample entry (hvc1/avc1/dvh1…, colr, mdcv, dvcC).
// 2. The first frames' HEVC messages: mastering-display SEI (HDR10), HDR10+ SEI, the
//    alternative-transfer SEI set to HLG, and Dolby Vision RPU units. Found by their byte
//    signatures, so a file whose container is silent is still recognised.
//
// Result: { container, codec, width, height, bitDepth, hdr } with null for anything unknown.
// `hdr` is "Dolby Vision", "HDR10+", "HDR10", "HLG" or null (SDR or not found).
const TRANSFER_PQ = 16;
const TRANSFER_HLG = 18;

// Byte signatures of HEVC NAL units in the stream (2-byte NAL header, then the SEI payload
// type and size).
const SIGNATURES = {
  // Prefix SEI (type 39 -> 0x4E 0x01), payload 137 mastering display colour volume (24 bytes).
  masteringDisplay: Buffer.from([0x4e, 0x01, 0x89, 0x18]),
  // Prefix SEI, payload 4 user_data_registered: ITU-T T.35 USA (0xB5), Samsung (0x003C),
  // application "HDR10+" (0x0001).
  hdr10Plus: Buffer.from([0xb5, 0x00, 0x3c, 0x00, 0x01]),
  // Prefix SEI, payload 147 alternative transfer characteristics = 18 (HLG).
  hlg: Buffer.from([0x4e, 0x01, 0x93, 0x01, TRANSFER_HLG]),
  // NAL type 62 (0x7C 0x01): Dolby Vision RPU.
  dolbyVisionRpu: Buffer.from([0x7c, 0x01, 0x19]),
};

const MKV_CODECS = { "V_MPEGH/ISO/HEVC": "hevc", "V_MPEG4/ISO/AVC": "h264", V_AV1: "av1", V_VP9: "vp9", V_VP8: "vp8" };
const MP4_CODECS = { hvc1: "hevc", hev1: "hevc", dvh1: "hevc", dvhe: "hevc", avc1: "h264", avc3: "h264", av01: "av1", vp09: "vp9" };

// --- Matroska (EBML) -------------------------------------------------------------------------

// An EBML variable-length number at `pos`: { value, length }. Element ids keep their marker bit.
function readVint(buf, pos, keepMarker) {
  const first = buf[pos];
  let length = 1;
  while (length <= 8 && !(first & (0x80 >> (length - 1)))) length++;
  let value = keepMarker ? first : first & (0xff >> length);
  for (let i = 1; i < length; i++) value = value * 256 + buf[pos + i];
  return { value, length };
}

// The child elements in [start, end): [{ id, start, end }] (cut at the end of the buffer).
function ebmlChildren(buf, start, end) {
  const list = [];
  let pos = start;
  while (pos < end && pos < buf.length - 1) {
    const id = readVint(buf, pos, true);
    pos += id.length;
    const size = readVint(buf, pos, false);
    pos += size.length;
    const unknownSize = size.value === 2 ** (7 * size.length) - 1;
    const bodyEnd = unknownSize ? end : pos + size.value;
    list.push({ id: id.value, start: pos, end: Math.min(bodyEnd, buf.length) });
    if (unknownSize) break;
    pos = bodyEnd;
  }
  return list;
}

const child = (buf, parent, id) => ebmlChildren(buf, parent.start, parent.end).find((c) => c.id === id);
const uint = (buf, el) => (el ? buf.subarray(el.start, el.end).reduce((n, b) => n * 256 + b, 0) : null);

function readMatroska(buf) {
  const info = {};
  const segment = ebmlChildren(buf, 0, buf.length).find((c) => c.id === 0x18538067);
  const tracks = segment && child(buf, segment, 0x1654ae6b);
  if (!tracks) return info;
  for (const entry of ebmlChildren(buf, tracks.start, tracks.end).filter((c) => c.id === 0xae)) {
    const video = child(buf, entry, 0xe0);
    if (!video) continue;
    const codecId = child(buf, entry, 0x86);
    info.codec = codecId ? (MKV_CODECS[buf.subarray(codecId.start, codecId.end).toString("latin1")] ?? null) : null;
    info.width = uint(buf, child(buf, video, 0xb0));
    info.height = uint(buf, child(buf, video, 0xba));
    const colour = child(buf, video, 0x55b0);
    if (colour) {
      info.transfer = uint(buf, child(buf, colour, 0x55ba));
      info.bitDepth = uint(buf, child(buf, colour, 0x55b2));
      info.hasMasteringMetadata = Boolean(child(buf, colour, 0x55d0));
    }
    // BlockAdditionMapping (0x41E4) carries Dolby Vision's configuration record.
    info.dolbyVision = ebmlChildren(buf, entry.start, entry.end).some((c) => c.id === 0x41e4);
    const codecPrivate = child(buf, entry, 0x63a2);
    if (info.codec === "hevc" && codecPrivate) info.bitDepth ??= hevcConfigBitDepth(buf.subarray(codecPrivate.start, codecPrivate.end));
    break;
  }
  return info;
}

// --- MP4 (ISO BMFF) --------------------------------------------------------------------------

function mp4Boxes(buf, start, end) {
  const list = [];
  let pos = start;
  while (pos + 8 <= end) {
    let size = buf.readUInt32BE(pos);
    const type = buf.toString("latin1", pos + 4, pos + 8);
    let header = 8;
    if (size === 1 && pos + 16 <= end) {
      size = Number(buf.readBigUInt64BE(pos + 8));
      header = 16;
    } else if (size === 0) {
      size = end - pos;
    }
    if (size < header) break;
    list.push({ type, start: pos + header, end: Math.min(pos + size, buf.length) });
    pos += size;
  }
  return list;
}

// The boxes at the end of a path (e.g. moov > trak > … > stsd), every match at each level.
function mp4Find(buf, boxes, path) {
  const matches = boxes.filter((b) => b.type === path[0]);
  if (path.length === 1) return matches;
  return matches.flatMap((b) => mp4Find(buf, mp4Boxes(buf, b.start, b.end), path.slice(1)));
}

function readMp4(buf) {
  const info = {};
  const top = mp4Boxes(buf, 0, buf.length);
  for (const stsd of mp4Find(buf, top, ["moov", "trak", "mdia", "minf", "stbl", "stsd"])) {
    // stsd: version/flags (4) and entry count (4), then sample entries.
    const entry = mp4Boxes(buf, stsd.start + 8, stsd.end)[0];
    if (!entry || !MP4_CODECS[entry.type]) continue;
    info.codec = MP4_CODECS[entry.type];
    // Visual sample entry: 6 reserved + 2 index + 16 predefined, then width and height.
    info.width = buf.readUInt16BE(entry.start + 24);
    info.height = buf.readUInt16BE(entry.start + 26);
    // Its child boxes start after the 78-byte visual sample entry header.
    const children = mp4Boxes(buf, entry.start + 78, entry.end);
    const colr = children.find((b) => b.type === "colr");
    if (colr && buf.toString("latin1", colr.start, colr.start + 4) === "nclx") info.transfer = buf.readUInt16BE(colr.start + 6);
    info.hasMasteringMetadata = children.some((b) => b.type === "mdcv");
    info.dolbyVision = ["dvh1", "dvhe"].includes(entry.type) || children.some((b) => b.type === "dvcC" || b.type === "dvvC");
    const hvcC = children.find((b) => b.type === "hvcC");
    if (hvcC) info.bitDepth = hevcConfigBitDepth(buf.subarray(hvcC.start, hvcC.end));
    break;
  }
  return info;
}

// HEVCDecoderConfigurationRecord: byte 17 holds bitDepthLumaMinus8 (low 3 bits).
function hevcConfigBitDepth(record) {
  return record.length > 17 ? (record[17] & 0x07) + 8 : null;
}

// --- Both ------------------------------------------------------------------------------------

function containerOf(buf) {
  if (buf.length >= 4 && buf.readUInt32BE(0) === 0x1a45dfa3) {
    // The EBML header's DocType says which: "matroska" or "webm".
    return buf.subarray(0, 64).includes("webm") ? "webm" : "mkv";
  }
  if (buf.length >= 8 && buf.toString("latin1", 4, 8) === "ftyp") return "mp4";
  return null;
}

function hdrFormat(described, buf) {
  if (described.dolbyVision || buf.includes(SIGNATURES.dolbyVisionRpu)) return "Dolby Vision";
  if (buf.includes(SIGNATURES.hdr10Plus)) return "HDR10+";
  if (described.transfer === TRANSFER_HLG || buf.includes(SIGNATURES.hlg)) return "HLG";
  if (described.transfer === TRANSFER_PQ || described.hasMasteringMetadata || buf.includes(SIGNATURES.masteringDisplay)) return "HDR10";
  return null;
}

function readMediaInfo(buf) {
  const container = containerOf(buf);
  let described = {};
  try {
    if (container === "mkv" || container === "webm") described = readMatroska(buf);
    else if (container === "mp4") described = readMp4(buf);
  } catch {
    // A truncated or unusual header: fall back to the frame signatures alone.
  }
  return {
    container,
    codec: described.codec ?? null,
    width: described.width ?? null,
    height: described.height ?? null,
    bitDepth: described.bitDepth ?? null,
    hdr: hdrFormat(described, buf),
  };
}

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

async function serveSubtitle(res, { infoHash, magnet, index }) {
  const { entry } = await open(infoHash, magnet);
  const file = subtitleFiles(entry.torrent)[index];
  if (!file) throw notFound("Subtitle not found");
  entry.lastUsed = Date.now();
  const bytes = Buffer.from(await file.arrayBuffer());
  res.set({ "Content-Type": "text/vtt; charset=utf-8", "Cache-Control": "public, max-age=86400" }).send(toVtt(bytes));
}

// What the video is (container, codec, size, bit depth, HDR format; readMediaInfo, above),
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
  return readBytes(file, 0, Math.min(file.length, MEDIA_INFO_BYTES) - 1);
}

async function readBytes(file, start, end) {
  const chunks = [];
  for await (const chunk of file.createReadStream({ start, end })) chunks.push(chunk);
  return Buffer.concat(chunks);
}

// The video file's name and size, and a way to read part of it (downloading that part
// first, ahead of the rest). Online subtitle search matches subtitles to the file with these.
async function videoFileOf(infoHash, magnet) {
  const { entry, file } = await open(infoHash, magnet);
  entry.lastUsed = Date.now();
  return {
    name: path.basename(file.name),
    size: file.length,
    read: (start, end) => readBytes(file, start, end),
  };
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

module.exports = { serve, status, subtitles, serveSubtitle, mediaInfo, videoFileOf, close };
