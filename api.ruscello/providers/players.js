// Embed players for API streaming (config.players): turn a movie's ids into the iframe URLs
// the frontend loads. A player is a URL template, so adding or swapping one is a config
// change; a player's own postMessage format is read in the frontend (lib/embedEvents.js).
const config = require("../config");
const { refusesSandbox } = require("../lib/sandboxCheck");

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

module.exports = { streamsFor, playableIds, describePlayers, startBackgroundJobs };
