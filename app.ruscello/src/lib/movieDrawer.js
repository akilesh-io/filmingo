import { useLocation, useNavigate, useSearchParams } from "react-router";
import { getCurrentFocusKey } from "@/tv/navigation";

// A movie's details open in a drawer over the current page, with `?movie=<id>` added to the
// page's URL: Back (the browser's too) closes it, and coming back from the player reopens it.
export const MOVIE_PARAM = "movie";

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
