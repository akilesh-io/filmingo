// Embed players for API streaming (config.players): turn a movie's ids into the iframe URLs
// the frontend loads. A player is a URL template, so adding or swapping one is a config
// change; a player's own postMessage format is read in the frontend (lib/playback.js).
// Also: whether a player refuses a sandbox, and the YouTube trailer object.
const config = require("../config");

// Finds out whether an embed player refuses to run in a sandboxed iframe, so players with
// `sandbox: "auto"` are sandboxed only when that works.
//
// A page can't tell from outside whether the player inside the iframe gave up: the player's
// page is another origin, and a refusing player (vidy) keeps sending its normal events while
// showing its warning. So we read the player's own code instead: its page and same-origin
// scripts are fetched and searched for a sandbox check (vidy's sets `document.domain`, which
// always throws in a sandbox, and shows "Iframe Sandbox Detected").
const TIMEOUT_MS = 15_000;
const MAX_SCRIPTS = 40;
const MAX_SCRIPT_BYTES = 5 * 1024 * 1024;
// Some player sites refuse requests that don't look like a browser.
const BROWSER_USER_AGENT = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

// Signs of code that refuses to run sandboxed.
const REFUSAL_SIGNS = [
  /sandbox detected/i,
  /sandbox (attribute )?restrictions/i,
  /frameElement\)?[^;]{0,60}hasAttribute\(\s*["']sandbox["']\s*\)/,
];

async function fetchText(url) {
  const res = await fetch(url, {
    headers: { "User-Agent": BROWSER_USER_AGENT, Accept: "*/*" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const text = await res.text();
  return text.length > MAX_SCRIPT_BYTES ? text.slice(0, MAX_SCRIPT_BYTES) : text;
}

// The scripts a page loads from its own site.
function sameOriginScripts(html, pageUrl) {
  const origin = new URL(pageUrl).origin;
  const urls = new Set();
  for (const match of html.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)) {
    try {
      const url = new URL(match[1], pageUrl);
      if (url.origin === origin) urls.add(url.href);
    } catch {
      // Not a URL: skip it.
    }
  }
  return [...urls].slice(0, MAX_SCRIPTS);
}

function hasRefusalSign(text) {
  return REFUSAL_SIGNS.some((sign) => sign.test(text));
}

// true: the player refuses sandboxing; false: no sign of it. Throws if the page can't be read.
async function refusesSandbox(pageUrl) {
  const html = await fetchText(pageUrl);
  if (hasRefusalSign(html)) return true;
  for (const scriptUrl of sameOriginScripts(html, pageUrl)) {
    const script = await fetchText(scriptUrl).catch(() => "");
    if (hasRefusalSign(script)) return true;
  }
  return false;
}

// A YouTube trailer, as every provider returns it. `embed` is the player URL the frontend
// iframes for card previews. Only well-formed video ids, since they end up in a URL.
function youtubeTrailer(key) {
  if (!key || !/^[\w-]{6,20}$/.test(key)) return null;
  return {
    type: "youtube",
    key,
    url: `https://www.youtube.com/watch?v=${key}`,
    embed: config.trailers.youtubeEmbed.replace("{key}", key),
  };
}

const ID_FIELDS = { imdbId: /^tt\d{5,10}$/, tmdbId: /^\d{1,9}$/, season: /^\d{1,4}$/, episode: /^\d{1,5}$/ };

function enabledPlayers() {
  return config.players.filter((p) => p.enabled !== false);
}

// --- Sandboxing -----------------------------------------------------------------------------

const RECHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const RETRY_AFTER_FAILURE_MS = 5 * 60 * 1000;
// A well-known movie, to open a player's page for the check.
const SAMPLE_IDS = { imdbId: "tt0111161", tmdbId: "278" };

// Player id -> true when its code refuses to run sandboxed (from the last check).
const refusesSandboxByPlayer = new Map();

function isAuto(player) {
  return player.sandbox !== true && player.sandbox !== false;
}

// Sandboxed unless config says false, or (on "auto") the player was found to refuse it.
function usesSandbox(player) {
  if (!isAuto(player)) return player.sandbox;
  return refusesSandboxByPlayer.get(player.id) !== true;
}

async function checkSandboxes() {
  let failed = false;
  for (const player of enabledPlayers().filter(isAuto)) {
    const pageUrl = [player.movieUrl].flat().map((t) => fill(t, SAMPLE_IDS)).find(Boolean);
    if (!pageUrl) continue;
    try {
      const refuses = await refusesSandbox(pageUrl);
      if (refusesSandboxByPlayer.get(player.id) !== refuses) {
        console.log(`[players] ${player.name}: ${refuses ? "refuses sandboxing, so it runs unsandboxed" : "runs sandboxed"}`);
      }
      refusesSandboxByPlayer.set(player.id, refuses);
    } catch (err) {
      failed = true;
      console.warn(`[players] couldn't check ${player.name} for sandboxing: ${err.message}`);
    }
  }
  setTimeout(checkSandboxes, failed ? RETRY_AFTER_FAILURE_MS : RECHECK_EVERY_MS).unref();
}

function startBackgroundJobs() {
  checkSandboxes();
}

// Fill a template's {imdbId}/{tmdbId} (and {season}/{episode}); null when the movie lacks
// one it needs.
function fill(template, ids) {
  let missing = false;
  const url = template.replace(/\{(\w+)\}/g, (_, field) => {
    const value = ids[field] == null ? "" : String(ids[field]);
    if (!ID_FIELDS[field]?.test(value)) missing = true;
    return encodeURIComponent(value);
  });
  return missing ? null : url;
}

// The streams a movie, or a series episode, can be watched through: [{ id, name, type:
// "embed", url, startParam, events, sandbox }], in config order. `ids` is { imdbId, tmdbId }
// (either may be missing); for an episode, also { season, episode }, which picks the
// players' `tvUrl`.
function streamsFor(ids) {
  const isEpisode = ids.season != null;
  return enabledPlayers().flatMap((p) => {
    const templates = [isEpisode ? p.tvUrl : p.movieUrl].flat().filter(Boolean);
    const base = templates.map((t) => fill(t, ids)).find(Boolean);
    if (!base) return [];
    const url = new URL(base);
    for (const [k, v] of Object.entries(p.params ?? {})) url.searchParams.set(k, v);
    return [
      {
        id: p.id,
        name: p.name,
        type: "embed",
        url: url.toString(),
        startParam: p.startParam ?? null,
        events: p.events ?? null,
        sandbox: usesSandbox(p),
      },
    ];
  });
}

// The id types the enabled players can use, e.g. ["imdbId", "tmdbId"].
function playableIds() {
  return [...new Set(enabledPlayers().flatMap((p) => [p.movieUrl].flat().flatMap((t) => [...t.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))))];
}

function describePlayers() {
  return enabledPlayers().map((p) => ({ id: p.id, name: p.name, sandbox: usesSandbox(p) }));
}

module.exports = { streamsFor, playableIds, describePlayers, startBackgroundJobs, youtubeTrailer };
