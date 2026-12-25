import { Suspense, lazy, use, useEffect, useRef, useState, useEffectEvent } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router";
import { ArrowLeftIcon } from "@primer/octicons-react";
import UpNextCard from "@/components/player/UpNextCard";
import { ErrorBoundary, Skeleton, TvButton } from "@/components/ui";
import { getMovie, getMyState, getSeason, mediaUrl, saveProgress } from "@/lib/api";
import {
  canPlay,
  episodeLabel,
  pickDownload,
  streamProgressId,
  useUpNext,
  useUpNextTiming,
  readPlayerEvent,
  EMBED_SANDBOX,
} from "@/lib/playback";
import { setFocus, useBackKey, useTvFocusable } from "@/lib/tv";

// The torrent player, with Shaka (about 300 kB gzipped): loaded only when a torrent plays, so
// online playback (an embed player's iframe) doesn't download it.
const Player = lazy(() => import("@/components/player/Player"));

// /watch/:id?dl=<downloadId>[&t=<seconds>]: stream a movie's torrent. Without `dl` (or if
// it's unknown) the best version this device can play is picked. `t` starts at that time
// (switching version in the player keeps the position this way). When a version turns out
// not to play here (e.g. 4K HEVC in MKV on a desktop browser), the next one starts instead:
// `skip` lists the versions that failed, `switched` the quality that did (for a notice).
// /watch/:id?stream=<playerId>: play it online in that embed player (API streaming).
// /watch/:id?stream=<playerId>&season=<n>&episode=<n>: a series episode, online.
// All resume from saved progress.
export default function Watch() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const goBack = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate(`/?movie=${encodeURIComponent(id)}`));
  // Back (unless the player used it to leave full screen) returns to the movie.
  useBackKey(goBack);

  const streamId = searchParams.get("stream");
  const season = numberParam(searchParams.get("season"));
  const episode = numberParam(searchParams.get("episode"));
  if (streamId) {
    return (
      <div className="fixed inset-0 bg-black text-white">
        <ErrorBoundary label="Couldn't load this movie" resetKeys={[id]} className="pt-24">
          <Suspense fallback={<PlayerSkeleton />}>
            <WatchOnline key={`${id}/${season}/${episode}`} id={id} streamId={streamId} season={season} episode={episode} onBack={goBack} />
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
              <PlayerSkeleton />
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

const numberParam = (value) => (value != null && /^\d{1,5}$/.test(value) ? Number(value) : null);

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
function WatchOnline({ id, streamId, season, episode, onBack }) {
  const movie = use(getMovie(id));
  const { progress } = use(getMyState(id));
  const isEpisode = movie.kind === "series" && season != null && episode != null;
  const episodeInfo = isEpisode ? use(getSeason(id, season)).episodes.find((e) => e.episode === episode) : null;
  const stream = (isEpisode ? episodeInfo?.streams : movie.streams)?.find((s) => s.id === streamId);
  const title = isEpisode ? `${movie.title}: ${episodeLabel(season, episode)}${episodeInfo ? ` · ${episodeInfo.title}` : ""}` : movie.title;
  const samePlace = progress?.downloadId === streamProgressId(streamId) && (!isEpisode || (progress.season === season && progress.episode === episode));
  const startAt = samePlace ? progress.position : 0;
  // Saving progress drops the cached state read above, so this component must not render
  // again while playing (it would load it again, showing the loading skeleton in place of the player):
  // everything that changes during playback lives in OnlinePlayback.
  return (
    <OnlinePlayback
      movie={movie}
      stream={stream}
      streamId={streamId}
      title={title}
      episode={isEpisode ? { season, episode } : null}
      startAt={startAt}
      onBack={onBack}
    />
  );
}

// Past this share of an episode, the saved place moves on to the start of the next one.
const EPISODE_FINISHED_AT = 0.95;

function OnlinePlayback({ movie, stream, streamId, title, episode, startAt, onBack }) {
  const navigate = useNavigate();
  const [playing, setPlaying] = useState(false);
  const upNext = useUpNext(movie.id, streamId, episode?.season, episode?.episode);
  const upNextTiming = useUpNextTiming();
  const showingUpNext = Boolean(upNext) && upNextTiming.showing;
  const playerRef = useRef(null);
  const [playerHasRemote, setPlayerHasRemote] = useState(false);
  useEffect(() => {
    setFocus("WATCH_BACK");
  }, []);

  // Keys pressed while the player has the remote never reach the page: take it back, so the
  // remote reaches the card.
  useEffect(() => {
    if (showingUpNext) playerRef.current?.release();
  }, [showingUpNext]);

  const save = (position, duration) => {
    const downloadId = streamProgressId(stream.id);
    let progress = { position, duration, downloadId, ...episode };
    // A finished episode: the series continues from the start of the next one.
    const finished = duration > 0 && position >= duration * EPISODE_FINISHED_AT;
    if (episode && finished && upNext?.episode) {
      progress = { position: 0, duration: null, downloadId, season: upNext.episode.season, episode: upNext.episode.episode };
    }
    saveProgress(movie.id, progress).catch(() => {
      // Losing one progress update is harmless; the next one retries.
    });
  };

  return (
    <>
      {stream ? (
        <EmbedPlayer
          key={stream.id}
          stream={stream}
          title={title}
          startAt={startAt}
          onProgress={save}
          onPlayerEvent={({ event, position, duration }) => {
            setPlaying(event === "play" || event === "timeupdate");
            upNextTiming.update(position, duration, event === "ended");
          }}
          onRemoteChange={setPlayerHasRemote}
          playerRef={playerRef}
        />
      ) : (
        <p className="p-24 text-xl text-muted">{title} isn't available to watch online.</p>
      )}
      <OverlayBackButton
        onBack={onBack}
        onGiveRemote={stream ? () => playerRef.current?.focus() : null}
        playerHasRemote={playerHasRemote}
      />
      {showingUpNext && (
        <UpNextCard
          key={upNextTiming.phase}
          movie={upNext.movie}
          onPlay={() => navigate(upNext.path, { replace: true })}
          onCancel={upNextTiming.dismiss}
          cancelLabel={upNextTiming.phase === "credits" ? "Watch credits" : "Cancel"}
          paused={upNextTiming.phase === "credits" && !playing}
          returnFocus="WATCH_BACK"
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
    <PlayerWithUpNext
      key={download.id}
      movieId={movie.id}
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
    />
  );
}

// The player, with the movie to offer next (during the credits and at the end). The lookup
// lives here, not in WatchMovie: WatchMovie must not render again while playing, since saving
// progress drops the cached state it reads (it would load it again, unmounting the player).
function PlayerWithUpNext({ movieId, ...playerProps }) {
  const navigate = useNavigate();
  const upNext = useUpNext(movieId);
  // Replace, not push: Back still leaves the player.
  const offer = upNext && { movie: upNext.movie, onPlay: () => navigate(upNext.path, { replace: true }) };
  return <Player {...playerProps} upNext={offer} />;
}

const SAVE_EVERY_MS = 15_000;
const MIN_START_SECONDS = 5; // don't bother resuming from the first few seconds
// A player that reports no playback never says it paused, so the page would never get the
// remote back: it takes it back this long after handing it over.
const SILENT_PLAYER_REMOTE_MS = 15_000;

// Full-screen embed player (API streaming): the stream's own player in an iframe, loaded from
// the player's site. `stream` is a movie's `streams[]` entry from the API.
//
// - `startAt`: seconds to resume from, passed in the stream's `startParam` when it has one.
// - `onProgress(position, duration)`: called every SAVE_EVERY_MS while playing, on pause, on
//   end and on unmount, when the player reports playback (`stream.events`).
// - `onPlayerEvent({ event, position, duration })`: every playback report from the player
//   (play, pause, timeupdate, ended).
// - `onRemoteChange(hasRemote)`: whether the player has the keyboard/remote. It gets it with
//   DOM focus (a click, or `playerRef.current.focus()`); keys pressed then never reach the
//   page, so when the player reports a pause or the end, the page takes the remote back
//   (a player without `stream.events` gets it for SILENT_PLAYER_REMOTE_MS at a time).
function EmbedPlayer({ stream, title, startAt = 0, onProgress, onPlayerEvent, onRemoteChange, playerRef }) {
  const frameRef = useRef(null);
  const latest = useRef(null); // last { position, duration } reported
  const lastSaved = useRef(0);
  const [src] = useState(() => {
    const url = new URL(stream.url);
    if (stream.startParam && startAt >= MIN_START_SECONDS) url.searchParams.set(stream.startParam, String(Math.floor(startAt)));
    return url.toString();
  });

  const save = useEffectEvent(() => {
    const p = latest.current;
    if (p && p.position > 0 && p.duration > 0) {
      lastSaved.current = Date.now();
      onProgress?.(p.position, p.duration);
    }
  });

  const reportEvent = useEffectEvent((ev) => onPlayerEvent?.(ev));

  // Read the player's playback messages (only from our iframe).
  useEffect(() => {
    if (!stream.events) return;
    const onMessage = (e) => {
      if (e.source !== frameRef.current?.contentWindow) return;
      const ev = readPlayerEvent(stream.events, e.data);
      if (!ev) return;
      latest.current = { position: ev.position, duration: ev.duration };
      if (ev.event === "pause" || ev.event === "ended" || Date.now() - lastSaved.current >= SAVE_EVERY_MS) save();
      if ((ev.event === "pause" || ev.event === "ended") && document.activeElement === frameRef.current) frameRef.current.blur();
      reportEvent(ev);
    };
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      save();
    };
  }, [stream.events]);

  // Let the parent hand the remote to the player.
  useEffect(() => {
    if (playerRef) {
      playerRef.current = {
        focus: () => frameRef.current?.focus(),
        // Take the remote back from the player (keys go to the page again).
        release: () => frameRef.current?.blur(),
      };
    }
  }, [playerRef]);

  // Who has the remote: the page loses focus to the iframe (blur) and gets it back (focus).
  const remoteChanged = useEffectEvent((has) => onRemoteChange?.(has));
  const reportsPlayback = Boolean(stream.events);
  useEffect(() => {
    let takeBack = null;
    const onBlur = () =>
      setTimeout(() => {
        const playerHasRemote = document.activeElement === frameRef.current;
        remoteChanged(playerHasRemote);
        if (playerHasRemote && !reportsPlayback) {
          takeBack = setTimeout(() => frameRef.current?.blur(), SILENT_PLAYER_REMOTE_MS);
        }
      });
    const onFocus = () => {
      clearTimeout(takeBack);
      remoteChanged(false);
    };
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    return () => {
      clearTimeout(takeBack);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
    };
  }, [reportsPlayback]);

  return (
    <iframe
      ref={frameRef}
      src={src}
      title={title}
      allow="encrypted-media; autoplay *; fullscreen *; picture-in-picture"
      allowFullScreen
      sandbox={stream.sandbox === false ? undefined : EMBED_SANDBOX}
      referrerPolicy="origin"
      className="absolute inset-0 h-full w-full border-0 bg-black"
    />
  );
}

// The player's layout while it loads: title at the top, seek bar and buttons at the bottom.
function PlayerSkeleton() {
  return (
    <div className="absolute inset-0 flex flex-col justify-between p-6 pt-24 md:p-12 md:pt-24">
      <Skeleton className="h-8 w-64 max-w-full" />
      <div className="space-y-6">
        <Skeleton className="h-1.5 w-full" />
        <div className="flex justify-center gap-6">
          <Skeleton className="h-12 w-12 rounded-full" />
          <Skeleton className="h-16 w-16 rounded-full" />
          <Skeleton className="h-12 w-12 rounded-full" />
        </div>
      </div>
    </div>
  );
}
