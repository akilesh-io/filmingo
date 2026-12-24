import { useEffect, useState } from "react";
import { getMovie, getSimilar } from "@/api/catalog";
import { pickDownload, watchOnlinePath, watchPath } from "@/lib/playback";

// How many of a movie's "More like this" to look through for one that can play.
const CANDIDATES = 6;

// The movie to offer when this one ends ("Up next"): the first of its "More like this"
// movies that can play the same way, a torrent version this device can play, or (with
// `streamId`) the same online player. Looked up in the background while the movie plays.
// Returns { movie, path } once found, otherwise null.
export function useUpNext(movieId, streamId = null) {
  const [found, setFound] = useState({ movieId: null, upNext: null });

  useEffect(() => {
    let cancelled = false;
    findUpNext(movieId, streamId).then((upNext) => {
      if (!cancelled) setFound({ movieId, upNext });
    });
    return () => {
      cancelled = true;
    };
  }, [movieId, streamId]);

  // A lookup for an earlier movie doesn't count.
  return found.movieId === movieId ? found.upNext : null;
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
