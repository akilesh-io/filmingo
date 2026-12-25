import { Suspense, use, useEffect, useRef } from "react";
import { useNavigate } from "react-router";
import { InfoIcon } from "@primer/octicons-react";
import { MovieRow, MovieRowSkeleton } from "@/components/MovieCards";
import { ErrorBoundary, TvButton, Rating } from "@/components/ui";
import { getHome, mediaUrl } from "@/lib/api";
import { useOpenMovie, useNearScreen } from "@/lib/hooks";
import { getCurrentFocusKey, setFocus, useBackKey, FocusContext, useTvFocusable } from "@/lib/tv";

// Where focus was when the user left each section, to put it back on return.
const lastFocus = new Map(); // source ("" = home) -> focus key

// A streaming-style catalogue: hero and rows as the server lays them out.
// Home (no `source`) has the personal rows and every source; `source="torrent"` only
// torrent sources; `source="api"` the catalogues an embed player can play (API streaming).
export default function Browse({ source = "" }) {
  const navigate = useNavigate();
  const rootRef = useRef(null);
  const openMovie = useOpenMovie();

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
          <Rows source={source} returnTo={lastFocus.get(source)} onSelect={openMovie} />
        </Suspense>
      </ErrorBoundary>
    </div>
  );
}

// Rows on screen from the start load at once.
const ROWS_LOADED_AT_ONCE = 3;
// The others load as they come within a screen of view, so a page of 40 rows starts with a
// few requests and a few hundred elements, not all of them (TVs have little memory).
const ROW_LOAD_AHEAD = "100%";

// Each row loads on its own. `returnTo`: the card focus was on when the user left; its row
// (and every row above it) loads at once, so focus can go back to it.
function Rows({ source, returnTo, onSelect }) {
  const { hero, rows } = use(getHome(source));
  const returnRow = rows.findIndex((row) => returnTo?.startsWith(`CARD_${row.id}_`));
  const loadedAtOnce = Math.max(ROWS_LOADED_AT_ONCE, returnRow + 1);
  return (
    <>
      <Hero movie={hero} onSelect={onSelect} />
      <div className="relative z-10 -mt-12 space-y-4">
        {rows.map((row, i) => (
          <LazyRow key={row.id} row={row} loadAtOnce={i < loadedAtOnce} onSelect={onSelect} />
        ))}
      </div>
    </>
  );
}

// A row's placeholder (the same size) until it comes near the screen, then the row.
function LazyRow({ row, loadAtOnce, onSelect }) {
  const placeholderRef = useRef(null);
  const near = useNearScreen(placeholderRef, ROW_LOAD_AHEAD);
  if (!loadAtOnce && !near) {
    return (
      <div ref={placeholderRef}>
        <MovieRowSkeleton title={row.title} />
      </div>
    );
  }
  return (
    <ErrorBoundary label={`Couldn't load “${row.title}”`}>
      <Suspense fallback={<MovieRowSkeleton title={row.title} />}>
        <MovieRow rowId={row.id} title={row.title} onSelect={onSelect} />
      </Suspense>
    </ErrorBoundary>
  );
}

const HERO_FOCUS_KEY = "HERO";
const TOP_OF_PAGE = { block: "end", inline: "nearest", behavior: "smooth" };

// Big featured banner for the movie the server picked (GET /api/v1/home `hero`).
function Hero({ movie, onSelect }) {
  return movie ? <HeroBanner movie={movie} onSelect={onSelect} /> : <div className="h-32" />;
}

function HeroBanner({ movie, onSelect }) {
  const { ref, focusKey } = useTvFocusable({ focusKey: HERO_FOCUS_KEY, saveLastFocusedChild: true });

  const facts = [movie.year, movie.kind === "series" ? "Series" : null, movie.genres.slice(0, 2).join(", ")];

  return (
    // At least 60% of the screen (and 24rem); pt-24 keeps the text clear of the nav bar on short screens.
    <section className="relative flex min-h-[max(24rem,calc(60vh/var(--ui-zoom,1)))] items-end pt-24">
      {/* The sharp still; the backdrop (often blurred) if there's none or it fails. */}
      <img
        src={mediaUrl(movie.thumbLarge || movie.backdrop)}
        alt=""
        className="absolute inset-0 h-full w-full object-cover"
        onError={(e) => {
          const fallback = mediaUrl(movie.backdrop);
          if (movie.backdrop && e.currentTarget.src !== fallback) e.currentTarget.src = fallback;
        }}
      />
      <div className="absolute inset-0 bg-gradient-to-r from-ink-950/80 via-ink-950/30 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 h-2/3 bg-gradient-to-t from-ink-950 to-transparent" />

      <div className="relative max-w-xl space-y-3 px-6 pb-16 md:px-12 md:pb-20">
        <h1 className="text-3xl font-bold text-white md:text-5xl short:text-3xl">{movie.title}</h1>
        <p className="flex items-center gap-2 text-sm text-white/70">
          {movie.rating > 0 && <Rating value={movie.rating} className="font-semibold text-white" />}
          <span>{facts.filter(Boolean).join(" · ")}</span>
        </p>
        <p className="line-clamp-2 text-sm text-white/70 md:text-base">{movie.summary}</p>

        <FocusContext.Provider value={focusKey}>
          <div ref={ref} className="flex pt-1">
            <TvButton
              focusKey="HERO_INFO"
              scrollOptions={TOP_OF_PAGE}
              className={heroButton}
              onClick={() => onSelect(movie, "HERO_INFO")}
            >
              <InfoIcon size={16} /> More info
            </TvButton>
          </div>
        </FocusContext.Provider>
      </div>
    </section>
  );
}

const heroButton =
  "inline-flex items-center gap-2 rounded bg-white/15 px-4 py-2 text-sm font-semibold text-white backdrop-blur-sm hover:bg-white/25";

function HeroSkeleton() {
  return <section className="h-[calc(60vh/var(--ui-zoom,1))] min-h-[24rem] animate-pulse bg-ink-900" aria-busy="true" />;
}
