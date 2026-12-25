// Movie cards and the rows they sit in, with the hover extras (stills preview, My list).
import { use, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { CheckIcon, PlusIcon } from "@primer/octicons-react";
import { Rating, Skeleton } from "@/components/ui";
import { getRow, mediaUrl, addToList, getMyState, removeFromList, getMovie } from "@/lib/api";
import { useDragToScroll } from "@/lib/hooks";
import { episodeLabel } from "@/lib/playback";
import { useSetting } from "@/lib/settings";
import { FocusContext, useTvFocusable } from "@/lib/tv";

// Movie card heights per "cardStyle" setting (the width follows each card's image).
const CARD_HEIGHTS = {
  landscape: "h-36 md:h-40 2xl:h-48",
  poster: "h-56 md:h-64 2xl:h-80",
};
// Grid columns one card wide at those heights (2:3 posters, 16:9 landscape).
const CARD_COLUMNS = {
  landscape:
    "grid-cols-[repeat(auto-fill,16rem)] md:grid-cols-[repeat(auto-fill,calc(10rem*16/9))] 2xl:grid-cols-[repeat(auto-fill,calc(12rem*16/9))]",
  poster:
    "grid-cols-[repeat(auto-fill,calc(14rem*2/3))] md:grid-cols-[repeat(auto-fill,calc(16rem*2/3))] 2xl:grid-cols-[repeat(auto-fill,calc(20rem*2/3))]",
};

// A titled, horizontally scrolling row of movie cards (landscape, or posters as a fallback). The row is a focus container:
// moving up or down into it lands on the card nearest the one focus came from (lib/tv.js).
// Empty rows render nothing (and register no focus container).
export function MovieRowView(props) {
  return props.movies.length ? <RowContent {...props} /> : null;
}

function RowContent({ rowKey, title, movies, onSelect }) {
  const { ref, focusKey } = useTvFocusable({ focusKey: `ROW_${rowKey}`, saveLastFocusedChild: true });
  useDragToScroll(ref);

  return (
    <section className="space-y-1">
      <h2 className="px-6 text-xl font-semibold text-white md:px-12">{title}</h2>
      <FocusContext.Provider value={focusKey}>
        {/* `relative` makes this the cards' offset parent, so navigation accounts for its scroll.
            py-6: room for a card growing 10% on hover or focus, with its focus ring; scroll-px keeps
            that room at the sides when a card is scrolled into view. A mouse can drag it sideways. */}
        <div ref={ref} className="no-scrollbar relative flex scroll-px-6 gap-3 overflow-x-auto px-6 py-6 select-none data-[dragging=true]:cursor-grabbing md:scroll-px-12 md:px-12">
          {movies.map((movie) => (
            <MovieCard
              key={movie.id}
              movie={movie}
              focusKey={`CARD_${rowKey}_${movie.id}`}
              onSelect={onSelect}
            />
          ))}
        </div>
      </FocusContext.Provider>
    </section>
  );
}

// Wrapping lines of cards (search results), centred: columns one card wide, so the lines and
// every batch below line up. Every card takes the setting's shape (`oneShape`): a movie
// without that picture shows its other one cropped to fit.
export function MovieGrid({ focusKey: key, movies, onSelect }) {
  const { ref, focusKey } = useTvFocusable({ focusKey: key, saveLastFocusedChild: true });
  const cardStyle = useSetting("cardStyle");
  return (
    <FocusContext.Provider value={focusKey}>
      <div ref={ref} className={`grid justify-center justify-items-center gap-4 py-2 ${CARD_COLUMNS[cardStyle]}`}>
        {movies.map((movie) => (
          <MovieCard key={movie.id} movie={movie} focusKey={`${key}_${movie.id}`} onSelect={onSelect} oneShape />
        ))}
      </div>
    </FocusContext.Provider>
  );
}

export function MovieGridSkeleton() {
  const cardStyle = useSetting("cardStyle");
  const shape = cardStyle === "poster" ? "aspect-[2/3]" : "aspect-video";
  return (
    <div aria-busy="true" className={`grid justify-center gap-4 py-2 ${CARD_COLUMNS[cardStyle]}`}>
      {Array.from({ length: 12 }, (_, i) => (
        <Skeleton key={i} className={`${CARD_HEIGHTS[cardStyle]} ${shape} rounded-md`} />
      ))}
    </div>
  );
}

// A home row, filled from GET /api/v1/rows/:rowId. Suspends while loading.
export function MovieRow({ rowId, ...props }) {
  const { items } = use(getRow(rowId));
  return <MovieRowView rowKey={rowId} movies={items} {...props} />;
}

export function MovieRowSkeleton({ title }) {
  const cardStyle = useSetting("cardStyle");
  const shape = cardStyle === "poster" ? "aspect-[2/3]" : "aspect-video";
  return (
    <section className="space-y-1" aria-busy="true">
      <h2 className="px-6 text-xl font-semibold text-white/60 md:px-12">{title}</h2>
      <div className="flex gap-3 overflow-hidden px-6 py-6 md:px-12">
        {Array.from({ length: 10 }, (_, i) => (
          <div key={i} className={`${CARD_HEIGHTS[cardStyle]} ${shape} shrink-0 animate-pulse rounded-md bg-ink-800`} />
        ))}
      </div>
    </section>
  );
}

// Keep the focused card's row near the middle of the screen while moving through rows.
const CARD_SCROLL = { block: "center", inline: "nearest", behavior: "smooth" };
// How long a card must stay focused (or hovered) before its preview starts loading: just
// enough to skip the cards a held arrow key passes over (it repeats every ~120 ms).
const PREVIEW_DELAY_MS = 150;

// Whether the user is on a remote or keyboard (lib/tv.js). With touch or a mouse a
// card's focus is left over from earlier, so only hover counts.
const usingKeys = () => document.documentElement.dataset.input === "keys";

// Cards are sized by height, and the width follows the image. The "cardStyle" setting picks
// the preferred shape, a 16:9 landscape still or the 2:3 poster, and the height that suits
// it; a movie without that shape uses the other at the same height, so rows stay aligned.
// (CARD_HEIGHTS, above.)
// Landscape card widths at the landscape heights' breakpoints, so `srcset` picks the light still on a
// 1080p TV and the large one on denser screens.
const LANDSCAPE_SIZES = "(min-width: 1536px) 341px, (min-width: 768px) 284px, 256px";

// The images a card can show, best first. Landscape: the sharp still (two sizes), then the
// backdrop (often blurred). Poster: the 2:3 cover. The preferred shape goes first; a failed
// image moves to the next.
function imageChoices(movie, cardStyle) {
  const landscape = [];
  if (movie.thumb) {
    const srcSet = movie.thumbLarge ? `${mediaUrl(movie.thumb)} 350w, ${mediaUrl(movie.thumbLarge)} 1280w` : undefined;
    landscape.push({ src: mediaUrl(movie.thumb), srcSet, landscape: true });
  }
  if (movie.backdrop) landscape.push({ src: mediaUrl(movie.backdrop), landscape: true });
  const poster = movie.poster ? [{ src: mediaUrl(movie.poster), landscape: false }] : [];
  return cardStyle === "poster" ? [...poster, ...landscape] : [...landscape, ...poster];
}

// A movie card. Enter or click opens the movie (`onSelect(movie, focusKey)`).
// Pointed at with a mouse (desktop) or focused with the remote (TV), the card grows and,
// after a moment, plays its stills as a short clip (StillsPreview). A mouse also gets a My
// list button in the corner (ListToggle). Phones have no hover: a tap opens the movie.
export function MovieCard({ movie, focusKey, onSelect, oneShape = false, className = "" }) {
  const select = () => onSelect(movie, focusKey);
  const cardStyle = useSetting("cardStyle");
  // Failed images, counted per style: switching style starts from its first choice again.
  const [failures, setFailures] = useState({ cardStyle, count: 0 });
  const failed = failures.cardStyle === cardStyle ? failures.count : 0;
  const image = imageChoices(movie, cardStyle)[failed];
  const landscape = image && !oneShape ? image.landscape : cardStyle !== "poster";
  // Stills carry no title art, so their title always shows; posters show it when grown.
  const imageHasTitle = image && !image.landscape;

  // Grown: pointed at with a mouse, or focused while on a remote or keyboard. The stills
  // preview starts once it has stayed grown for PREVIEW_DELAY_MS.
  const [grown, setGrown] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [preview, setPreview] = useState(false);
  const timer = useRef(null);
  const active = useRef({ focus: false, hover: false });
  const update = (change) => {
    Object.assign(active.current, change);
    const on = active.current.focus || active.current.hover;
    setGrown(on);
    setHovered(active.current.hover);
    if (on && !timer.current) {
      timer.current = setTimeout(() => setPreview(true), PREVIEW_DELAY_MS);
    } else if (!on) {
      clearTimeout(timer.current);
      timer.current = null;
      setPreview(false);
    }
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  const { ref } = useTvFocusable({
    focusKey,
    onEnterPress: select,
    scrollOptions: CARD_SCROLL,
    onFocus: () => update({ focus: usingKeys() }),
    onBlur: () => update({ focus: false }),
  });

  // The card and its My list button grow together; hover covers both, so moving onto the
  // button keeps the card grown.
  return (
    <div
      onPointerEnter={(e) => e.pointerType === "mouse" && update({ hover: true })}
      onPointerLeave={() => update({ hover: false })}
      className={`relative shrink-0 transition-[scale] duration-300 ${grown ? "z-10 scale-110" : ""} ${className}`}
    >
      <button
        ref={ref}
        type="button"
        onClick={select}
        aria-label={`${movie.title} (${movie.year}), rated ${movie.rating}`}
        className={`grows-on-focus group relative block overflow-hidden rounded-md bg-ink-800 text-left ${CARD_HEIGHTS[cardStyle]} ${
          landscape ? "aspect-video" : "aspect-[2/3]"
        }`}
      >
        {image && (
          <img
            key={image.src}
            src={image.src}
            srcSet={image.srcSet}
            sizes={image.srcSet ? LANDSCAPE_SIZES : undefined}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover"
            onError={() => setFailures({ cardStyle, count: failed + 1 })}
          />
        )}
        {preview && <StillsPreview movie={movie} />}
        {movie.kind === "series" && (
          <span className="absolute left-2 top-2 z-10 rounded-sm bg-ink-950/80 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
            Series
          </span>
        )}

        <div
          className={`absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/90 to-transparent p-2 pt-8 transition-opacity ${
            movie.progress?.duration > 0 ? "pb-3.5" : ""
          } ${
            imageHasTitle && !grown ? "opacity-0" : ""
          }`}
        >
          <p className={`font-semibold text-white ${landscape ? "line-clamp-1 text-sm md:text-base" : "line-clamp-2 text-sm"}`}>
            {movie.title}
          </p>
          <p className="text-xs text-muted">
            {/* Continue watching: the episode a series stopped in. */}
            {movie.progress?.season != null && `${episodeLabel(movie.progress.season, movie.progress.episode)} · `}
            {movie.year} · <Rating value={movie.rating} />
          </p>
        </div>
        {movie.progress?.duration > 0 && (
          // "Continue watching": how far in. Always visible, under the title.
          <div className="absolute inset-x-2 bottom-1 z-20 h-1 rounded bg-white/30">
            <div
              className="h-full rounded bg-accent"
              style={{ width: `${Math.min(100, (movie.progress.position / movie.progress.duration) * 100)}%` }}
            />
          </div>
        )}
      </button>
      {hovered && <ListToggle movie={movie} />}
    </div>
  );
}

// The round My list button in a hovered card's top-right corner (mouse only; the remote
// uses the movie drawer's My list button). Whether the movie is in the list is looked up
// when the card is first hovered (cached for the session, refreshed after any change).
function ListToggle({ movie }) {
  const [inList, setInList] = useState(null); // null until known

  useEffect(() => {
    let cancelled = false;
    getMyState(movie.id)
      .then((state) => !cancelled && setInList(state.inList))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [movie.id]);

  if (inList === null) return null;

  const toggle = async () => {
    // Shown at once; the server's answer (and refreshed home rows) follow.
    setInList(!inList);
    try {
      await (inList ? removeFromList(movie.id) : addToList(movie.id));
      toast.success(inList ? `Removed ${movie.title} from My list` : `Added ${movie.title} to My list`);
    } catch (err) {
      setInList(inList);
      toast.error(`Couldn't update My list: ${err.message}`);
    }
  };

  const label = inList ? "Remove from My list" : "Add to My list";
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={`${label}: ${movie.title}`}
      title={label}
      className="absolute right-2 top-2 z-30 flex h-9 w-9 items-center justify-center rounded-full border border-white/60 bg-ink-950/70 text-white backdrop-blur-sm hover:border-white hover:bg-ink-800"
    >
      {inList ? <CheckIcon size={18} /> : <PlusIcon size={18} />}
    </button>
  );
}

// How long each still shows, and how long one fades into the next.
const FRAME_MS = 1600;
const FADE_MS = 400;

// A quick "clip" of a movie for its card: its stills fading one into the next. Much lighter
// than a video: a few images that load in a moment, where a YouTube trailer took seconds to
// start. Each still shows as soon as it
// has loaded (the first one doesn't wait for the rest); a movie without stills shows nothing.
// The stills: the card's own `stills` when its list carries them (YTS), otherwise the
// movie details' `screenshots` (TMDB; the API fetches those ahead, so they come quickly).
function StillsPreview({ movie }) {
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
