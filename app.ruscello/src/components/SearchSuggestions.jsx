import { SearchIcon } from "@primer/octicons-react";
import { mediaUrl } from "@/api/catalog";
import Rating from "@/components/Rating";

// The drop-down under the search box: matching movies (poster, title, year, rating), then
// "See all results". `highlighted` is the row picked with the arrow keys: 0..movies.length-1
// for a movie, movies.length for "See all results", -1 for none.
export default function SearchSuggestions({ id, query, status, movies, highlighted, onPick, onSeeAll }) {
  // The input keeps focus while a row is pressed, so the drop-down doesn't close first.
  const keepFocus = (e) => e.preventDefault();

  return (
    <div
      id={id}
      role="listbox"
      aria-label="Suggested movies"
      className="absolute inset-x-0 top-full z-50 mt-1.5 overflow-hidden rounded border border-white/10 bg-ink-900/95 py-1 shadow-2xl shadow-black/60 backdrop-blur"
    >
      {status === "loading" && <p className="px-4 py-3 text-sm text-muted">Searching…</p>}
      {status === "failed" && <p className="px-4 py-3 text-sm text-danger-soft">Couldn't search right now.</p>}
      {status === "done" && movies.length === 0 && <p className="px-4 py-3 text-sm text-muted">No movies found.</p>}

      {movies.map((movie, i) => (
        <button
          key={movie.id}
          id={`${id}-${i}`}
          type="button"
          role="option"
          aria-selected={highlighted === i}
          onMouseDown={keepFocus}
          onClick={() => onPick(movie)}
          className={`flex w-full items-center gap-3 px-3 py-1.5 text-left hover:bg-white/10 ${highlighted === i ? "bg-white/10" : ""}`}
        >
          {movie.poster ? (
            <img src={mediaUrl(movie.poster)} alt="" loading="lazy" className="h-12 w-8 shrink-0 rounded-sm bg-ink-800 object-cover" />
          ) : (
            <span className="h-12 w-8 shrink-0 rounded-sm bg-ink-800" />
          )}
          <span className="min-w-0">
            <span className="line-clamp-2 text-sm font-semibold leading-snug text-white">{movie.title}</span>
            <span className="mt-0.5 block text-xs text-muted">
              {movie.year}
              {movie.rating > 0 && (
                <>
                  {" · "}
                  <Rating value={movie.rating} />
                </>
              )}
            </span>
          </span>
        </button>
      ))}

      {status === "done" && movies.length > 0 && (
        <button
          id={`${id}-${movies.length}`}
          type="button"
          role="option"
          aria-selected={highlighted === movies.length}
          onMouseDown={keepFocus}
          onClick={onSeeAll}
          className={`mt-1 flex w-full items-center gap-2 border-t border-white/10 px-3 py-2.5 text-left text-sm text-white hover:bg-white/10 ${
            highlighted === movies.length ? "bg-white/10" : ""
          }`}
        >
          <SearchIcon size={16} className="shrink-0 text-muted" />
          <span className="truncate">See all results for “{query}”</span>
        </button>
      )}
    </div>
  );
}
