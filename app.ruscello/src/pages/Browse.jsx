import { Suspense, use, useEffect, useRef } from "react";
import { useNavigate } from "react-router";
import { getHome } from "@/api/catalog";
import ErrorBoundary from "@/components/ErrorBoundary";
import Hero, { HERO_FOCUS_KEY, HeroSkeleton } from "@/components/browse/Hero";
import MovieRow, { MovieRowSkeleton } from "@/components/browse/MovieRow";
import { getCurrentFocusKey, setFocus } from "@/tv/navigation";
import useBackKey from "@/tv/useBackKey";

// Where focus was when the user left each section, to put it back on return.
const lastFocus = new Map(); // source ("" = home) -> focus key

// A streaming-style catalogue: hero and rows as the server lays them out.
// Home (no `source`) has the personal rows and every source; `source="torrent"` only
// torrent sources; `source="api"` the catalogues an embed player can play (API streaming).
export default function Browse({ source = "" }) {
  const navigate = useNavigate();
  const rootRef = useRef(null);
  // From API streaming, the movie page puts "Watch online" first.
  const openMovie = (movie) => navigate(`/movie/${movie.id}${source === "api" ? "?from=api" : ""}`);

  // Restore focus after coming back, else start on the hero. (setFocus on a key that hasn't
  // mounted yet is applied when it mounts.) On the way out, remember it.
  useEffect(() => {
    setFocus(lastFocus.get(source) ?? HERO_FOCUS_KEY);
    const root = rootRef.current;
    return () => {
      // Only if focus is on something of ours: StrictMode's simulated unmount runs this while
      // focus is still on the previous page, and that key must not overwrite ours.
      if (root?.querySelector('[data-focused="true"]')) lastFocus.set(source, getCurrentFocusKey());
    };
  }, [source]);

  // Back goes to Home from other sections; on Home it does nothing (no accidental exits).
  useBackKey(() => {
    if (source) navigate("/");
  });

  return (
    <div ref={rootRef} className="min-h-[calc(100vh/var(--ui-zoom,1))] bg-ink-950 pb-16 text-white">
      <ErrorBoundary label="Couldn't load this page" resetKeys={[source]} className="pt-28">
        <Suspense
          fallback={
            <>
              <HeroSkeleton />
              <MovieRowSkeleton />
            </>
          }
        >
          <Rows source={source} onSelect={openMovie} />
        </Suspense>
      </ErrorBoundary>
    </div>
  );
}

// Each row loads on its own.
function Rows({ source, onSelect }) {
  const { hero, rows } = use(getHome(source));
  return (
    <>
      <Hero movie={hero} onSelect={onSelect} />
      <div className="relative z-10 -mt-12 space-y-4">
        {rows.map((row) => (
          <ErrorBoundary key={row.id} label={`Couldn't load “${row.title}”`}>
            <Suspense fallback={<MovieRowSkeleton title={row.title} />}>
              <MovieRow rowId={row.id} title={row.title} onSelect={onSelect} />
            </Suspense>
          </ErrorBoundary>
        ))}
      </div>
    </>
  );
}
