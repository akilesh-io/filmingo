// A YouTube trailer, as every provider returns it. `embed` is the player URL the frontend
// iframes for card previews. Only well-formed video ids, since they end up in a URL.
const config = require("../config");

function youtubeTrailer(key) {
  if (!key || !/^[\w-]{6,20}$/.test(key)) return null;
  return {
    type: "youtube",
    key,
    url: `https://www.youtube.com/watch?v=${key}`,
    embed: config.trailers.youtubeEmbed.replace("{key}", key),
  };
}

module.exports = { youtubeTrailer };
