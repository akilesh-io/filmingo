// Choosing which download to stream, and formatting playback times.

const QUALITY_RANK = { "1080p": 4, "720p": 3, "2160p": 2, "480p": 1 };

// Whether this device can decode a download's video. YTS files are MP4: x264 plays
// everywhere; x265 (HEVC) only where the browser or TV supports it.
export function canPlay(download) {
  if (!download.stream) return false;
  if (download.codec !== "x265") return true;
  const video = document.createElement("video");
  return ["hvc1.1.6.L120.90", "hev1.1.6.L120.90"].some((c) => video.canPlayType(`video/mp4; codecs="${c}"`) !== "");
}

// The download to play by default: playable, then 1080p over 720p over 4K (4K is heavy to
// stream from a swarm), then the best-seeded.
export function pickDownload(downloads) {
  return downloads
    .filter(canPlay)
    .sort((a, b) => (QUALITY_RANK[b.quality] ?? 0) - (QUALITY_RANK[a.quality] ?? 0) || b.seeds - a.seeds)[0];
}

export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const s = Math.floor(seconds % 60).toString().padStart(2, "0");
  const m = Math.floor(seconds / 60) % 60;
  const h = Math.floor(seconds / 3600);
  return h ? `${h}:${m.toString().padStart(2, "0")}:${s}` : `${m}:${s}`;
}

export const watchPath = (movieId, downloadId) => `/watch/${movieId}${downloadId ? `?dl=${downloadId}` : ""}`;

// Online (embed player) playback. Its progress is saved with downloadId "stream:<playerId>",
// so Resume knows to reopen the same player.
export const watchOnlinePath = (movieId, streamId) => `/watch/${movieId}?stream=${encodeURIComponent(streamId)}`;
export const streamProgressId = (streamId) => `stream:${streamId}`;
export const progressStreamId = (downloadId) => (downloadId?.startsWith("stream:") ? downloadId.slice(7) : null);
