import { useEffect, useState } from "react";
import { getMovie, mediaUrl } from "@/api/catalog";

// How long each still shows, and how long one fades into the next.
const FRAME_MS = 1600;
const FADE_MS = 400;

// A quick "clip" of a movie for its card: its stills fading one into the next. Much lighter
// than a video: a few images that load in a moment, where a YouTube trailer took seconds to
// start. Each still shows as soon as it
// has loaded (the first one doesn't wait for the rest); a movie without stills shows nothing.
// The stills: the card's own `stills` when its list carries them (YTS), otherwise the
// movie details' `screenshots` (TMDB; the API fetches those ahead, so they come quickly).
export default function StillsPreview({ movie }) {
  const [stills, setStills] = useState([]); // in the order to show them
  const [loaded, setLoaded] = useState([]); // the ones whose image has loaded
  const [index, setIndex] = useState(0);
  // Each still joins the clip as soon as it has loaded, in its place in the order (not in
  // the order they finish loading: the card's own picture, already cached, would win).
  const frames = stills.filter((src) => loaded.includes(src));

  // Load the movie's stills.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let paths = movie.stills ?? [];
      if (paths.length === 0) paths = (await getMovie(movie.id).catch(() => null))?.screenshots ?? [];
      const urls = paths.map(mediaUrl);
      // The card usually shows the first still already: start from the second.
      const ordered = [...urls.slice(1), ...urls.slice(0, 1)];
      if (cancelled) return;
      setStills(ordered);
      for (const src of ordered) {
        preload(src).then((ok) => {
          if (ok && !cancelled) setLoaded((list) => [...list, src]);
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [movie]);

  const frameCount = frames.length;
  useEffect(() => {
    if (frameCount < 2) return;
    const timer = setInterval(() => setIndex((i) => (i + 1) % frameCount), FRAME_MS);
    return () => clearInterval(timer);
  }, [frameCount]);

  if (frames.length === 0) return null;
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {frames.map((src, i) => (
        <img
          key={src}
          src={src}
          alt=""
          className={`absolute inset-0 h-full w-full object-cover transition-opacity ${i === index ? "opacity-100" : "opacity-0"}`}
          style={{ transitionDuration: `${FADE_MS}ms` }}
        />
      ))}
    </div>
  );
}

// Resolves to the URL once the image has loaded, or null if it failed.
function preload(src) {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(src);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}
