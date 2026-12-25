// Playing movies and series: picking a version, watch paths, progress ids, series episodes,
// Up next, and reading embed players' messages.
// Choosing which download to stream, and formatting playback times.
import { useEffect, useState } from "react";
import { getSeason, getMovie, getSimilar } from "@/lib/api";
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

// Where a series continues: the episode in the saved progress, else the first episode of
// the first season. { season, episode } or null when it has no seasons yet.
export function startingEpisode(series, progress) {
  if (progress?.season != null) return { season: progress.season, episode: progress.episode };
  const first = series.seasons?.[0];
  return first ? { season: first.number, episode: 1 } : null;
}

// The episode after `season`/`episode`: the next one in its season, else the first of the
// next season. null after the last aired episode.
async function findNextEpisode(series, season, episode) {
  const { episodes } = await getSeason(series.id, season);
  const laterInSeason = episodes.find((e) => e.episode > episode);
  if (laterInSeason) return laterInSeason;
  const nextSeason = series.seasons.find((s) => s.number > season);
  if (!nextSeason) return null;
  const next = await getSeason(series.id, nextSeason.number);
  return next.episodes[0] ?? null;
}

// How many of a movie's "More like this" to look through for one that can play.
const CANDIDATES = 6;

// Movies carry no marker for where the credits start, so they're taken to start this long
// before the end: 2.5% of the running time (about 3.5 minutes for a 2 h 20 min film), at most
// 5 minutes. Erring late is harmless (the card still shows during the credits); early would
// cover the last scene.
const CREDITS_SHARE = 0.025;
const CREDITS_MAX_SECONDS = 5 * 60;

function creditsStart(duration) {
  return duration - Math.min(CREDITS_MAX_SECONDS, duration * CREDITS_SHARE);
}

// When the Up next card shows: from the start of the credits ("credits"), and at the very end
// ("end"), also when it was put away during the credits. Seeking back before the credits
// resets it. Call `update` on every position report; `dismiss` puts the card away.
export function useUpNextTiming() {
  const [phase, setPhase] = useState(null); // null, "credits" or "end"
  const [dismissedPhase, setDismissedPhase] = useState(null);

  const update = (position, duration, ended) => {
    let next = null;
    if (ended) next = "end";
    else if (duration > 0 && position >= creditsStart(duration)) next = "credits";
    setPhase(next);
    if (next === null) setDismissedPhase(null);
  };

  return {
    phase,
    showing: phase !== null && phase !== dismissedPhase,
    update,
    dismiss: () => setDismissedPhase(phase),
  };
}

// What to offer when this ends ("Up next"). For a movie: the first of its "More like this"
// movies that can play the same way, a torrent version this device can play, or (with
// `streamId`) the same online player. For a series episode (`season`, `episode`): the next
// episode, in the same player. Looked up in the background while it plays.
// Returns { movie, path, episode? } once found (`movie` is what the card shows: title,
// picture, rating, year; `episode` the next episode's), otherwise null.
export function useUpNext(movieId, streamId = null, season = null, episode = null) {
  const [found, setFound] = useState({ key: null, upNext: null });
  const key = `${movieId}/${season}/${episode}`;

  useEffect(() => {
    let cancelled = false;
    const lookup = season == null ? findUpNext(movieId, streamId) : findNextEpisodeToPlay(movieId, streamId, season, episode);
    lookup
      .catch(() => null)
      .then((upNext) => {
        if (!cancelled) setFound({ key: `${movieId}/${season}/${episode}`, upNext });
      });
    return () => {
      cancelled = true;
    };
  }, [movieId, streamId, season, episode]);

  // A lookup for an earlier movie or episode doesn't count.
  return found.key === key ? found.upNext : null;
}

async function findNextEpisodeToPlay(seriesId, streamId, season, episode) {
  const series = await getMovie(seriesId);
  const next = await findNextEpisode(series, season, episode);
  if (!next?.streams.some((s) => s.id === streamId)) return null;
  return {
    episode: next,
    path: watchEpisodePath(seriesId, streamId, next.season, next.episode),
    movie: {
      title: `${series.title}: ${episodeLabel(next.season, next.episode)} · ${next.title}`,
      thumb: next.stillLarge ?? next.still,
      backdrop: series.backdrop,
      rating: next.rating,
      year: next.airDate ? Number(next.airDate.slice(0, 4)) : series.year,
    },
  };
}

async function findUpNext(movieId, streamId) {
  const similar = await getSimilar(movieId).catch(() => null);
  for (const item of (similar?.items ?? []).slice(0, CANDIDATES)) {
    const movie = await getMovie(item.id).catch(() => null);
    if (!movie) continue;
    if (streamId && movie.streams?.some((s) => s.id === streamId)) return { movie, path: watchOnlinePath(movie.id, streamId) };
    if (!streamId && pickDownload(movie.downloads)) return { movie, path: watchPath(movie.id) };
  }
  return null;
}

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
  // vidlink.pro and vidzee: objects; { type: "PLAYER_EVENT", data: { event, currentTime, duration } }.
  vidlink(data) {
    const msg = parse(data);
    if (msg?.type !== "PLAYER_EVENT" || !msg.data) return null;
    const { event, currentTime, duration } = msg.data;
    if (!["play", "pause", "timeupdate", "ended"].includes(event)) return null;
    return { event, position: Number(currentTime) || 0, duration: Number(duration) || 0 };
  },
};

export function readPlayerEvent(format, data) {
  return READERS[format]?.(data) ?? null;
}

// The sandbox for embed players' iframes, unless the API says the player refuses to run
// sandboxed (`stream.sandbox === false`, as vidy does). They may run their own
// scripts and play video, but can't navigate or replace the app's page, open pop-ups
// (where embed ads usually go) or download files.
export const EMBED_SANDBOX = "allow-scripts allow-same-origin allow-presentation allow-forms";
