// TMDB's API, shared by its movie (tmdb.js) and series (tmdbTv.js) catalogues.
//
// - The key is either a v4 "API Read Access Token" (a JWT, sent as a Bearer header) or a
//   v3 "API Key" (sent as ?api_key=). Neither is part of the cache key.
// - Pages stop at 500.
const { cachedJson } = require("../lib/cachedJson");
const { imagePath } = require("../lib/media");
const { youtubeTrailer } = require("./players");
const config = require("../config");

const { apiUrl, imageUrl, apiKey } = config.catalogs.tmdb;
const BASE_URL = apiUrl.replace(/\/+$/, "");
const IMAGE_URL = imageUrl.replace(/\/+$/, "");
const MAX_PAGE = 500;
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

const usesBearerToken = apiKey.includes(".");

function api(path, params, ttlMs) {
  const query = new URLSearchParams(
    Object.entries(params)
      .filter(([, v]) => v !== undefined && v !== null && v !== "")
      .sort(([a], [b]) => a.localeCompare(b))
  ).toString();
  const cacheKey = `tmdb:${path}?${query}`;
  if (usesBearerToken) {
    return cachedJson(cacheKey, `${BASE_URL}${path}?${query}`, ttlMs, null, { Authorization: `Bearer ${apiKey}` });
  }
  const keyParam = `${query ? "&" : ""}api_key=${encodeURIComponent(apiKey)}`;
  return cachedJson(cacheKey, `${BASE_URL}${path}?${query}${keyParam}`, ttlMs);
}

const today = () => new Date().toISOString().slice(0, 10);

function image(size, path) {
  return path ? imagePath(`${IMAGE_URL}/${size}${path}`) : null;
}

// An official YouTube trailer first, then any YouTube trailer, then a teaser.
function trailer(m) {
  const videos = (m.videos?.results ?? []).filter((v) => v.site === "YouTube");
  const best =
    videos.find((v) => v.type === "Trailer" && v.official) ??
    videos.find((v) => v.type === "Trailer") ??
    videos.find((v) => v.type === "Teaser");
  return youtubeTrailer(best?.key);
}

// A page of list results, as { items, total, hasMore }: only what `isShowable` lets through,
// each made a Summary by `toSummary`.
function listPage(data, page, isShowable, toSummary) {
  const items = (data.results ?? []).filter(isShowable).map(toSummary);
  const lastPage = Math.min(data.total_pages ?? 0, MAX_PAGE);
  return { items, total: data.total_results ?? null, hasMore: page < lastPage };
}

// Original languages offered as search filters.
const LANGUAGES = ["en", "hi", "ta", "te", "ml", "kn", "bn", "mr", "ja", "ko", "zh", "fr", "es", "de", "it", "pt", "ru", "tr", "ar", "fa", "pl", "sv", "da", "no", "nl", "th", "id", "tl"];

module.exports = { apiKey, api, image, trailer, listPage, today, LANGUAGES, MINUTE, HOUR };
