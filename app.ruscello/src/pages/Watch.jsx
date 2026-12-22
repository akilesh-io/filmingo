import { Suspense, use } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { ArrowLeftIcon } from "@primer/octicons-react";
import { getMovie, getMyState, mediaUrl, saveProgress } from "@/api/catalog";
import ErrorBoundary from "@/components/ErrorBoundary";
import Player from "@/components/Player";
import { pickDownload } from "@/lib/playback";
import TvButton from "@/tv/TvButton";
import useBackKey from "@/tv/useBackKey";

// /watch/:id?dl=<downloadId>: stream a movie's torrent. Without `dl` (or if it's unknown)
// the best version this device can play is picked. Resumes from saved progress.
export default function Watch() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const goBack = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate(`/movie/${id}`));
  // Back (unless the player used it to leave full screen) returns to the movie.
  useBackKey(goBack);

  return (
    <div className="fixed inset-0 bg-black text-white">
      <ErrorBoundary label="Couldn't load this movie" resetKeys={[id]} className="pt-24">
        <Suspense fallback={<p className="p-12 text-muted/80">Loading…</p>}>
          <WatchMovie id={id} downloadId={searchParams.get("dl")} />
        </Suspense>
      </ErrorBoundary>
      <TvButton
        focusKey="WATCH_BACK"
        aria-label="Back"
        className="fixed left-4 top-5 z-50 inline-flex items-center gap-1 rounded-full bg-black/50 p-3 hover:bg-ink-700"
        onClick={goBack}
      >
        <ArrowLeftIcon size={24} />
      </TvButton>
    </div>
  );
}

function WatchMovie({ id, downloadId }) {
  const movie = use(getMovie(id));
  const { progress } = use(getMyState(id));
  const download = movie.downloads.find((d) => d.id === downloadId && d.stream) ?? pickDownload(movie.downloads);
  if (!download) {
    return <p className="p-24 text-xl text-muted">There's no version of {movie.title} this device can play.</p>;
  }

  const save = (position, duration) =>
    saveProgress(movie.id, { position, duration, downloadId: download.id }).catch(() => {
      // Losing one progress update is harmless; the next one retries.
    });

  return (
    <Player
      key={download.id}
      src={mediaUrl(download.stream)}
      statusPath={download.stream.replace(/\/stream$/, "/status")}
      title={`${movie.title} (${download.quality})`}
      startAt={progress?.position ?? 0}
      onProgress={save}
    />
  );
}
