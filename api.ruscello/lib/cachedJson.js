// GET JSON from a third-party API, cached in SQLite (`api_cache`).
//
// A cached copy is served until its TTL runs out. If the upstream then fails, the stale
// copy is served instead of an error. Concurrent requests for the same URL share one fetch.
const { db } = require("../db");

const TIMEOUT_MS = 10_000;
const PRUNE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

class UpstreamError extends Error {
  constructor(message, options) {
    super(message, options);
    this.status = 502;
  }
}

const selectCached = db.prepare("SELECT body, fetched_at FROM api_cache WHERE key = ?");
const upsertCached = db.prepare(`
  INSERT INTO api_cache (key, body, fetched_at) VALUES (?, ?, ?)
  ON CONFLICT (key) DO UPDATE SET body = excluded.body, fetched_at = excluded.fetched_at
`);
const deleteOlderThan = db.prepare("DELETE FROM api_cache WHERE fetched_at < ?");

const inFlight = new Map();

// `validate(json)` may throw (e.g. on an API-level error) or return the part to cache.
async function fetchJson(url, validate) {
  let res;
  try {
    res = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    throw new UpstreamError(`upstream request failed: ${err.message}`, { cause: err });
  }
  if (!res.ok) throw new UpstreamError(`upstream responded with HTTP ${res.status}`);
  const json = await res.json().catch(() => {
    throw new UpstreamError("upstream sent invalid JSON");
  });
  return validate ? validate(json) : json;
}

/**
 * @param {string} key      cache key, unique across providers (e.g. "yts:list_movies?limit=20")
 * @param {string} url      URL to GET
 * @param {number} ttlMs    how long a cached copy is fresh
 * @param {(json) => any} [validate]  throw to reject a response; return value is what gets cached
 */
async function cachedJson(key, url, ttlMs, validate) {
  const cached = selectCached.get(key);
  if (cached && Date.now() - cached.fetched_at < ttlMs) return JSON.parse(cached.body);
  if (inFlight.has(key)) return inFlight.get(key);

  const pending = fetchJson(url, validate)
    .then((data) => {
      upsertCached.run(key, JSON.stringify(data), Date.now());
      return data;
    })
    .catch((err) => {
      if (!cached) throw err;
      console.warn(`[cache] ${err.message}; serving stale ${key}`);
      return JSON.parse(cached.body);
    })
    .finally(() => inFlight.delete(key));

  inFlight.set(key, pending);
  return pending;
}

function pruneJsonCache() {
  return deleteOlderThan.run(Date.now() - PRUNE_AFTER_MS).changes;
}

module.exports = { cachedJson, pruneJsonCache, UpstreamError };
