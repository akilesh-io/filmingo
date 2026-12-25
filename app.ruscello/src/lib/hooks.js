// Small hooks shared by the pages: the movie drawer, search suggestions, loading when near
// the screen, and dragging rows with a mouse.
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { useEffect, useState } from "react";
import { searchMovies } from "@/lib/api";
import { getCurrentFocusKey } from "@/lib/tv";

// A movie's details open in a drawer over the current page, with `?movie=<id>` added to the
// page's URL: Back (the browser's too) closes it, and coming back from the player reopens it.
const MOVIE_PARAM = "movie";

// Opens a movie's drawer, remembering what had focus so closing can put it back.
export function useOpenMovie() {
  const [searchParams, setSearchParams] = useSearchParams();
  return (movie) => {
    const next = new URLSearchParams(searchParams);
    next.set(MOVIE_PARAM, movie.id);
    setSearchParams(next, { state: { openedDrawer: true, returnFocus: getCurrentFocusKey() } });
  };
}

// For the drawer itself: show another movie in it (More like this), or close it.
export function useMovieDrawer() {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();

  const showMovie = (movie) => {
    const next = new URLSearchParams(searchParams);
    next.set(MOVIE_PARAM, movie.id);
    setSearchParams(next, { replace: true, state: location.state });
  };

  const close = () => {
    // Opened in the app: step back, so history doesn't fill with open and closed drawers.
    if (location.state?.openedDrawer) return navigate(-1);
    const next = new URLSearchParams(searchParams);
    next.delete(MOVIE_PARAM);
    setSearchParams(next, { replace: true });
  };

  return { movieId: searchParams.get(MOVIE_PARAM), returnFocus: location.state?.returnFocus, showMovie, close };
}

const MIN_LETTERS = 2;
const TYPING_PAUSE_MS = 300; // search once typing pauses, not on every letter
const MAX_SUGGESTIONS = 6;

// The movies matching what's typed in the top bar's search box, looked up once typing
// pauses. { status: "idle" | "loading" | "done" | "failed", movies }
export function useSearchSuggestions(text) {
  const query = text.trim();
  const [result, setResult] = useState({ query: "", status: "idle", movies: [] });

  useEffect(() => {
    if (query.length < MIN_LETTERS) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const { items } = await searchMovies({ q: query }, 1);
        if (!cancelled) setResult({ query, status: "done", movies: items.slice(0, MAX_SUGGESTIONS) });
      } catch {
        if (!cancelled) setResult({ query, status: "failed", movies: [] });
      }
    }, TYPING_PAUSE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  if (query.length < MIN_LETTERS) return { status: "idle", movies: [] };
  // Still typing, or the answer for this text hasn't come yet.
  if (result.query !== query) return { status: "loading", movies: [] };
  return result;
}

// Whether the element in `ref` has come within `distance` of the screen (a CSS length, or a
// percentage of the screen's height, e.g. "100%" for one screen). Once true, it stays true.
export function useNearScreen(ref, distance) {
  const [near, setNear] = useState(false);

  useEffect(() => {
    if (near || !ref.current) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setNear(true);
      },
      { rootMargin: `${distance} 0px ${distance} 0px` }
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [near, ref, distance]);

  return near;
}

// Past this many pixels a press becomes a drag, so a slightly shaky click still opens the card.
const DRAG_THRESHOLD_PX = 5;

// Click and drag a horizontal row with the mouse to slide it (desktop and laptop). Touch
// screens already swipe rows natively, so only a real mouse is handled. A drag doesn't open
// the card it started on, and while dragging, other cards don't grow or preview.
export function useDragToScroll(rowRef) {
  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;

    let press = null; // { pointerId, startX, startScroll, dragging }

    const onPointerDown = (e) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      press = { pointerId: e.pointerId, startX: e.clientX, startScroll: row.scrollLeft, dragging: false };
    };

    const onPointerMove = (e) => {
      if (!press || e.pointerId !== press.pointerId) return;
      const moved = e.clientX - press.startX;
      if (!press.dragging) {
        if (Math.abs(moved) < DRAG_THRESHOLD_PX) return;
        press.dragging = true;
        // Every pointer event now goes to the row: no card under the mouse grows or previews.
        row.setPointerCapture(e.pointerId);
        row.dataset.dragging = "true";
      }
      row.scrollLeft = press.startScroll - moved;
    };

    const onPointerUp = () => {
      if (!press) return;
      if (press.dragging) {
        delete row.dataset.dragging;
        // The click that ends a drag isn't a click on a card.
        window.addEventListener("click", stopClick, { capture: true, once: true });
        setTimeout(() => window.removeEventListener("click", stopClick, { capture: true }));
      }
      press = null;
    };

    const stopClick = (e) => {
      e.preventDefault();
      e.stopPropagation();
    };

    // The browser's own drag of a card's image would take over the mouse.
    const stopImageDrag = (e) => e.preventDefault();

    row.addEventListener("pointerdown", onPointerDown);
    row.addEventListener("pointermove", onPointerMove);
    row.addEventListener("pointerup", onPointerUp);
    row.addEventListener("pointercancel", onPointerUp);
    row.addEventListener("dragstart", stopImageDrag);
    return () => {
      row.removeEventListener("pointerdown", onPointerDown);
      row.removeEventListener("pointermove", onPointerMove);
      row.removeEventListener("pointerup", onPointerUp);
      row.removeEventListener("pointercancel", onPointerUp);
      row.removeEventListener("dragstart", stopImageDrag);
      window.removeEventListener("click", stopClick, { capture: true });
    };
  }, [rowRef]);
}
