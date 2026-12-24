import { Suspense, use, useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { ArrowLeftIcon } from "@primer/octicons-react";
import { getMovie, getMyState, mediaUrl, saveProgress } from "@/api/catalog";
import ErrorBoundary from "@/components/ErrorBoundary";
import EmbedPlayer from "@/components/EmbedPlayer";
import Player from "@/components/player/Player";
import UpNextCard from "@/components/player/UpNextCard";
import { canPlay, pickDownload, streamProgressId } from "@/lib/playback";
import { useUpNext } from "@/lib/upNext";
import { setFocus } from "@/tv/navigation";
import TvButton from "@/tv/TvButton";
import useBackKey from "@/tv/useBackKey";
import useTvFocusable from "@/tv/useTvFocusable";

// /watch/:id?dl=<downloadId>[&t=<seconds>]: stream a movie's torrent. Without `dl` (or if
// it's unknown) the best version this device can play is picked. `t` starts at that time
// (switching version in the player keeps the position this way). When a version turns out
// not to play here (e.g. 4K HEVC in MKV on a desktop browser), the next one starts instead:
// `skip` lists the versions that failed, `switched` the quality that did (for a notice).
// /watch/:id?stream=<playerId>: play it online in that embed player (API streaming).
// Both resume from saved progress.
export default function Watch() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const goBack = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate(`/?movie=${encodeURIComponent(id)}`));
  // Back (unless the player used it to leave full screen) returns to the movie.
  useBackKey(goBack);

  const streamId = searchParams.get("stream");
  if (streamId) {
    return (
      <div className="fixed inset-0 bg-black text-white">
        <ErrorBoundary label="Couldn't load this movie" resetKeys={[id]} className="pt-24">
          <Suspense fallback={<p className="p-12 text-muted/80">Loading…</p>}>
            <WatchOnline key={id} id={id} streamId={streamId} onBack={goBack} />
          </Suspense>
        </ErrorBoundary>
      </div>
    );
  }

  // The player has its own Back, in its controls. This one is for when there's no player:
  // while loading, on an error, or when no version can play here.
  const pageBack = <PageBackButton onBack={goBack} />;
  return (
    <div className="fixed inset-0 bg-black text-white">
      <ErrorBoundary label="Couldn't load this movie" resetKeys={[id]} className="pt-24" actions={pageBack}>
        <Suspense
          fallback={
            <>
              {pageBack}
              <p className="p-24 text-muted/80">Loading…</p>
            </>
          }
        >
          <WatchMovie
            key={id}
            id={id}
            downloadId={searchParams.get("dl")}
            at={searchParams.get("t")}
            skip={searchParams.get("skip")?.split(",").filter(Boolean) ?? []}
            switchedFrom={searchParams.get("switched")}
            onBack={goBack}
          />
        </Suspense>
      </ErrorBoundary>
    </div>
  );
}

function PageBackButton({ onBack }) {
  return (
    <TvButton
      focusKey="WATCH_BACK"
      aria-label="Back"
      className="round-focus fixed left-4 top-5 z-50 rounded-full bg-black/50 p-3 hover:bg-ink-700"
      onClick={onBack}
    >
      <ArrowLeftIcon size={24} />
    </TvButton>
  );
}

// The movie in an embed player, full screen, with only a Back button over its top-left
// corner. Down or Right on Back hands the remote to the player; keys pressed while the player
// has it never reach the page, so the page takes it back when the player reports a pause or
// the end (or on a click outside it).
function WatchOnline({ id, streamId, onBack }) {
  const navigate = useNavigate();
  const movie = use(getMovie(id));
  const [ended, setEnded] = useState(false);
  const upNext = useUpNext(id, streamId);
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
      {stream ? (
        <EmbedPlayer
          key={stream.id}
          stream={stream}
          title={movie.title}
          startAt={startAt}
          onProgress={save}
          onEnded={() => setEnded(true)}
          onRemoteChange={setPlayerHasRemote}
          playerRef={playerRef}
        />
      ) : (
        <p className="p-24 text-xl text-muted">{movie.title} isn't available to watch online.</p>
      )}
      <OverlayBackButton
        onBack={onBack}
        onGiveRemote={stream ? () => playerRef.current?.focus() : null}
        playerHasRemote={playerHasRemote}
      />
      {ended && upNext && (
        <UpNextCard
          movie={upNext.movie}
          onPlay={() => navigate(upNext.path, { replace: true })}
          onCancel={() => {
            setEnded(false);
            setFocus("WATCH_BACK");
          }}
        />
      )}
    </>
  );
}

// Back, floating over the top-left of the embed player, just below where players put their
// own title (vidy's covers the first ~75px), so the two don't overlap. It is the page's only focusable
// element, so it also hands the remote to the player: Down or Right (`onGiveRemote`).
// While the player has the remote it fades back, out of the way of the picture.
function OverlayBackButton({ onBack, onGiveRemote, playerHasRemote }) {
  const { ref } = useTvFocusable({
    focusKey: "WATCH_BACK",
    onArrowPress: (direction) => {
      if (onGiveRemote && (direction === "down" || direction === "right")) {
        onGiveRemote();
        return false;
      }
      return true;
    },
  });

  return (
    <button
      ref={ref}
      type="button"
      aria-label="Back"
      title="Back"
      onClick={onBack}
      className={`fixed left-10 top-24 z-50 rounded-full bg-black/50 p-3 transition-opacity hover:bg-ink-700 hover:opacity-100 ${
        playerHasRemote ? "opacity-40" : "opacity-100"
      }`}
    >
      <ArrowLeftIcon size={24} />
    </button>
  );
}

function WatchMovie({ id, downloadId, at, skip, switchedFrom, onBack }) {
  const navigate = useNavigate();
  const movie = use(getMovie(id));
  const { progress } = use(getMyState(id));
  // The next movie, offered when this one ends. Replace, not push: Back still leaves the player.
  const upNext = useUpNext(id);
  const requested = movie.downloads.find((d) => d.id === downloadId && d.stream && !skip.includes(d.id));
  const download = requested ?? pickDownload(movie.downloads, skip);
  if (!download) {
    return (
      <>
        <PageBackButton onBack={onBack} />
        <p className="p-24 text-xl text-muted">There's no version of {movie.title} this device can play.</p>
      </>
    );
  }

  const save = (position, duration) =>
    saveProgress(movie.id, { position, duration, downloadId: download.id }).catch(() => {
      // Losing one progress update is harmless; the next one retries.
    });

  const startAt = at !== null && Number.isFinite(Number(at)) ? Number(at) : (progress?.position ?? 0);
  const versions = {
    items: movie.downloads.filter((d) => canPlay(d) && !skip.includes(d.id)).map((d) => ({ id: d.id, label: `${d.quality} ${d.kind}` })),
    current: download.id,
    // Replace, not push: Back still leaves the player.
    onSelect: (dl, position) => navigate(`/watch/${movie.id}?dl=${dl}&t=${Math.floor(position)}`, { replace: true }),
  };

  // This version's format can't play here: move on to the next best one, from the same
  // moment. Returns false when there's none left (the player then shows the error).
  const playNextVersion = (position) => {
    const failed = [...skip, download.id];
    const next = pickDownload(movie.downloads, failed);
    if (!next) return false;
    const params = new URLSearchParams({ dl: next.id, t: String(Math.floor(position)), skip: failed.join(","), switched: download.quality });
    navigate(`/watch/${movie.id}?${params}`, { replace: true });
    return true;
  };
  const notice = switchedFrom ? `Playing ${download.quality}: this device can't play the ${switchedFrom} version.` : null;

  return (
    <Player
      key={download.id}
      src={mediaUrl(download.stream)}
      statusPath={download.stream.replace(/\/stream$/, "/status")}
      subtitlesPath={download.stream.replace(/\/stream$/, "/subtitles")}
      infoPath={download.stream.replace(/\/stream$/, "/info")}
      title={movie.title}
      quality={download.quality}
      onBack={onBack}
      startAt={startAt}
      onProgress={save}
      versions={versions}
      onUnplayable={playNextVersion}
      notice={notice}
      upNext={upNext && { movie: upNext.movie, onPlay: () => navigate(upNext.path, { replace: true }) }}
    />
  );
}
