import { use, useEffect } from "react";
import { search } from "@/api/catalog";
import { FocusContext, setFocus } from "@/tv/navigation";
import { SEARCH_FOCUS_KEY } from "./TopBar";
import useTvFocusable from "@/tv/useTvFocusable";
import MovieCard from "./MovieCard";

export const RESULTS_FOCUS_KEY = "SEARCH_RESULTS";

// Poster grid for a search (title, IMDb code, actor or director).
export default function SearchResults({ query, onSelect }) {
  const { items: movies, total } = use(search(query));

  // Nothing to focus in an empty result: hand focus back to the search box.
  useEffect(() => {
    if (!movies.length) setFocus(SEARCH_FOCUS_KEY);
  }, [movies.length]);

  return (
    <section className="space-y-4 px-6 pt-28 md:px-12">
      <h1 className="text-2xl text-neutral-300">
        {total ? `${total} ${total === 1 ? "result" : "results"} for ` : "No results for "}
        <span className="font-semibold text-white">“{query}”</span>
        {total > movies.length && ` (showing the top ${movies.length})`}
      </h1>
      {movies.length > 0 && <ResultsGrid movies={movies} onSelect={onSelect} />}
    </section>
  );
}

function ResultsGrid({ movies, onSelect }) {
  const { ref, focusKey } = useTvFocusable({ focusKey: RESULTS_FOCUS_KEY, saveLastFocusedChild: true });
  return (
      <FocusContext.Provider value={focusKey}>
        <div ref={ref} className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-4 py-2 md:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))]">
          {movies.map((movie) => (
            <MovieCard key={movie.id} movie={movie} focusKey={`SEARCH_${movie.id}`} onSelect={onSelect} />
          ))}
        </div>
      </FocusContext.Provider>
  );
}
