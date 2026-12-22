// Embed players for API streaming (config.players): turn a movie's ids into the iframe URLs
// the frontend loads. A player is a URL template, so adding or swapping one is a config
// change; a player's own postMessage format is read in the frontend (lib/embedEvents.js).
const config = require("../config");

const ID_FIELDS = { imdbId: /^tt\d{5,10}$/, tmdbId: /^\d{1,9}$/ };

function enabledPlayers() {
  return config.players.filter((p) => p.enabled !== false);
}

// Fill a template's {imdbId}/{tmdbId}; null when the movie lacks one it needs.
function fill(template, ids) {
  let missing = false;
  const url = template.replace(/\{(\w+)\}/g, (_, field) => {
    const value = ids[field] == null ? "" : String(ids[field]);
    if (!ID_FIELDS[field]?.test(value)) missing = true;
    return encodeURIComponent(value);
  });
  return missing ? null : url;
}

// The streams a movie can be watched through: [{ id, name, type: "embed", url, startParam,
// events }], in config order. `ids` is { imdbId, tmdbId } (either may be missing).
function streamsFor(ids) {
  return enabledPlayers().flatMap((p) => {
    const templates = [p.movieUrl].flat();
    const base = templates.map((t) => fill(t, ids)).find(Boolean);
    if (!base) return [];
    const url = new URL(base);
    for (const [k, v] of Object.entries(p.params ?? {})) url.searchParams.set(k, v);
    return [{ id: p.id, name: p.name, type: "embed", url: url.toString(), startParam: p.startParam ?? null, events: p.events ?? null }];
  });
}

// The id types the enabled players can use, e.g. ["imdbId", "tmdbId"].
function playableIds() {
  return [...new Set(enabledPlayers().flatMap((p) => [p.movieUrl].flat().flatMap((t) => [...t.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))))];
}

function describePlayers() {
  return enabledPlayers().map((p) => ({ id: p.id, name: p.name }));
}

module.exports = { streamsFor, playableIds, describePlayers };
