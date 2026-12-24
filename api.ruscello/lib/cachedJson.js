// GET JSON from a third-party API, cached in SQLite (`api_cache`).
const { db } = require("../db");
const { logCache, logUpstream } = require("./requestLog");

const TIMEOUT_MS = 10_000;
const PRUNE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

// An error from a third-party service: the API answers it with 502 Bad Gateway.
function upstreamError(message, cause) {
  return Object.assign(new Error(message, { cause }), { status: 502 });
}

const selectCached = db.prepare("SELECT body, fetched_at FROM api_cache WHERE key = ?");
const upsertCached = db.prepare(`
  INSERT INTO api_cache (key, body, fetched_at) VALUES (?, ?, ?)
  ON CONFLICT (key) DO UPDATE SET body = excluded.body, fetched_at = excluded.fetched_at
`);
const deleteOlderThan = db.prepare("DELETE FROM api_cache WHERE fetched_at < ?");

const inFlight = new Map();

// `validate(json)` may throw (e.g. on an API-level error) or return the part to cache.
// Connections that fail before any answer (reset, refused, DNS) are tried again: some
// networks drop a share of new connections to a host (TMDB from some Indian ISPs). HTTP
// errors and timeouts are not retried.
const CONNECT_ATTEMPTS = 3;
const RETRY_DELAY_MS = 300;

async function fetchWithRetry(url, options) {
  for (let attempt = 1; ; attempt++) {
    const started = performance.now();
    try {
      const res = await fetch(url, { ...options, signal: AbortSignal.timeout(TIMEOUT_MS) });
      logUpstream("GET", url, `${res.status} ${res.statusText}`, performance.now() - started);
      return res;
    } catch (err) {
      const timedOut = err.name === "TimeoutError";
      const lastTry = timedOut || attempt === CONNECT_ATTEMPTS;
      const reason = timedOut ? "timed out" : `failed: ${err.cause?.code || err.message}`;
      logUpstream("GET", url, lastTry ? reason : `${reason}, trying again`, performance.now() - started);
      if (lastTry) throw err;
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    }
  }
}

async function fetchJson(url, validate, headers) {
  let res;
  try {
    res = await fetchWithRetry(url, { headers: { Accept: "application/json", ...headers } });
  } catch (err) {
    throw upstreamError(`upstream request failed: ${err.cause?.code || err.message}`, err);
  }
  if (!res.ok) {
    // upstreamStatus lets a provider tell "not found" from an outage.
    throw Object.assign(upstreamError(`upstream responded with HTTP ${res.status}`), { upstreamStatus: res.status });
  }
  const json = await res.json().catch(() => {
    throw upstreamError("upstream sent invalid JSON");
  });
  return validate ? validate(json) : json;
}

/**
 * @param {string} key      cache key, unique across providers (e.g. "yts:list_movies?limit=20")
 * @param {string} url      URL to GET
 * @param {number} ttlMs    how long a cached copy is fresh
 * @param {(json) => any} [validate]  throw to reject a response; return value is what gets cached
 * @param {object} [headers]  extra request headers (e.g. Authorization); not part of the key
 */
async function cachedJson(key, url, ttlMs, validate, headers) {
  const cached = selectCached.get(key);
  if (cached && Date.now() - cached.fetched_at < ttlMs) {
    logCache("hit", key, `(${age(cached.fetched_at)} old)`);
    return JSON.parse(cached.body);
  }
  if (inFlight.has(key)) {
    logCache("shared", key, "(the same request is already on its way)");
    return inFlight.get(key);
  }
  logCache("miss", key, cached ? `(stale, ${age(cached.fetched_at)} old)` : "");

  const pending = fetchJson(url, validate, headers)
    .then((data) => {
      upsertCached.run(key, JSON.stringify(data), Date.now());
      return data;
    })
    .catch((err) => {
      if (!cached) throw err;
      console.warn(`[cache] ${err.message}; serving stale ${key}`);
      logCache("stale", key, `(served: ${err.message})`);
      return JSON.parse(cached.body);
    })
    .finally(() => inFlight.delete(key));

  inFlight.set(key, pending);
  return pending;
}

// "12m", "3h", "2d": how long ago `time` was.
function age(time) {
  const minutes = Math.round((Date.now() - time) / 60_000);
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 48 * 60) return `${Math.round(minutes / 60)}h`;
  return `${Math.round(minutes / 60 / 24)}d`;
}

function pruneJsonCache() {
  return deleteOlderThan.run(Date.now() - PRUNE_AFTER_MS).changes;
}

// fetchJson is for bulk reads that shouldn't fill the cache (e.g. crawling a catalogue).
module.exports = { cachedJson, fetchJson, pruneJsonCache, upstreamError };
