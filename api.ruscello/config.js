// Every external URL the API uses, in one place. Environment variables override the hosts
// that have moved before; the rest is edited here.

module.exports = {
  // Movie catalogues (data, images and torrents, all proxied through /api/v1).
  catalogs: {
    yts: {
      // The YTS API host has moved before (yts.gg -> movies-api.accel.li).
      apiUrl: process.env.YTS_API_URL || "https://movies-api.accel.li/api/v2",
      // Keep a local copy of the catalogue (in providers/yts.js) so search can filter by
      // language and year. YTS_SEARCH_INDEX=off turns it off.
      searchIndex: process.env.YTS_SEARCH_INDEX !== "off",
    },
    // TMDB, listed under API streaming. The key (the "API Read Access Token" or the older
    // "API Key") comes from THE_MOVIE_DB_API_KEY, kept in .env; without it TMDB is off.
    tmdb: {
      apiUrl: "https://api.themoviedb.org/3",
      imageUrl: "https://image.tmdb.org/t/p",
      apiKey: process.env.THE_MOVIE_DB_API_KEY || "",
    },
  },

  // The catalogue whose rows lead the home screen.
  primaryCatalog: process.env.PRIMARY_CATALOG || "yts",

  // Websites allowed to call this API from a browser (CORS and Socket.IO). Anything else
  // can't read or change your list and progress. CORS_ORIGINS overrides it: a comma-separated
  // list, or "*" for any site.
  allowedOrigins: process.env.CORS_ORIGINS
    ? process.env.CORS_ORIGINS.split(",").map((origin) => origin.trim())
    : ["http://localhost:3000", "http://127.0.0.1:3000", "https://filmingo.akilesh.in"],

  // API streaming: embed players. The browser loads these in an iframe straight from the
  // player's site (they can't be proxied). Movies get a "Watch online" choice for every
  // enabled player that can use one of their ids. Players are tried in this order.
  //
  //   id          short name, used in /watch URLs and saved progress (keep it stable)
  //   name        shown in the app
  //   enabled     false hides it without deleting it
  //   movieUrl    the movie page, with {imdbId} (tt…) or {tmdbId} filled in; give
  //               several templates as an array to fall back between id types
  //   tvUrl       the same for a series episode, also with {season} and {episode}; a
  //               player without it isn't offered for series
  //   params      added to every URL
  //   startParam  the query parameter for the start position in seconds, if any
  //   events      how the player reports playback to the page (postMessage format), so
  //               progress can be saved: "vidy", "vidlink" (vidlink and vidzee), or null when
  //               it doesn't (a new format needs a reader in the app's lib/playback.js)
  //   sandbox     whether the iframe runs sandboxed (no pop-ups, and it can't redirect the
  //               app). "auto" (the default): sandboxed unless the player's code refuses
  //               it, which the API checks at start and every 6 hours
  //               (providers/players.js). true or false forces it
  players: [
    {
      id: "vidy",
      name: "Vidy",
      enabled: true,
      // vidy.st redirects to www., and a redirect stops the iframe from autoplaying.
      movieUrl: ["https://www.vidy.st/movie/{imdbId}", "https://www.vidy.st/movie/{tmdbId}"],
      // Series by TMDB id (its docs). Its own next-episode options (nextEpisode,
      // autoplayNextEpisode) stay off: the app picks episodes, so it knows which one plays.
      tvUrl: "https://www.vidy.st/tv/{tmdbId}/{season}/{episode}",
      params: { color: "1F80E0", autoplay: "true" },
      startParam: "progress",
      events: "vidy",
      // vidy currently refuses any sandbox ("Iframe Sandbox Detected"); "auto" notices.
      sandbox: "auto",
    },
    {
      id: "vidsrc",
      name: "VidSrc",
      enabled: true,
      // https://vidsrc.to/#api: IMDb ids (with tt) or TMDB ids.
      movieUrl: ["https://vidsrc.to/embed/movie/{imdbId}", "https://vidsrc.to/embed/movie/{tmdbId}"],
      tvUrl: ["https://vidsrc.to/embed/tv/{imdbId}/{season}/{episode}", "https://vidsrc.to/embed/tv/{tmdbId}/{season}/{episode}"],
      // It takes no start position and posts no playback events, so it can't resume, save
      // the place or offer Up next.
      startParam: null,
      events: null,
      // Never sandboxed: its inner frame (vidsrc.sh) shows "This content can't be embedded
      // in a sandboxed frame". "auto" can't see that (the check reads only the outer page),
      // so it would sandbox it and break playback. Its pop-up ads aren't blocked, as with vidy.
      sandbox: false,
    },
    {
      id: "vidzee",
      name: "Vidzee",
      enabled: true,
      // TMDB ids. Played Inception and Game of Thrones S1 E1 in headless Chromium, sandboxed too.
      movieUrl: "https://player.vidzee.wtf/embed/movie/{tmdbId}",
      tvUrl: "https://player.vidzee.wtf/embed/tv/{tmdbId}/{season}/{episode}",
      // It ignored startAt and progress, so it can't start where you left off; its events
      // still save the place.
      startParam: null,
      events: "vidlink",
      sandbox: "auto",
    },
    {
      id: "vidlink",
      name: "VidLink",
      enabled: true,
      // TMDB ids. Movies only: series episodes didn't start in headless Chromium.
      movieUrl: "https://vidlink.pro/movie/{tmdbId}",
      startParam: "startAt",
      events: "vidlink",
      // It doesn't play in a sandbox (no playback events at all), and "auto" can't see that.
      sandbox: false,
    },
    {
      id: "vidrock",
      name: "VidRock",
      enabled: true,
      // TMDB ids. Streamed movies and series episodes in headless Chromium.
      movieUrl: "https://vidrock.net/movie/{tmdbId}",
      tvUrl: "https://vidrock.net/tv/{tmdbId}/{season}/{episode}",
      // No documented start position and no playback messages: like VidSrc, it can't resume,
      // save the place or offer Up next.
      startParam: null,
      events: null,
      // It streams nothing in a sandbox, and "auto" can't see that.
      sandbox: false,
    },
  ],

  // Trailer previews on movie cards (an iframe, like the players).
  trailers: {
    youtubeEmbed: "https://www.youtube-nocookie.com/embed/{key}",
  },

  // Online subtitle search in the player (lib/subtitles.js), like VLC's and MX Player's.
  // OpenSubtitles.org's REST API needs no account or key; "TemporaryUserAgent" is the user
  // agent it documents for apps without a registered one. Subtitle files are fetched from
  // downloadHost only.
  subtitles: {
    openSubtitles: {
      apiUrl: "https://rest.opensubtitles.org",
      downloadHost: "dl.opensubtitles.org",
      userAgent: "TemporaryUserAgent",
    },
  },
};
