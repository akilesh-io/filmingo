import { useEffect, useState } from "react";
import { getMovie, getSimilar } from "@/api/catalog";
import { episodeLabel, pickDownload, watchEpisodePath, watchOnlinePath, watchPath } from "@/lib/playback";
import { findNextEpisode } from "@/lib/series";

// How many of a movie's "More like this" to look through for one that can play.
const CANDIDATES = 6;

// Movies carry no marker for where the credits start, so they're taken to start this long
// before the end: 2.5% of the running time (about 3.5 minutes for a 2 h 20 min film), at most
// 5 minutes. Erring late is harmless (the card still shows during the credits); early would
// cover the last scene.
const CREDITS_SHARE = 0.025;
const CREDITS_MAX_SECONDS = 5 * 60;

export function creditsStart(duration) {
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
