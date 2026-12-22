import { Suspense, use, useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { ArrowLeftIcon, ScreenFullIcon } from "@primer/octicons-react";
import { getMovie, getMyState, mediaUrl, saveProgress } from "@/api/catalog";
import ErrorBoundary from "@/components/ErrorBoundary";
import EmbedPlayer from "@/components/EmbedPlayer";
import Player from "@/components/player/Player";
import { canPlay, pickDownload, streamProgressId } from "@/lib/playback";
import { setFocus } from "@/tv/navigation";
import TvButton from "@/tv/TvButton";
import useBackKey from "@/tv/useBackKey";

// /watch/:id?dl=<downloadId>[&t=<seconds>]: stream a movie's torrent. Without `dl` (or if
// it's unknown) the best version this device can play is picked. `t` starts at that time
// (switching version in the player keeps the position this way).
// /watch/:id?stream=<playerId>: play it online in that embed player (API streaming).
// Both resume from saved progress.
export default function Watch() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const goBack = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate(`/movie/${id}`));
  // Back (unless the player used it to leave full screen) returns to the movie.
  useBackKey(goBack);

  const streamId = searchParams.get("stream");
  if (streamId) {
    return (
      <div className="fixed inset-0 flex flex-col bg-black text-white">
        <ErrorBoundary label="Couldn't load this movie" resetKeys={[id]} className="pt-24">
          <Suspense fallback={<p className="p-12 text-muted/80">Loading…</p>}>
            <WatchOnline id={id} streamId={streamId} onBack={goBack} />
          </Suspense>
        </ErrorBoundary>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-black text-white">
      <ErrorBoundary label="Couldn't load this movie" resetKeys={[id]} className="pt-24">
        <Suspense fallback={<p className="p-12 text-muted/80">Loading…</p>}>
          <WatchMovie id={id} downloadId={searchParams.get("dl")} at={searchParams.get("t")} />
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

// The movie in an embed player, under a slim bar with Back and a button that hands the remote
// to the player. Keys pressed while the player has it never reach the page, so the page
// takes it back when the player reports a pause or the end (or on a click outside it).
function WatchOnline({ id, streamId, onBack }) {
  const movie = use(getMovie(id));
  const { progress } = use(getMyState(id));
  const playerRef = useRef(null);
  const [playerHasRemote, setPlayerHasRemote] = useState(false);
  const stream = movie.streams?.find((s) => s.id === streamId);

  useEffect(() => {
    setFocus("WATCH_BACK");
  }, []);

  const save = (position, duration) =>
    saveProgress(movie.id, { position, duration, downloadId: streamProgressId(stream.id) }).catch(() => {
      // Losing one progress update is harmless; the next one retries.
    });
  const startAt = progress?.downloadId === streamProgressId(streamId) ? progress.position : 0;

  return (
    <>
      <div className="flex h-16 shrink-0 items-center gap-4 bg-ink-950 px-4">
        <TvButton focusKey="WATCH_BACK" aria-label="Back" className="rounded-full p-3 hover:bg-ink-700" onClick={onBack}>
          <ArrowLeftIcon size={24} />
        </TvButton>
        <p className="min-w-0 flex-1 truncate text-lg font-semibold">
          {movie.title} <span className="font-normal text-muted">· {stream ? `Online on ${stream.name}` : "Online"}</span>
        </p>
        {stream && (
          // Kept mounted while the player has the remote (only its label changes), so focus
          // is still on it when the remote comes back.
          <TvButton
            focusKey="WATCH_PLAYER"
            className={`inline-flex items-center gap-2 rounded px-4 py-2 text-sm font-semibold uppercase tracking-wider ${
              playerHasRemote ? "text-muted" : "bg-white/10 hover:bg-white/20"
            }`}
            onClick={() => playerRef.current?.focus()}
          >
            {playerHasRemote ? (
              "Pause the movie to use these buttons"
            ) : (
              <>
                <ScreenFullIcon size={16} /> Player controls
              </>
            )}
          </TvButton>
        )}
      </div>
      <div className="relative flex-1">
        {stream ? (
          <EmbedPlayer key={stream.id} stream={stream} title={movie.title} startAt={startAt} onProgress={save} onRemoteChange={setPlayerHasRemote} playerRef={playerRef} />
        ) : (
          <p className="p-12 text-xl text-muted">{movie.title} isn't available to watch online.</p>
        )}
      </div>
    </>
  );
}

function WatchMovie({ id, downloadId, at }) {
  const navigate = useNavigate();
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

  const startAt = at !== null && Number.isFinite(Number(at)) ? Number(at) : (progress?.position ?? 0);
  const versions = {
    items: movie.downloads.filter(canPlay).map((d) => ({ id: d.id, label: `${d.quality} ${d.kind}` })),
    current: download.id,
    // Replace, not push: Back still leaves the player.
    onSelect: (dl, position) => navigate(`/watch/${movie.id}?dl=${dl}&t=${Math.floor(position)}`, { replace: true }),
  };

  return (
    <Player
      key={download.id}
      src={mediaUrl(download.stream)}
      statusPath={download.stream.replace(/\/stream$/, "/status")}
      subtitlesPath={download.stream.replace(/\/stream$/, "/subtitles")}
      title={`${movie.title} (${download.quality})`}
      startAt={startAt}
      onProgress={save}
      versions={versions}
    />
  );
}
