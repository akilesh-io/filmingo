// Embed players report playback to the page with postMessage, each in its own format. The
// API names the format in `stream.events`; each reader here turns one message's data into
// { event: "play" | "pause" | "timeupdate" | "ended", position, duration } (seconds), or
// null for messages it doesn't use. Add a reader here when a player with a new format is
// added to the API's config.

const parse = (data) => {
  if (typeof data !== "string") return data;
  try {
    return JSON.parse(data);
  } catch {
    return null;
  }
};

const READERS = {
  // vidy.st: JSON strings; { type: "PLAYER_EVENT", data: { event, timestamp, duration, progress (%) } }.
  vidy(data) {
    const msg = parse(data);
    if (msg?.type !== "PLAYER_EVENT" || !msg.data) return null;
    const { event, timestamp, duration } = msg.data;
    if (!["play", "pause", "timeupdate", "ended"].includes(event)) return null;
    return { event, position: Number(timestamp) || 0, duration: Number(duration) || 0 };
  },
};

export function readPlayerEvent(format, data) {
  return READERS[format]?.(data) ?? null;
}
