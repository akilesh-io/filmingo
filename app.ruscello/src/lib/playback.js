// Choosing which download to stream, and formatting playback times.

import { getSetting } from "@/lib/settings";

const QUALITY_RANK = { "1080p": 4, "720p": 3, "2160p": 2, "480p": 1 };
const QUALITY_RANK_4K = { "2160p": 5, ...QUALITY_RANK };

let probe;
const supports = (codecs) => {
  probe ??= document.createElement("video");
  return codecs.some((c) => probe.canPlayType(`video/mp4; codecs="${c}"`) !== "");
};

// What this device can decode and show, for the 4K setting and the version list.
export function deviceCapabilities() {
  return {
    hevc: supports(["hvc1.1.6.L120.90", "hev1.1.6.L120.90"]),
    // 4K HEVC Main 10 (level 5.1): the profile 4K and HDR files use.
    hevc4k: supports(["hvc1.2.4.L153.B0", "hev1.2.4.L153.B0"]),
    h264_4k: supports(["avc1.640033"]),
    hdrScreen: window.matchMedia?.("(dynamic-range: high)").matches ?? false,
  };
}

// Whether this device can decode a download's video: x264 plays everywhere (4K x264 needs
// H.264 level 5.1); x265 (HEVC) only where the browser or TV supports it, and 4K x265 needs
// 4K Main 10 decoding. YTS's 4K files are MKV, which desktop browsers may still refuse: the
// player then moves on to the next version (see Watch's playNextVersion).
export function canPlay(download) {
  if (!download.stream) return false;
  const caps = deviceCapabilities();
  const is4k = download.quality === "2160p";
  if (download.codec !== "x265") return !is4k || caps.h264_4k;
  return is4k ? caps.hevc4k : caps.hevc;
}

// The download to play by default: playable, then 1080p over 720p over 4K (4K is heavy to
// stream from a swarm; with the "prefer4k" setting, 4K first), then the best-seeded.
// `skip` lists download ids that already failed to play here.
// HDR files play as HDR wherever the browser and screen support it.
export function pickDownload(downloads, skip = []) {
  const rank = getSetting("prefer4k") ? QUALITY_RANK_4K : QUALITY_RANK;
  return downloads
    .filter((d) => canPlay(d) && !skip.includes(d.id))
    .sort((a, b) => (rank[b.quality] ?? 0) - (rank[a.quality] ?? 0) || b.seeds - a.seeds)[0];
}

// Whether this device can show HDR video: `decode` (4K HEVC Main 10 with the PQ transfer and
// HDR10 metadata, the common HDR stream) and `screen` (the display reports a high dynamic
// range). Both are needed to see HDR; otherwise the browser shows it tone-mapped to SDR.
export async function hdrSupport() {
  const screen = window.matchMedia?.("(dynamic-range: high)").matches ?? false;
  let decode = false;
  try {
    const result = await navigator.mediaCapabilities.decodingInfo({
      type: "file",
      video: {
        contentType: 'video/mp4; codecs="hvc1.2.4.L153.B0"',
        width: 3840,
        height: 2160,
        bitrate: 20_000_000,
        framerate: 24,
        transferFunction: "pq",
        colorGamut: "rec2020",
        hdrMetadataType: "smpteSt2086",
      },
    });
    decode = result.supported;
  } catch {
    // Older browsers without HDR fields in Media Capabilities: treat as no HDR.
  }
  return { decode, screen };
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
// A series episode in an embed player.
export const watchEpisodePath = (seriesId, streamId, season, episode) =>
  `${watchOnlinePath(seriesId, streamId)}&season=${season}&episode=${episode}`;
// "S2 E5"
export const episodeLabel = (season, episode) => `S${season} E${episode}`;
export const streamProgressId = (streamId) => `stream:${streamId}`;
export const progressStreamId = (downloadId) => (downloadId?.startsWith("stream:") ? downloadId.slice(7) : null);
