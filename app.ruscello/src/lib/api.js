// Everything the app gets from the API (/api/v1): catalogue, personal data, subtitles.
// The app's content API (api.ruscello /api/v1). Every movie, image and file comes from
// there: the frontend never contacts a content provider itself.
//
// Each request's promise is kept for the session, so components can read it with React's
// `use()`, and navigating back to a page renders instantly from memory.
// URL of the api.ruscello server (Socket.IO and the movie API). Inlined at build time.
const API_URL = (import.meta.env.VITE_API_URL || "http://localhost:5000").replace(/\/+$/, "");
const BASE = `${API_URL}/api/v1`;
const cache = new Map();
const failed = new Set();

// A dropped connection or a server hiccup often passes, so a request is tried twice more
// (after 1 s, then 3 s) before it fails. A 4xx answer (not found, a bad filter) is final.
const RETRY_DELAYS_MS = [1000, 3000];

async function fetchWithRetry(url, options) {
  for (const delay of RETRY_DELAYS_MS) {
    try {
      const res = await fetch(url, options);
      if (res.status < 500 && res.status !== 429) return res;
    } catch {
      // The connection failed: try again.
    }
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
  return fetch(url, options).catch(() => {
    throw new Error("Can't reach the server");
  });
}

// The error for a failed answer: the API's message, and the HTTP status (`err.status`).
async function responseError(res, message = "Request failed") {
  const body = await res.json().catch(() => ({}));
  return Object.assign(new Error(body.error || `${message} (${res.status})`), { status: res.status });
}

function get(path) {
  if (!cache.has(path)) {
    const promise = fetchWithRetry(BASE + path).then(async (res) => {
      if (!res.ok) throw await responseError(res);
      return res.json();
    });
    // Keep failures until clearFailedRequests() (retrying). Dropping them at once
    // would loop: React re-renders after an error, which would start a new fetch each time.
    promise.catch(() => failed.add(path));
    cache.set(path, promise);
  }
  return cache.get(path);
}

// { hero: Movie | null, rows: [{ id, title }] }: the server decides what home shows.
// `source` ("torrent", "api") limits it to that kind of provider, without personal rows.
export const getHome = (source) => get(source ? `/home?source=${source}` : "/home");
// { id, title, items, page, hasMore }
export const getRow = (rowId, page = 1) => get(`/rows/${encodeURIComponent(rowId)}?page=${page}`);
// Filter values for advanced search, merged from every source:
// { genres[], qualities[], languages[], sorts[], minRating, year }
export const getSearchOptions = () => get("/search/options");
// Search every source. `filters`: { q, genre, quality, rating, year, language, sort } (empty
// values are left out). { items, total | null, page, hasMore }; total is null when unknown.
export function searchMovies(filters, page = 1) {
  const params = new URLSearchParams(Object.entries({ ...filters, page }).filter(([, v]) => v !== "" && v != null));
  params.sort();
  return get(`/search?${params}`);
}
export const getMovie = (id) => get(`/movies/${encodeURIComponent(id)}`);
// { items }
export const getSimilar = (id) => get(`/movies/${encodeURIComponent(id)}/similar`);
// A series' season: { season, episodes: [{ season, episode, title, summary, still,
// stillLarge, runtime, airDate, rating, streams }] } (aired episodes, in order).
export const getSeason = (id, season) => get(`/movies/${encodeURIComponent(id)}/seasons/${season}`);

// --- The viewer's own data (My list, progress). Changing it refreshes personal views. ----

// { inList, progress: { downloadId, position, duration } | null }
export const getMyState = (id) => get(`/me/movies/${encodeURIComponent(id)}`);

// Drop cached personal responses (home's rows, me.* rows, /me), so they're fetched again.
function invalidatePersonal() {
  for (const path of cache.keys()) {
    if (path.startsWith("/home") || path.startsWith("/rows/me.") || path.startsWith("/me/")) cache.delete(path);
  }
}

async function send(method, path, body) {
  const res = await fetchWithRetry(BASE + path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    keepalive: true, // progress is also saved while leaving the page
  });
  if (!res.ok) throw await responseError(res);
  invalidatePersonal();
  return res.json();
}

export const addToList = (id) => send("PUT", `/me/list/${encodeURIComponent(id)}`);
export const removeFromList = (id) => send("DELETE", `/me/list/${encodeURIComponent(id)}`);
// Seconds. Watched past 95% counts as finished (leaves "Continue watching").
// A series' progress also names the episode (`season`, `episode`).
export const saveProgress = (id, { position, duration, downloadId, season, episode }) =>
  send("PUT", `/me/progress/${encodeURIComponent(id)}`, { position, duration, downloadId, season, episode });

// Live torrent progress for the player's buffering screen (never cached).
export async function getStreamStatus(statusPath) {
  const res = await fetch(API_URL + statusPath, { cache: "no-store" });
  return res.ok ? res.json() : null;
}

// What a stream's video is: { container, codec, width, height, bitDepth, hdr }, with `hdr`
// "Dolby Vision" | "HDR10+" | "HDR10" | "HLG" | null. Read from the file once it downloads.
export async function getStreamInfo(infoPath) {
  const res = await fetchWithRetry(API_URL + infoPath);
  if (!res.ok) throw await responseError(res, "Couldn't read the video's format");
  return res.json();
}

// Subtitle files in a download's torrent: { items: [{ id, label, language, file }] }, and one
// file's WebVTT text. Plain fetches: the player loads them in effects, not with use().
export async function getSubtitles(subtitlesPath) {
  const res = await fetchWithRetry(API_URL + subtitlesPath);
  if (!res.ok) throw await responseError(res, "Couldn't list subtitles");
  return res.json();
}

// Subtitles found online (OpenSubtitles) for the video a download plays, best match first:
// [{ id, label, fileName, language, languageName, downloads, hearingImpaired, matchesVideo, file }].
// `language` is a three-letter code ("eng", "tam"…; see SUBTITLE_LANGUAGES).
export async function searchOnlineSubtitles(subtitlesPath, language) {
  const res = await fetchWithRetry(`${API_URL}${subtitlesPath}/search?language=${encodeURIComponent(language)}`);
  if (!res.ok) throw await responseError(res, "Couldn't search for subtitles");
  return (await res.json()).items;
}

export async function getSubtitleText(filePath) {
  const res = await fetchWithRetry(API_URL + filePath);
  if (!res.ok) throw await responseError(res, "Couldn't load the subtitles");
  return res.text();
}

// Forget failed requests, so the next render fetches them again.
export function clearFailedRequests() {
  for (const path of failed) cache.delete(path);
  failed.clear();
}

// Image and file fields are paths on the API server; make them absolute for <img>/<a>.
export const mediaUrl = (path) => (path ? API_URL + path : undefined);
