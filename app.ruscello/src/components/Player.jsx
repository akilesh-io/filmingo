import { useEffect, useEffectEvent, useRef, useState } from "react";
import shaka from "shaka-player";
import FastForward from "@mui/icons-material/Forward10";
import FastRewind from "@mui/icons-material/Replay10";
import Fullscreen from "@mui/icons-material/Fullscreen";
import FullscreenExit from "@mui/icons-material/FullscreenExit";
import Pause from "@mui/icons-material/Pause";
import PlayArrow from "@mui/icons-material/PlayArrow";
import { getStreamStatus } from "@/api/catalog";
import { formatTime } from "@/lib/playback";
import { FocusContext, pause as pauseNavigation, resume as resumeNavigation, setFocus } from "@/tv/navigation";
import { getRemoteAction, isEditable } from "@/tv/remoteKeys";
import TvButton from "@/tv/TvButton";
import useTvFocusable from "@/tv/useTvFocusable";

export const PLAY_FOCUS_KEY = "PLAYER_PLAY";
const CONTROLS_IDLE_MS = 3000; // hide the controls after this long without input, while playing
const SKIP_SECONDS = 10;
const SAVE_EVERY_MS = 15_000;
const STATUS_EVERY_MS = 2000;

shaka.polyfill.installAll();
const SUPPORTED = shaka.Player.isBrowserSupported();

// Full-screen video player on Shaka Player, with TV-remote controls.
//
// - `src`: a media URL (here a torrent stream: progressive MP4 with Range support).
// - `statusPath`: torrent status endpoint, shown while connecting or buffering.
// - `startAt`: seconds to resume from. `onProgress(position, duration)` is called every
//   SAVE_EVERY_MS while playing, on pause, on end and on unmount.
//
// Remote: Enter/OK presses the focused control; Space and media keys control playback.
// With the controls hidden, left/right skip and any other key shows the controls.
export default function Player({ src, mimeType = "video/mp4", statusPath, title, startAt = 0, onProgress }) {
  const videoRef = useRef(null);
  const rootRef = useRef(null);
  const lastActivity = useRef(0);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState({ current: startAt, duration: 0 });
  const [started, setStarted] = useState(false); // first frame ready
  const [buffering, setBuffering] = useState(false);
  const [playbackError, setError] = useState(null);
  const error = SUPPORTED ? playbackError : "This browser can't run the video player.";
  const [controlsVisible, setControlsVisible] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const { ref, focusKey } = useTvFocusable({
    focusKey: "PLAYER_CONTROLS",
    saveLastFocusedChild: true,
    preferredChildFocusKey: PLAY_FOCUS_KEY,
  });

  const showingControls = controlsVisible || !playing || Boolean(error);
  const video = () => videoRef.current;

  const report = () => {
    const v = video();
    if (v && started && Number.isFinite(v.duration) && v.currentTime > 0) onProgress?.(v.currentTime, v.duration);
  };
  const reportProgress = useEffectEvent(report); // the same, for effects (always the latest props)

  // Shaka: attach to the <video>, load the stream, destroy on change/unmount.
  useEffect(() => {
    const v = videoRef.current;
    if (!SUPPORTED) return;
    const player = new shaka.Player();
    let cancelled = false;
    const fail = (err) => {
      if (cancelled || err?.code === shaka.util.Error.Code.LOAD_INTERRUPTED) return;
      setError(describeError(err, v));
    };
    player.addEventListener("error", (e) => fail(e.detail));
    (async () => {
      await player.attach(v);
      await player.load(src, startAt > 0 ? startAt : null, mimeType);
      if (!cancelled) await v.play().catch(() => {}); // autoplay may be refused: Play still works
    })().catch(fail);
    return () => {
      cancelled = true;
      player.destroy();
    };
  }, [src, mimeType, startAt]);

  // Save progress periodically while playing, and when leaving.
  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => reportProgress(), SAVE_EVERY_MS);
    return () => clearInterval(timer);
  }, [playing]);
  useEffect(() => () => reportProgress(), []);

  // While connecting or buffering, show the torrent's progress.
  const waiting = !error && (!started || buffering);
  const [status, setStatus] = useState(null);
  useEffect(() => {
    if (!waiting || !statusPath) return;
    let stop = false;
    const poll = async () => {
      const s = await getStreamStatus(statusPath).catch(() => null);
      if (!stop) setStatus(s);
    };
    poll();
    const timer = setInterval(poll, STATUS_EVERY_MS);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [waiting, statusPath]);

  const togglePlay = () => {
    const v = video();
    if (!v) return;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  };
  const skipBy = (delta) => {
    const v = video();
    if (!v || !Number.isFinite(v.duration)) return;
    v.currentTime = Math.min(Math.max(0, v.currentTime + delta), v.duration - 1);
  };
  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else rootRef.current?.requestFullscreen?.().catch(() => {});
  };
  const showControls = () => {
    lastActivity.current = Date.now();
    setControlsVisible(true);
  };

  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  useEffect(() => {
    setFocus(PLAY_FOCUS_KEY);
  }, []);

  // Auto-hide the controls while playing.
  useEffect(() => {
    if (!controlsVisible || !playing) return;
    lastActivity.current = Date.now();
    let timer;
    const check = () => {
      const idle = Date.now() - lastActivity.current;
      if (idle >= CONTROLS_IDLE_MS) setControlsVisible(false);
      else timer = setTimeout(check, CONTROLS_IDLE_MS - idle);
    };
    timer = setTimeout(check, CONTROLS_IDLE_MS);
    return () => clearTimeout(timer);
  }, [controlsVisible, playing]);

  // Hidden controls: nothing to navigate, so pause spatial navigation and let the arrows skip.
  useEffect(() => {
    if (showingControls) resumeNavigation();
    else pauseNavigation();
  }, [showingControls]);
  useEffect(() => () => resumeNavigation(), []);

  const onKeyDown = useEffectEvent((e) => {
    if (isEditable(e.target)) return;
    const controlsWereHidden = !showingControls;
    showControls();
    const v = video();

    switch (e.code === "Space" ? "playPause" : getRemoteAction(e)) {
      case "playPause":
        togglePlay();
        break;
      case "play":
        if (v?.paused) togglePlay();
        break;
      case "pause":
      case "stop":
        if (v && !v.paused) togglePlay();
        break;
      case "fastForward":
        skipBy(SKIP_SECONDS);
        break;
      case "rewind":
        skipBy(-SKIP_SECONDS);
        break;
      case "back":
        if (!document.fullscreenElement) return; // the page's Back handler leaves the player
        toggleFullscreen();
        break;
      default: {
        if (!controlsWereHidden) return;
        if (e.key === "ArrowLeft") skipBy(-SKIP_SECONDS);
        else if (e.key === "ArrowRight") skipBy(SKIP_SECONDS);
        // A key that woke the hidden controls (or skipped) must not also navigate or press
        // the focused control: React resumes navigation before the library's listener runs.
        if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Enter"].includes(e.key)) {
          e.preventDefault();
          e.stopPropagation();
        }
        return;
      }
    }
    e.preventDefault();
  });
  useEffect(() => {
    // Capture phase: before page handlers (Back) and spatial navigation.
    const listener = (e) => onKeyDown(e);
    window.addEventListener("keydown", listener, true);
    return () => window.removeEventListener("keydown", listener, true);
  }, []);

  const progress = time.duration ? (time.current / time.duration) * 100 : 0;
  const controlButton = "rounded-full p-3 text-white hover:bg-white/20";

  return (
    <div ref={rootRef} className="fixed inset-0 bg-black" onMouseMove={showControls} style={{ cursor: showingControls ? "auto" : "none" }}>
      <video
        ref={videoRef}
        className="h-full w-full"
        onClick={togglePlay}
        onPlay={() => setPlaying(true)}
        onPause={() => {
          setPlaying(false);
          report();
        }}
        onEnded={() => {
          setPlaying(false);
          report();
        }}
        onWaiting={() => setBuffering(true)}
        onPlaying={() => setBuffering(false)}
        onCanPlay={() => {
          setStarted(true);
          setBuffering(false);
        }}
        onTimeUpdate={(e) => setTime({ current: e.currentTarget.currentTime, duration: e.currentTarget.duration || 0 })}
        onDurationChange={(e) => {
          const duration = e.currentTarget.duration || 0; // read now: the event is gone in the updater
          setTime((t) => ({ ...t, duration }));
        }}
      />

      {waiting && <Connecting status={status} started={started} />}
      {error && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/80 p-8 text-center">
          <p className="max-w-xl text-xl text-neutral-200">{error}</p>
        </div>
      )}

      <div
        className="absolute inset-0 flex flex-col justify-between bg-gradient-to-t from-black/80 via-transparent to-black/60 transition-opacity"
        style={{ opacity: showingControls ? 1 : 0, visibility: showingControls ? "visible" : "hidden" }}
      >
        <h1 className="px-24 pt-6 text-2xl font-semibold text-white md:text-3xl">{title}</h1>
        <div className="space-y-3 px-8 pb-8">
          <div className="flex items-center gap-4 text-sm text-neutral-200">
            <span className="tabular-nums">{formatTime(time.current)}</span>
            <div className="h-1.5 flex-1 rounded bg-white/25" role="progressbar" aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full rounded bg-primaryLight" style={{ width: `${progress}%` }} />
            </div>
            <span className="tabular-nums">{formatTime(time.duration)}</span>
          </div>
          <FocusContext.Provider value={focusKey}>
            <div ref={ref} className="flex items-center justify-center gap-6">
              <TvButton focusKey="PLAYER_REWIND" aria-label={`Back ${SKIP_SECONDS} seconds`} className={controlButton} onClick={() => skipBy(-SKIP_SECONDS)}>
                <FastRewind fontSize="large" />
              </TvButton>
              <TvButton focusKey={PLAY_FOCUS_KEY} aria-label={playing ? "Pause" : "Play"} className={controlButton} onClick={togglePlay}>
                {playing ? <Pause sx={{ fontSize: 56 }} /> : <PlayArrow sx={{ fontSize: 56 }} />}
              </TvButton>
              <TvButton focusKey="PLAYER_FORWARD" aria-label={`Forward ${SKIP_SECONDS} seconds`} className={controlButton} onClick={() => skipBy(SKIP_SECONDS)}>
                <FastForward fontSize="large" />
              </TvButton>
              <TvButton
                focusKey="PLAYER_FULLSCREEN"
                aria-label={fullscreen ? "Exit full screen" : "Full screen"}
                className={controlButton}
                onClick={toggleFullscreen}
              >
                {fullscreen ? <FullscreenExit fontSize="large" /> : <Fullscreen fontSize="large" />}
              </TvButton>
            </div>
          </FocusContext.Provider>
        </div>
      </div>
    </div>
  );
}

// Connecting to the torrent / buffering overlay.
function Connecting({ status, started }) {
  const mb = (bytes) => (bytes / 1024 / 1024).toFixed(1);
  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 text-neutral-200">
      <div className="h-12 w-12 animate-spin rounded-full border-4 border-white/20 border-t-white" />
      <p className="text-xl">{started ? "Buffering…" : status?.ready ? "Starting…" : "Connecting to peers…"}</p>
      {status && (
        <p className="text-sm text-neutral-400">
          {status.peers} {status.peers === 1 ? "peer" : "peers"} · {mb(status.downloadSpeed)} MB/s
          {status.size ? ` · ${mb(status.downloaded)} of ${mb(status.size)} MB` : ""}
        </p>
      )}
    </div>
  );
}

function describeError(err, video) {
  const mediaError = video?.error?.code;
  if (mediaError === 4 /* MEDIA_ERR_SRC_NOT_SUPPORTED */ || mediaError === 3 /* DECODE */) {
    return "This device can't play this version. Go back and pick another quality.";
  }
  if (mediaError === 2 /* NETWORK */) return "The stream stopped: no peers are sending data right now. Try again later or pick another version.";
  return `Playback failed${err?.code ? ` (Shaka error ${err.code})` : err?.message ? `: ${err.message}` : ""}.`;
}
