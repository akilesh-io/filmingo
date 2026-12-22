import { Suspense, use, useEffect } from "react";
import { useNavigate, useParams } from "react-router";
import ArrowBack from "@mui/icons-material/ArrowBack";
import { getMovie } from "@/api/catalog";
import ErrorBoundary from "@/components/ErrorBoundary";
import Video from "@/components/video";
import TvButton from "@/tv/TvButton";
import useBackKey from "@/tv/useBackKey";

// Full-screen player for a movie: /watch/:id. Plays the movie's trailer for now, since the
// catalogue has no streamable sources yet (torrents can't play in the browser).
export default function Watch() {
  const { id } = useParams();
  const navigate = useNavigate();
  const goBack = () => (history.state?.idx > 0 ? navigate(-1) : navigate(`/movie/${id}`));

  // Back (when the player hasn't used it to leave fullscreen) returns to where we came from.
  useBackKey(goBack);

  // Space toggles playback; don't let it scroll the page too.
  useEffect(() => {
    const preventSpaceScroll = (e) => {
      if (e.code === "Space" && !(e.target instanceof HTMLInputElement)) e.preventDefault();
    };
    window.addEventListener("keydown", preventSpaceScroll);
    return () => window.removeEventListener("keydown", preventSpaceScroll);
  }, []);

  return (
    <div className="flex min-h-screen items-center justify-center bg-black text-white">
      <TvButton
        focusKey="WATCH_BACK"
        aria-label="Back"
        className="fixed left-4 top-4 z-50 inline-flex items-center gap-1 rounded-lg bg-neutral-800/80 p-2.5 text-sm font-medium hover:bg-neutral-700"
        onClick={goBack}
      >
        <ArrowBack fontSize="small" /> Back
      </TvButton>
      <ErrorBoundary label="Couldn't load this movie" resetKeys={[id]}>
        <Suspense fallback={<p className="text-neutral-400">Loading…</p>}>
          <Player id={id} />
        </Suspense>
      </ErrorBoundary>
    </div>
  );
}

function Player({ id }) {
  const movie = use(getMovie(id));
  if (!movie.trailer) return <p className="text-neutral-400">Nothing to play for {movie.title} yet.</p>;
  return (
    <div className="w-full">
      <h1 className="sr-only">{movie.title} (trailer)</h1>
      <Video src={movie.trailer.url} autoPlay />
    </div>
  );
}
