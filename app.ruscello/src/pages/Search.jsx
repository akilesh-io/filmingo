import { Suspense, use, useEffect, useEffectEvent, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { XIcon, CheckIcon, TriangleDownIcon } from "@primer/octicons-react";
import { MovieCard, MovieRowSkeleton } from "@/components/MovieCards";
import { ErrorBoundary, primaryButton, TvButton, Rating } from "@/components/ui";
import { getSearchOptions, searchMovies } from "@/lib/api";
import { useOpenMovie, useNearScreen } from "@/lib/hooks";
import { FocusContext, setFocus, useBackKey, useTvFocusable, getRemoteAction } from "@/lib/tv";

const FILTERS_FOCUS_KEY = "SEARCH_FILTERS";
const FILTER_NAMES = ["genre", "quality", "rating", "year", "language", "sort"];
const SORT_LABELS = { popular: "Most downloaded", latest: "Latest", liked: "Most liked", rating: "Top rated", year: "Release year" };
const languageName = (code) => {
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code);
  } catch {
    return code;
  }
};

// Advanced search over every source: text (in the top bar) plus genre, quality, rating,
// year, language and sort. All of it lives in the URL (/search?q=&genre=...), so Back and
// links restore a search.
export default function Search() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = Object.fromEntries(["q", ...FILTER_NAMES].map((k) => [k, searchParams.get(k) ?? ""]));
  const key = new URLSearchParams(Object.entries(filters).filter(([, v]) => v)).toString();

  useBackKey(() => navigate("/"));
  useEffect(() => {
    setFocus(FILTERS_FOCUS_KEY);
  }, []);

  const setFilter = (name, value) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(name, value);
    else next.delete(name);
    setSearchParams(next, { replace: true });
  };

  return (
    <div className="min-h-[calc(100vh/var(--ui-zoom,1))] space-y-6 bg-ink-950 px-6 pb-16 pt-28 text-white md:px-12">
      <h1 className="text-3xl font-bold">
        Advanced search
        {filters.q && <span className="font-normal text-muted/80"> for “{filters.q}”</span>}
      </h1>

      <ErrorBoundary label="Couldn't load the filters">
        <Suspense fallback={<div className="h-11 w-2/3 animate-pulse rounded-md bg-ink-800" />}>
          <Filters filters={filters} onChange={setFilter} onClear={() => setSearchParams(filters.q ? { q: filters.q } : {}, { replace: true })} />
        </Suspense>
      </ErrorBoundary>

      <ErrorBoundary label="Search failed" resetKeys={[key]}>
        <Suspense fallback={<MovieRowSkeleton title="Searching…" />}>
          {/* Keyed by the search: new filters start again from the first batch. */}
          <Results key={key} filters={filters} />
        </Suspense>
      </ErrorBoundary>
    </div>
  );
}

function Filters({ filters, onChange, onClear }) {
  const options = use(getSearchOptions());
  const { ref, focusKey } = useTvFocusable({ focusKey: FILTERS_FOCUS_KEY, saveLastFocusedChild: true });
  const [open, setOpen] = useState(null);
  const any = { value: "", label: "Any" };
  const thisYear = new Date().getFullYear();

  const selects = [
    { name: "genre", label: "Genre", options: [any, ...options.genres.map((g) => ({ value: g, label: g }))] },
    { name: "quality", label: "Quality", options: [any, ...options.qualities.map((q) => ({ value: q, label: q.replace(".x265", " HEVC") }))] },
    options.minRating && {
      name: "rating",
      label: "Rating",
      options: [any, ...[9, 8, 7, 6, 5, 4, 3, 2, 1].map((r) => ({ value: String(r), label: <Rating value={`${r}+`} /> }))],
    },
    options.year && {
      name: "year",
      label: "Year",
      options: [any, ...Array.from({ length: thisYear - 1949 }, (_, i) => String(thisYear - i)).map((y) => ({ value: y, label: y }))],
    },
    {
      name: "language",
      label: "Language",
      options: [any, ...options.languages.map((l) => ({ value: l, label: languageName(l) })).sort((a, b) => a.label.localeCompare(b.label))],
    },
    { name: "sort", label: "Sort by", options: options.sorts.map((s) => ({ value: s === "popular" ? "" : s, label: SORT_LABELS[s] ?? s })) },
  ].filter(Boolean);

  const active = FILTER_NAMES.some((n) => filters[n]);

  return (
    <FocusContext.Provider value={focusKey}>
      <div ref={ref} className="flex flex-wrap items-center gap-3">
        {selects.map((s) => (
          <FilterSelect
            key={s.name}
            {...s}
            value={filters[s.name]}
            open={open === s.name}
            onOpen={() => setOpen(s.name)}
            onClose={() => setOpen(null)}
            onChange={(v) => onChange(s.name, v)}
          />
        ))}
        {active && (
          <TvButton focusKey="FILTER_CLEAR" className="inline-flex items-center gap-2 rounded-md px-4 py-2.5 text-muted hover:text-white" onClick={onClear}>
            <XIcon size={16} /> Clear filters
          </TvButton>
        )}
      </div>
    </FocusContext.Provider>
  );
}

// Results come in batches; the next one loads as the end of the results nears the screen
// (infinite scroll, for the mouse, touch and the remote alike).
function Results({ filters }) {
  const [batches, setBatches] = useState(1);
  const openMovie = useOpenMovie();
  return (
    <div className="space-y-6">
      {Array.from({ length: batches }, (_, i) => (
        <Suspense key={i} fallback={<MovieRowSkeleton title="Loading more…" />}>
          <Batch filters={filters} page={i + 1} last={i + 1 === batches} onMore={() => setBatches((count) => count + 1)} onSelect={openMovie} />
        </Suspense>
      ))}
    </div>
  );
}

function Batch({ filters, page, last, onMore, onSelect }) {
  const { items, total, hasMore } = use(searchMovies(filters, page));
  const { state } = useLocation();
  const gridKey = `RESULTS_${page}`;

  // Arriving from the top bar's search: go straight to the results.
  useEffect(() => {
    if (page === 1 && state?.focusResults && items.length) setFocus(gridKey);
  }, [page, state, items.length, gridKey]);

  return (
    <section className="space-y-4">
      {page === 1 && (
        <p className="text-lg text-muted">
          {total != null
            ? `${total.toLocaleString()} ${total === 1 ? "movie" : "movies"}`
            : items.length
              ? "Matches from the first movies searched"
              : "No matches in the first movies searched"}
        </p>
      )}
      {page > 1 && !items.length && <p className="text-muted/80">No matches in this batch.</p>}
      {items.length > 0 && <Grid focusKey={gridKey} movies={items} onSelect={onSelect} />}
      {/* An empty batch (filters checked page by page) doesn't load the next by itself, so
          a rare match can't set off search after search: the button asks first. */}
      {last && hasMore && items.length > 0 && <LoadWhenNear onNear={onMore} />}
      {last && hasMore && !items.length && (
        <TvButton focusKey={`MORE_${page}`} className={primaryButton} onClick={onMore}>
          Search further
        </TvButton>
      )}
    </section>
  );
}

// How far below the screen the end of the results starts loading the next batch.
const LOAD_AHEAD = "600px";

// An invisible marker after the results: calls `onNear` once when it comes within
// LOAD_AHEAD of the screen.
function LoadWhenNear({ onNear }) {
  const markerRef = useRef(null);
  const near = useNearScreen(markerRef, LOAD_AHEAD);
  const loadNext = useEffectEvent(onNear);
  useEffect(() => {
    if (near) loadNext();
  }, [near]);
  return <div ref={markerRef} aria-hidden="true" className="h-px" />;
}

function Grid({ focusKey: key, movies, onSelect }) {
  const { ref, focusKey } = useTvFocusable({ focusKey: key, saveLastFocusedChild: true });
  return (
    <FocusContext.Provider value={focusKey}>
      {/* Wrapping rows of equal-height cards: landscape and poster fallbacks mix cleanly. */}
      <div ref={ref} className="flex flex-wrap gap-4 py-2">
        {movies.map((movie) => (
          <MovieCard key={movie.id} movie={movie} focusKey={`${key}_${movie.id}`} onSelect={onSelect} />
        ))}
      </div>
    </FocusContext.Provider>
  );
}

// A filter for remotes: a button showing the current value; Enter opens a dialog of options
// (a focus boundary, so arrows stay inside). Picking one, or Back, closes it and returns
// focus to the button. `options`: [{ value, label }]; "" is "Any".
function FilterSelect({ name, label, value, options, open, onOpen, onClose, onChange }) {
  const buttonKey = `FILTER_${name}`;
  const current = options.find((o) => o.value === value) ?? options[0];
  const close = () => {
    onClose();
    setFocus(buttonKey);
  };

  return (
    <>
      <TvButton
        focusKey={buttonKey}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`inline-flex items-center gap-2 rounded-md px-4 py-2.5 text-base ${
          value ? "bg-accent font-semibold text-white" : "bg-ink-800 text-white/85 hover:bg-ink-700"
        }`}
        onClick={onOpen}
      >
        <span className={value ? "text-white/75" : "text-muted/80"}>{label}:</span> {current.label}
        <TriangleDownIcon size={16} />
      </TvButton>
      {open && (
        <OptionsDialog
          name={name}
          label={label}
          value={value}
          options={options}
          onPick={(v) => {
            onChange(v);
            close();
          }}
          onClose={close}
        />
      )}
    </>
  );
}

function OptionsDialog({ name, label, value, options, onPick, onClose }) {
  const { ref, focusKey } = useTvFocusable({ focusKey: `DIALOG_${name}`, isFocusBoundary: true });
  const optionKey = (v) => `OPTION_${name}_${v || "any"}`;

  const focusSelected = useEffectEvent(() => setFocus(optionKey(value)));
  // Back closes the dialog (before the page's own Back handler, which skips handled keys).
  const onKey = useEffectEvent((e) => {
    if (getRemoteAction(e) !== "back") return;
    e.preventDefault();
    onClose();
  });
  useEffect(() => {
    focusSelected();
    const listener = (e) => onKey(e);
    window.addEventListener("keydown", listener, true);
    return () => window.removeEventListener("keydown", listener, true);
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-8" role="dialog" aria-modal="true" aria-label={label}>
      <div className="flex max-h-[calc(85vh/var(--ui-zoom,1))] w-full max-w-4xl flex-col rounded-xl border border-white/10 bg-ink-900 p-6 shadow-2xl">
        <h2 className="pb-4 text-2xl font-semibold text-white">{label}</h2>
        <FocusContext.Provider value={focusKey}>
          {/* `relative` makes this the options' offset parent, so navigation accounts for its scroll. */}
          <div ref={ref} className="relative grid grid-cols-2 gap-2 overflow-y-auto p-2 sm:grid-cols-3 lg:grid-cols-4">
            {options.map((o) => (
              <TvButton
                key={o.value || "any"}
                focusKey={optionKey(o.value)}
                className={`flex items-center justify-between gap-2 rounded-md px-4 py-3 text-left text-base ${
                  o.value === value ? "bg-accent font-semibold text-white" : "bg-ink-800 text-white/85 hover:bg-ink-700"
                }`}
                onClick={() => onPick(o.value)}
              >
                {o.label}
                {o.value === value && <CheckIcon size={16} />}
              </TvButton>
            ))}
          </div>
        </FocusContext.Provider>
      </div>
    </div>
  );
}
