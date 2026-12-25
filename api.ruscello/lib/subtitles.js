// Subtitles: turning SRT/VTT files into clean WebVTT (used for torrents' own subtitle files
// too), and the online search below.
//
// Online subtitle search for the player, the way VLC and MX Player do it: OpenSubtitles.org,
// searched by the movie's IMDb id and by the video file's OpenSubtitles hash. A subtitle found
// by hash was made for this exact file, so it is in sync: those come first, then the ones
// whose release name matches the video's (YTS, 1080p, BluRay…), then the most downloaded.
//
// Subtitle files are fetched through the API (the app never calls OpenSubtitles itself),
// turned into WebVTT without ad cues, and kept on disk in CACHE_DIR/subtitles.
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const config = require("../config").subtitles.openSubtitles;
const { cachedJson, upstreamError } = require("./cachedJson");
const { CACHE_DIR } = require("./media");
const { logUpstream } = require("./requestLog");

// --- Subtitle files -> clean WebVTT ---------------------------------------------------------

// Subtitle file bytes (SRT or WebVTT) -> WebVTT text (toVtt), without ad cues (removeSubtitleAds, below).

// UTF-8 when the bytes are valid UTF-8 (other encodings almost never are). Otherwise
// `encoding`, the character set the source names (OpenSubtitles does, e.g. "CP1251", but
// it is a guess and is sometimes wrong), and Windows-1252 when it names none.
function decode(bytes, encoding) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // Not UTF-8.
  }
  try {
    return new TextDecoder(encoding || "windows-1252").decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes); // a name TextDecoder doesn't know
  }
}

function toVtt(bytes, encoding) {
  let text = decode(bytes, encoding);
  text = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (!text.startsWith("WEBVTT")) {
    // SRT timestamps use a comma before the milliseconds.
    text = "WEBVTT\n\n" + text.replace(/(\d{1,2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2");
  }
  return removeSubtitleAds(text);
}

// Removes advertising cues from subtitles before the API serves them. Release groups and
// subtitle sites put their own lines into the files, such as "Downloaded from YTS.BZ" or
// "Advertise your product or brand here", usually in the first and last seconds.
//
// A cue is dropped when one of its lines matches an ad phrase, or when every line is just a
// web address. Ordinary dialogue is kept, even when it mentions a website.
const AD_PHRASES = [
  /downloaded from/i,
  /\byify\b/i,
  /\byts\.\w+/i,
  /advertise your (product|brand)/i,
  /opensubtitles/i,
  /\bosdb\.\w+/i,
  /watch online movies/i,
  /\bsubscene\b/i,
  /\baddic7ed\b/i,
  /\bpodnapisi\b/i,
  /become (a )?vip member/i,
  /support us and become/i,
  /\b(subtitles?|subs|captions?) (by|from|ripped by|synced by|downloaded from|provided by)\b/i,
  /\b(re)?sync(ed|hronized)?( and corrected)? by\b/i,
  /\bripped by\b/i,
];

const WEB_ADDRESS = /^(https?:\/\/)?(www\.)?[\w-]+(\.[\w-]+)*\.[a-z]{2,6}(\/\S*)?$/i;

function isAdLine(line) {
  return AD_PHRASES.some((phrase) => phrase.test(line));
}

function isAdCue(textLines) {
  const lines = textLines.map((line) => line.replace(/<[^>]+>/g, "").trim()).filter(Boolean);
  if (lines.length === 0) return false;
  if (lines.some(isAdLine)) return true;
  return lines.every((line) => WEB_ADDRESS.test(line));
}

// Takes WebVTT text, returns it without the ad cues. Blocks without a timing line (the
// header, NOTE and STYLE blocks) are kept as they are.
function removeSubtitleAds(vtt) {
  const blocks = vtt.split(/\n{2,}/);
  const kept = blocks.filter((block) => {
    const lines = block.split("\n");
    const timingIndex = lines.findIndex((line) => line.includes("-->"));
    if (timingIndex === -1) return true;
    return !isAdCue(lines.slice(timingIndex + 1));
  });
  return kept.join("\n\n");
}

// --- Online search (OpenSubtitles) ------------------------------------------------------------

const SUBTITLE_DIR = path.join(CACHE_DIR, "subtitles");
const SEARCH_TTL_MS = 24 * 60 * 60 * 1000;
const DOWNLOAD_TIMEOUT_MS = 15_000;
const MAX_SUBTITLE_BYTES = 5 * 1024 * 1024;
const MAX_RESULTS = 50;
// The hash needs the video's last 64 KB, which may not be downloaded yet. Searching waits
// this long for it, then goes on without it.
const HASH_WAIT_MS = 5_000;
const HASH_CHUNK_BYTES = 64 * 1024;
// The formats the player can read.
const SUPPORTED_FORMATS = new Set(["srt", "vtt"]);
// Words in release names that tell versions of a movie apart.
const RELEASE_TAGS = new Set([
  "2160p", "1080p", "720p", "480p",
  "bluray", "brrip", "bdrip", "webrip", "web", "hdrip", "dvdrip", "hdtv",
  "yts", "yify", "x264", "x265", "hevc",
]);

const notFound = (message) => Object.assign(new Error(message), { status: 404 });
const badRequest = (message) => Object.assign(new Error(message), { status: 400 });

// --- The video's OpenSubtitles hash ------------------------------------------------------

// The file size plus every 8-byte little-endian number in its first and last 64 KB, kept to
// 64 bits, as 16 hex digits (https://trac.opensubtitles.org/projects/opensubtitles/wiki/HashSourceCodes).
function openSubtitlesHash(size, head, tail) {
  let hash = BigInt(size);
  for (const bytes of [head, tail]) {
    for (let i = 0; i + 8 <= bytes.length; i += 8) hash += bytes.readBigUInt64LE(i);
  }
  return BigInt.asUintN(64, hash).toString(16).padStart(16, "0");
}

const hashes = new Map(); // "<name>:<size>" -> Promise<hash | null>

function videoHash(video) {
  const key = `${video.name}:${video.size}`;
  if (!hashes.has(key)) {
    const pending = (async () => {
      const head = await video.read(0, Math.min(HASH_CHUNK_BYTES, video.size) - 1);
      const tail = await video.read(Math.max(0, video.size - HASH_CHUNK_BYTES), video.size - 1);
      return openSubtitlesHash(video.size, head, tail);
    })();
    pending.catch(() => hashes.delete(key)); // try again next time
    hashes.set(key, pending);
  }
  return hashes.get(key);
}

function waitForHash(video) {
  const tooSlow = new Promise((resolve) => setTimeout(() => resolve(null), HASH_WAIT_MS).unref());
  return Promise.race([videoHash(video).catch(() => null), tooSlow]);
}

// --- Searching ---------------------------------------------------------------------------

// OpenSubtitles' REST search takes its filters as path segments, in alphabetical order.
function searchOpenSubtitles(filters) {
  const segments = Object.entries(filters)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, value]) => `${name}-${encodeURIComponent(value)}`);
  const searchPath = `/search/${segments.join("/")}`;
  const validate = (json) => {
    if (!Array.isArray(json)) throw upstreamError("unexpected subtitle search answer");
    return json;
  };
  return cachedJson(`opensubtitles:${searchPath}`, config.apiUrl + searchPath, SEARCH_TTL_MS, validate, {
    "User-Agent": config.userAgent,
  });
}

function releaseTags(name) {
  const words = (name || "").toLowerCase().split(/[\s._()[\]-]+/);
  return new Set(words.filter((word) => RELEASE_TAGS.has(word)));
}

// How many release tags a subtitle shares with the video.
function releaseScore(subtitle, videoTags) {
  const tags = releaseTags(`${subtitle.MovieReleaseName} ${subtitle.SubFileName}`);
  return [...tags].filter((tag) => videoTags.has(tag)).length;
}

// The address the app loads a subtitle from. The download link carries a token, so the key
// holds the link itself (checked against config's downloadHost when it is used).
function subtitlePath(subtitle) {
  const source = { id: subtitle.IDSubtitleFile, url: subtitle.SubDownloadLink, encoding: subtitle.SubEncoding || null };
  const key = Buffer.from(JSON.stringify(source)).toString("base64url");
  return `/api/v1/subtitles/online/${key}.vtt`;
}

function describe(subtitle, matchesVideo) {
  return {
    id: subtitle.IDSubtitleFile,
    label: subtitle.MovieReleaseName?.trim() || subtitle.SubFileName,
    fileName: subtitle.SubFileName,
    language: subtitle.SubLanguageID,
    languageName: subtitle.LanguageName,
    downloads: Number(subtitle.SubDownloadsCnt) || 0,
    hearingImpaired: subtitle.SubHearingImpaired === "1",
    matchesVideo,
    file: subtitlePath(subtitle),
  };
}

/**
 * Subtitles for a movie, best first.
 * @param {object} movie     movie details: imdbId, title
 * @param {string} language  ISO 639-2 code, as OpenSubtitles uses ("eng", "tam", "pob"…)
 * @param {object} [video]   the video being played: { name, size, read(start, end) }
 */
async function searchSubtitles(movie, language, video) {
  if (!/^[a-z]{3}$/.test(language)) throw badRequest("language must be a three-letter code, like eng");
  const imdbNumber = movie.imdbId?.replace(/^tt/, "");
  const byMovie = imdbNumber
    ? searchOpenSubtitles({ imdbid: imdbNumber, sublanguageid: language })
    : searchOpenSubtitles({ query: movie.title.toLowerCase(), sublanguageid: language });

  const hash = video ? await waitForHash(video) : null;
  const byFile = hash
    ? searchOpenSubtitles({ moviebytesize: video.size, moviehash: hash, sublanguageid: language }).catch(() => [])
    : [];

  const [movieResults, fileResults] = await Promise.all([byMovie, byFile]);
  const matchedIds = new Set(fileResults.map((s) => s.IDSubtitleFile));
  const videoTags = releaseTags(video?.name);

  const seen = new Set();
  const candidates = [];
  for (const subtitle of [...fileResults, ...movieResults]) {
    if (seen.has(subtitle.IDSubtitleFile)) continue;
    seen.add(subtitle.IDSubtitleFile);
    if (!SUPPORTED_FORMATS.has(subtitle.SubFormat)) continue;
    if (Number(subtitle.SubSumCD) > 1) continue; // split in parts, for movies on two CDs
    candidates.push({
      subtitle,
      matchesVideo: matchedIds.has(subtitle.IDSubtitleFile),
      score: releaseScore(subtitle, videoTags),
      downloads: Number(subtitle.SubDownloadsCnt) || 0,
    });
  }
  candidates.sort((a, b) => b.matchesVideo - a.matchesVideo || b.score - a.score || b.downloads - a.downloads);
  return candidates.slice(0, MAX_RESULTS).map((c) => describe(c.subtitle, c.matchesVideo));
}

// --- Downloading ---------------------------------------------------------------------------

function readSubtitleKey(key) {
  let source;
  try {
    source = JSON.parse(Buffer.from(key, "base64url").toString("utf8"));
  } catch {
    throw notFound("Subtitle not found");
  }
  let url;
  try {
    url = new URL(source.url);
  } catch {
    throw notFound("Subtitle not found");
  }
  const allowed = url.protocol === "https:" && url.hostname === config.downloadHost;
  if (!allowed || !/^\d{1,12}$/.test(String(source.id))) throw notFound("Subtitle not found");
  return { id: String(source.id), url, encoding: source.encoding };
}

async function downloadSubtitle({ url, encoding }) {
  const started = performance.now();
  let res;
  try {
    res = await fetch(url, {
      headers: { "User-Agent": config.userAgent },
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    });
  } catch (err) {
    logUpstream("GET", url.href, `failed: ${err.cause?.code || err.message}`, performance.now() - started);
    throw upstreamError(`subtitle download failed: ${err.cause?.code || err.message}`, err);
  }
  logUpstream("GET", url.href, `${res.status} ${res.statusText}`, performance.now() - started);
  if (!res.ok) throw upstreamError(`subtitle download answered HTTP ${res.status}`);

  const packed = Buffer.from(await res.arrayBuffer());
  if (packed.length > MAX_SUBTITLE_BYTES) throw upstreamError("subtitle file too large");
  let bytes;
  try {
    bytes = zlib.gunzipSync(packed, { maxOutputLength: MAX_SUBTITLE_BYTES });
  } catch {
    throw upstreamError("subtitle file couldn't be unpacked");
  }
  return toVtt(bytes, encoding);
}

// The subtitle as WebVTT, from the disk cache or downloaded once.
async function onlineSubtitle(key) {
  const source = readSubtitleKey(key);
  const file = path.join(SUBTITLE_DIR, `${source.id}.vtt`);
  try {
    return await fs.promises.readFile(file, "utf8");
  } catch {
    // Not downloaded yet.
  }
  const vtt = await downloadSubtitle(source);
  await fs.promises.mkdir(SUBTITLE_DIR, { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.promises.writeFile(tmp, vtt);
  await fs.promises.rename(tmp, file);
  return vtt;
}

module.exports = { searchSubtitles, onlineSubtitle, openSubtitlesHash, toVtt };
