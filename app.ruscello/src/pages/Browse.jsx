import { Suspense, use, useEffect, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { getHome } from "@/api/catalog";
import ErrorBoundary from "@/components/ErrorBoundary";
import Hero, { HERO_FOCUS_KEY, HeroSkeleton as RowsSkeleton } from "@/components/browse/Hero";
import MovieRow, { MovieRowSkeleton } from "@/components/browse/MovieRow";
import SearchResults, { RESULTS_FOCUS_KEY } from "@/components/browse/SearchResults";
import TopBar from "@/components/browse/TopBar";
import { getCurrentFocusKey, setFocus } from "@/tv/navigation";
import useBackKey from "@/tv/useBackKey";

// Where focus was when the user left each view (home rows, or a search), to put it back on
// return: from a movie, the player, or Back out of search results.
const lastFocus = new Map(); // query ("" = home) -> focus key

export default function Browse() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get("q") ?? "";
  const rootRef = useRef(null);

  const search = (q) => setSearchParams(q ? { q } : {});
  const openMovie = (movie) => navigate(`/movie/${movie.id}`);

  // Restore focus after coming back, else start on the hero or the results. (setFocus on a
  // key that hasn't mounted yet is applied when it mounts.) On the way out, remember it.
  useEffect(() => {
    setFocus(lastFocus.get(query) ?? (query ? RESULTS_FOCUS_KEY : HERO_FOCUS_KEY));
    const root = rootRef.current;
    return () => {
      // Only if focus is on something of ours: StrictMode's simulated unmount runs this while
      // focus is still on the previous page, and that key must not overwrite ours.
      if (root?.querySelector('[data-focused="true"]')) lastFocus.set(query, getCurrentFocusKey());
    };
  }, [query]);

  // Back leaves search results; on the home rows it does nothing (no accidental exits).
  useBackKey(() => {
    if (query) search("");
  });

  return (
    <div ref={rootRef} className="min-h-screen bg-neutral-950 pb-16 text-white">
      <TopBar query={query} onSearch={search} />

      {query ? (
        <ErrorBoundary label="Search failed" resetKeys={[query]}>
          <Suspense fallback={<div className="pt-28"><MovieRowSkeleton title={`Searching for “${query}”…`} /></div>}>
            <SearchResults query={query} onSelect={openMovie} />
          </Suspense>
        </ErrorBoundary>
      ) : (
        <ErrorBoundary label="Couldn't load the home screen">
          <Suspense
            fallback={
              <>
                <RowsSkeleton />
                <MovieRowSkeleton />
              </>
            }
          >
            <Home onSelect={openMovie} />
          </Suspense>
        </ErrorBoundary>
      )}
    </div>
  );
}

// The home screen: hero and rows as the server lays them out; each row loads on its own.
function Home({ onSelect }) {
  const { hero, rows } = use(getHome());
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
