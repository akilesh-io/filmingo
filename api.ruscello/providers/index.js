// Content providers: third-party sources behind the /api/v1 API.
//
// The frontend only ever sees the normalized shapes below and never talks to a provider.
// To add a source, write a module exporting an object like the YTS one and register it in
// PROVIDERS. Declare only the capabilities it has.
//
//   {
//     id: "yts",                    // short, [a-z0-9]; prefixes ids ("yts-8462")
//     name: "YTS",
//     source: "torrent",            // "torrent" or "api": which section of the app lists it
//     mediaHosts: ["yts.pw", ...],  // hosts whose images/files /api/v1 may proxy
//
//     catalog?: {                   // browse and search movies (search queries every catalog)
//       rows(): [{ key, title }]                      // home rows, in order
//       row(key, page): { title, items: Summary[], page, hasMore } | null
//       searchOptions: { genres[], qualities[], languages[], sorts[], minRating: bool, year: bool }
//       search(filters, page): { items: Summary[], total | null, hasMore }
//         filters: { query?, genre?, quality?, minRating?, year?, language?, sort? }, values
//         from searchOptions. `total` is null when the provider had to filter pages itself.
//       movie(nativeId): Details | null
//       similar(nativeId): Summary[]
//       findByImdbId?(imdbId): Details | null   // lets catalogues without files link to
//                                               // this one's downloads (torrent catalogues)
//       episodes?(nativeId, season): Episode[] | null   // series catalogues
//     },
//     downloads?: {                 // files behind Details.downloads[].file
//       file(nativeId, downloadId): { url, filename, contentType } | null
//     },
//   }
//
// `ids` lists the external ids a provider's details carry ("imdbId", "tmdbId"). Embed players
// (API streaming, providers/players.js and config.players) use them: a catalogue whose ids a
// player accepts is listed under API streaming, and its details get `streams`. Embeds are
// iframes the browser loads from the player itself, so unlike data and images they can't
// be proxied.
//
// Summary: { id, title, year, rating, runtime, genres[], summary, certification, language,
//            poster (2:3), backdrop (landscape, may be blurred: for page backgrounds),
//            thumb, thumbLarge (sharp landscape stills for cards, ~350px / ~1280px wide) | null,
//            stills?: [path] (a card's hover preview; without it the preview uses the
//            details' `screenshots`),
//            trailer: { type: "youtube", key, url, embed } | null }
// `trailer.embed` is an iframe URL: like embed-player streams, the browser would load it from
// the provider (the frontend doesn't use trailers now: card previews are stills).
// Details: Summary + { description, language, imdbId, tmdbId?, posterLarge, screenshots[],
//            cast: [{ name, character, photo }],
//            downloads: [{ id, quality, kind, codec, audioChannels, size, sizeBytes,
//                          seeds, peers, uploadedAt, magnet, file }] }
// (routes/v1.js adds `stream` to each download and `streams` for embed players.)
// A series (a series catalogue's Summary and Details have `kind: "series"`; movies have no
// `kind`) has no downloads, and its Details add { status, seasons: [{ number, name,
// episodeCount, year, poster }] }, aired seasons without "Specials". Episodes are listed per
// season: Episode: { season, episode, title, summary, still, stillLarge, runtime, airDate,
// rating } (routes/v1.js adds `streams`).
// Image fields and `file` are /api/v1 paths (relative to the API origin), or null.
const { allowHosts } = require("../lib/media");
const config = require("../config");

// A provider can switch itself off (e.g. TMDB without an API key) with `enabled: false`.
const ALL_PROVIDERS = [require("./yts"), require("./tmdb"), require("./tmdbTv")];
const PROVIDERS = ALL_PROVIDERS.filter((p) => p.enabled !== false);
for (const p of ALL_PROVIDERS.filter((p) => p.enabled === false)) {
  console.warn(`[providers] ${p.name} is off: ${p.disabledReason ?? "disabled"}`);
}

const byId = new Map(PROVIDERS.map((p) => [p.id, p]));
for (const p of PROVIDERS) allowHosts(p.mediaHosts ?? []);

// The provider whose rows make up the home screen and which answers search.
const primaryCatalog = byId.get(config.primaryCatalog);
if (!primaryCatalog?.catalog) throw new Error("PRIMARY_CATALOG must name a provider with a catalog");

const notFound = (message) => Object.assign(new Error(message), { status: 404 });

// "yts-8462" -> { provider, nativeId: "8462" }
function resolveId(id) {
  const match = /^([a-z0-9]+)-([\w.-]+)$/.exec(id);
  const provider = match && byId.get(match[1]);
  if (!provider) throw notFound("Unknown id");
  return { provider, nativeId: match[2] };
}

function describe() {
  return PROVIDERS.map((p) => ({
    id: p.id,
    name: p.name,
    source: p.source,
    capabilities: ["catalog", "downloads"].filter((c) => p[c]),
    ids: p.ids ?? [],
    primary: p === primaryCatalog,
    searchIndex: p.searchIndexStatus?.() ?? null,
  }));
}

// Background work some providers do (e.g. YTS keeping its search index fresh). Started by
// bin/www, so scripts that only require the providers don't start crawling.
function startBackgroundJobs() {
  for (const p of PROVIDERS) p.startBackgroundJobs?.();
  require("./players").startBackgroundJobs();
}

module.exports = { providers: PROVIDERS, primaryCatalog, resolveId, describe, startBackgroundJobs };
