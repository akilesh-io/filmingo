import { useEffect, useEffectEvent, useRef, useState } from "react";
import shaka from "shaka-player";
import {
  ArrowLeftIcon,
  BroadcastIcon,
  DeviceMobileIcon,
  GearIcon,
  MuteIcon,
  PauseIcon,
  RedoIcon,
  ScreenFullIcon,
  ScreenNormalIcon,
  SunIcon,
  TriangleRightIcon,
  UndoIcon,
  UnmuteIcon,
} from "@primer/octicons-react";
import SettingsPanel from "@/components/player/SettingsPanel";
import UpNextCard from "@/components/player/UpNextCard";
import {
  cuesAt,
  useAudioDelay,
  useCasting,
  useGestures,
  useScreenRotation,
  useSubtitles,
} from "@/components/player/hooks";
import { TvButton } from "@/components/ui";
import { getStreamInfo, getStreamStatus } from "@/lib/api";
import { formatTime, hdrSupport, useUpNextTiming } from "@/lib/playback";
import { isPhoneOrTablet, isTvBrowser, setSetting, useSetting } from "@/lib/settings";
import {
  FocusContext,
  pause as pauseNavigation,
  resume as resumeNavigation,
  setFocus,
  getRemoteAction,
  isEditable,
  useTvFocusable,
} from "@/lib/tv";

const PLAY_FOCUS_KEY = "PLAYER_PLAY";
const SETTINGS_FOCUS_KEY = "PLAYER_SETTINGS_BUTTON";
const CONTROLS_IDLE_MS = 3000; // hide the controls after this long without input, while playing
const SKIP_SECONDS = 10;
const VOLUME_STEP = 0.1;
// A computer (not a TV, whose remote arrows move between the controls, and not a phone or tablet).
const IS_DESKTOP = !isTvBrowser() && !isPhoneOrTablet();
const SAVE_EVERY_MS = 15_000;
const STATUS_EVERY_MS = 2000;
const SUBTITLE_SIZES = { small: "text-xl md:text-2xl", medium: "text-2xl md:text-4xl", large: "text-3xl md:text-5xl" };
const NOTICE_MS = 10_000;

shaka.polyfill.installAll();
const SUPPORTED = shaka.Player.isBrowserSupported();

const languageName = (code) => {
  try {
    return (code && new Intl.DisplayNames(undefined, { type: "language" }).of(code)) || code || "Unknown";
  } catch {
    return code || "Unknown";
  }
};

// Full-screen video player on Shaka Player. TV remote first, then touch and mouse.
//
// - `src`: a media URL (here a torrent stream: progressive MP4 with Range support).
// - `title`, `quality` (e.g. "1080p"): shown at the top. `onBack`: the top-left Back button.
// - `statusPath`: torrent status endpoint, shown while connecting or buffering.
// - `subtitlesPath`: lists the subtitle files that came with it (see useSubtitles).
// - `startAt`: seconds to resume from. `onProgress(position, duration)` is called every
//   SAVE_EVERY_MS while playing, on pause, on end and on unmount.
// - `versions`: { items: [{ id, label }], current, onSelect(id, position) }, other versions
//   to switch to from the current position.
// - `infoPath`: the stream's format (see getStreamInfo). An HDR stream gets a badge by the
//   title (e.g. "HDR10"), with a note when it will show as SDR on this device.
// - `onUnplayable(position)`: called when this device can't play the format (e.g. HEVC in
//   MKV on a desktop browser); returns true if it switched to another version, else the
//   error shows. `notice`: a message to show for a while (e.g. why the version changed).
// - `upNext`: { movie, onPlay } or null, the movie to offer during the credits and at the
//   end (UpNextCard, timed by useUpNextTiming).
//
// Remote: Enter/OK presses the focused control; Space and media keys control playback; the
// timeline takes left/right to seek. With the controls hidden, left/right skip and any other
// key shows the controls. Settings (subtitles, timing, audio, version) is a side panel.
// Desktop keyboard, while playing: left/right skip, up/down change the volume (paused, the
// arrows move between the controls as on a remote).
// Touch and trackpad: see useGestures.
export default function Player({
  src,
  mimeType = "video/mp4",
  statusPath,
  subtitlesPath,
  infoPath,
  title,
  quality,
  onBack,
  startAt = 0,
  onProgress,
  versions,
  onUnplayable,
  notice,
  upNext,
}) {
  const videoRef = useRef(null);
  const rootRef = useRef(null);
  const shakaRef = useRef(null);
  const lastActivity = useRef(0);
  // "mouse", "touch" or "pen": what pressed last. A phone follows a tap with a pretend mouse
  // move and click, which must not count as the mouse.
  const lastPointerType = useRef("mouse");
  const [playing, setPlaying] = useState(false);
  const upNextTiming = useUpNextTiming();
  const showingUpNext = Boolean(upNext) && upNextTiming.showing;
  const [time, setTime] = useState({ current: startAt, duration: 0, buffered: 0 });
  const [started, setStarted] = useState(false); // first frame ready
  const [buffering, setBuffering] = useState(false);
  const [playbackError, setError] = useState(null);
  const error = SUPPORTED ? playbackError : "This browser can't run the video player.";
  const [controlsVisible, setControlsVisible] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [brightness, setBrightness] = useState(1);
  const [audioTracks, setAudioTracks] = useState([]);
  const [subtitleDelay, setSubtitleDelay] = useState(0);
  const [audioDelay, setAudioDelay] = useState(0);
  const subtitleSize = useSetting("subtitleSize");
  const subtitles = useSubtitles(subtitlesPath);
  const format = useVideoFormat(infoPath);
  const rotation = useScreenRotation(rootRef);
  const casting = useCasting(videoRef);
  const castingToTv = casting.state !== "disconnected";
  const [showNotice, setShowNotice] = useState(Boolean(notice));
  useAudioDelay(videoRef, audioDelay);
  const { ref, focusKey } = useTvFocusable({
    focusKey: "PLAYER_CONTROLS",
    saveLastFocusedChild: true,
    preferredChildFocusKey: PLAY_FOCUS_KEY,
  });

  // The Up next card keeps the controls up, so navigation runs and the remote reaches it.
  // While casting, the picture is on the TV: the controls stay up, as the remote for it.
  const showingControls = controlsVisible || Boolean(error) || panelOpen || showingUpNext || castingToTv;
  const video = () => videoRef.current;

  const report = () => {
    const v = video();
    if (v && started && Number.isFinite(v.duration) && v.currentTime > 0) onProgress?.(v.currentTime, v.duration);
  };
  const reportProgress = useEffectEvent(report); // the same, for effects (always the latest props)
  // Hand an unplayable format to the page, which may switch to another version.
  const switchAway = useEffectEvent((position) => onUnplayable?.(position) === true);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setShowNotice(false), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  // Shaka: attach to the <video>, load the stream, destroy on change/unmount.
  useEffect(() => {
    const v = videoRef.current;
    if (!SUPPORTED) return;
    const player = new shaka.Player();
    shakaRef.current = player;
    let cancelled = false;
    const fail = (err) => {
      if (cancelled || err?.code === shaka.util.Error.Code.LOAD_INTERRUPTED) return;
      if (isUnsupportedFormat(err, v) && switchAway(v.currentTime || startAt)) return;
      setError(describeError(err, v));
    };
    // A browser that can read the file but not decode its video (e.g. desktop Chrome with
    // 4K HEVC in MKV) raises no error: it plays the sound alone, with no picture.
    const checkHasPicture = () => {
      if (cancelled || v.videoWidth > 0) return;
      if (switchAway(v.currentTime || startAt)) return;
      v.pause();
      setError("This device can't decode this version's video. Go back and pick another quality.");
    };
    v.addEventListener("loadedmetadata", checkHasPicture);
    // Audio tracks (several only in multi-language files): switching keeps the position.
    const readTracks = () => {
      if (cancelled) return;
      const seen = new Map();
      for (const t of player.getAudioTracks()) {
        const label = t.label || languageName(t.language);
        const id = `${t.language}|${t.label ?? ""}|${t.channelsCount ?? ""}`;
        if (!seen.has(id)) seen.set(id, { id, label: t.channelsCount > 2 ? `${label} ${t.channelsCount}ch` : label, active: t.active, track: t });
        else if (t.active) seen.get(id).active = true;
      }
      setAudioTracks([...seen.values()]);
    };
    player.addEventListener("error", (e) => fail(e.detail));
    for (const name of ["trackschanged", "variantchanged", "adaptation", "audiotrackschanged"]) player.addEventListener(name, readTracks);
    (async () => {
      await player.attach(v);
      await player.load(src, startAt > 0 ? startAt : null, mimeType);
      readTracks();
      if (!cancelled) await v.play().catch(() => {}); // autoplay may be refused: Play still works
    })().catch(fail);
    return () => {
      cancelled = true;
      v.removeEventListener("loadedmetadata", checkHasPicture);
      shakaRef.current = null;
      player.destroy();
    };
  }, [src, mimeType, startAt]);

  const selectAudioTrack = (id) => {
    const entry = audioTracks.find((t) => t.id === id);
    if (!entry || !shakaRef.current) return;
    shakaRef.current.selectAudioTrack(entry.track);
    setAudioTracks((list) => list.map((t) => ({ ...t, active: t.id === id })));
  };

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
  const seekTo = (seconds) => {
    const v = video();
    if (!v || !Number.isFinite(v.duration)) return;
    v.currentTime = Math.min(Math.max(0, seconds), v.duration - 1);
    setTime((t) => ({ ...t, current: v.currentTime }));
  };
  const skipBy = (delta) => seekTo((video()?.currentTime ?? 0) + delta);
  const changeVolumeBy = (delta) => {
    const v = video();
    if (!v) return;
    const volume = Math.min(Math.max((v.muted ? 0 : v.volume) + delta, 0), 1);
    v.volume = volume;
    v.muted = volume === 0;
    gestures.flashIndicator({ kind: "volume", value: volume });
  };

  // Desktop arrows while playing: seek and volume. Returns whether the key was one of them.
  const handleDesktopArrow = (key) => {
    const v = video();
    if (!IS_DESKTOP || !v || v.paused || showingUpNext) return false;
    if (key === "ArrowLeft") skipBy(-SKIP_SECONDS);
    else if (key === "ArrowRight") skipBy(SKIP_SECONDS);
    else if (key === "ArrowUp") changeVolumeBy(VOLUME_STEP);
    else if (key === "ArrowDown") changeVolumeBy(-VOLUME_STEP);
    else return false;
    return true;
  };
  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else rootRef.current?.requestFullscreen?.().catch(() => {});
  };
  const showControls = () => {
    lastActivity.current = Date.now();
    setControlsVisible(true);
  };
  const closePanel = () => {
    setPanelOpen(false);
    setFocus(SETTINGS_FOCUS_KEY);
  };

  const gestures = useGestures({
    getVideo: video,
    brightness,
    setBrightness,
    onSeek: seekTo,
    onSkip: (dir) => skipBy(dir * SKIP_SECONDS),
    // A tap shows the controls, the next one hides them (playing or paused).
    onTap: () => {
      if (showingControls && !panelOpen) setControlsVisible(false);
      else showControls();
    },
    onActivity: showControls,
  });

  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  useEffect(() => {
    setFocus(PLAY_FOCUS_KEY);
  }, []);

  // Auto-hide the controls while playing (not while the settings are open).
  useEffect(() => {
    if (!controlsVisible || !playing || panelOpen) return;
    lastActivity.current = Date.now();
    let timer;
    const check = () => {
      const idle = Date.now() - lastActivity.current;
      if (idle >= CONTROLS_IDLE_MS) setControlsVisible(false);
      else timer = setTimeout(check, CONTROLS_IDLE_MS - idle);
    };
    timer = setTimeout(check, CONTROLS_IDLE_MS);
    return () => clearTimeout(timer);
  }, [controlsVisible, playing, panelOpen]);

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
    // The settings panel handles its own keys (Back closes it).
    if (panelOpen) return;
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
        const withModifier = e.altKey || e.ctrlKey || e.metaKey || e.shiftKey;
        if (!withModifier && handleDesktopArrow(e.key)) {
          e.preventDefault();
          e.stopPropagation(); // not also a move between the controls
          return;
        }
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

  // Mouse: click toggles play, double-click full screen (touch taps go through useGestures).
  const onClick = (e) => {
    if (lastPointerType.current === "touch" || e.target.closest("button, a, input, [role=slider], [role=dialog]")) return;
    togglePlay();
    showControls();
  };

  const updateTime = (v) => {
    let buffered = 0;
    for (let i = 0; i < v.buffered.length; i++) {
      if (v.buffered.start(i) <= v.currentTime + 1 && v.buffered.end(i) >= v.currentTime) buffered = v.buffered.end(i);
    }
    setTime({ current: v.currentTime, duration: v.duration || 0, buffered });
    upNextTiming.update(v.currentTime, v.duration || 0, v.ended);
  };

  const controlButton = "round-focus flex h-11 w-11 items-center justify-center rounded-full text-white hover:bg-white/15 md:h-12 md:w-12";
  const tag = "rounded border border-white/30 px-1.5 py-0.5 text-xs font-semibold tracking-wider text-white/80";
  const playButton = "round-focus flex h-14 w-14 items-center justify-center rounded-full bg-white text-ink-950 hover:bg-white/85";

  return (
    <div
      ref={rootRef}
      className="fixed inset-0 touch-none select-none bg-black"
      onClick={onClick}
      onDoubleClick={(e) => lastPointerType.current !== "touch" && !e.target.closest("button, [role=slider], [role=dialog]") && toggleFullscreen()}
      {...gestures.handlers}
      onPointerDown={(e) => {
        lastPointerType.current = e.pointerType;
        gestures.handlers.onPointerDown(e);
      }}
      onPointerMove={(e) => {
        if (e.pointerType === "mouse") showControls();
        gestures.handlers.onPointerMove(e);
      }}
      style={{ cursor: showingControls ? "auto" : "none" }}
    >
      <video
        ref={videoRef}
        className="h-full w-full"
        // CORS, so Web Audio can delay the sound (the API allows any origin).
        crossOrigin="anonymous"
        playsInline
        style={brightness === 1 ? undefined : { filter: `brightness(${brightness})` }}
        onPlay={() => setPlaying(true)}
        onPause={() => {
          setPlaying(false);
          showControls();
          report();
        }}
        onEnded={(e) => {
          setPlaying(false);
          updateTime(e.currentTarget);
          showControls();
          report();
        }}
        onWaiting={() => setBuffering(true)}
        onPlaying={() => setBuffering(false)}
        onCanPlay={() => {
          setStarted(true);
          setBuffering(false);
        }}
        onTimeUpdate={(e) => updateTime(e.currentTarget)}
        onProgress={(e) => updateTime(e.currentTarget)}
        onDurationChange={(e) => updateTime(e.currentTarget)}
      />

      <SubtitleOverlay videoRef={videoRef} cues={subtitles.cues} delay={subtitleDelay} size={SUBTITLE_SIZES[subtitleSize] ?? SUBTITLE_SIZES.medium} raised={showingControls} />
      {waiting && <Connecting status={status} started={started} />}
      {gestures.indicator && <GestureIndicator indicator={gestures.indicator} />}
      {castingToTv && <CastingMessage connecting={casting.state === "connecting"} />}
      {notice && showNotice && (
        <p className="absolute right-8 top-6 z-10 max-w-md rounded bg-black/70 px-4 py-3 text-sm text-fg">{notice}</p>
      )}
      {error && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/80 p-8 text-center">
          <p className="max-w-xl text-xl text-danger-soft">{error}</p>
        </div>
      )}

      <div
        className="absolute inset-0 transition-opacity duration-300"
        style={{ opacity: showingControls ? 1 : 0, visibility: showingControls ? "visible" : "hidden" }}
      >
        <div className="absolute inset-x-0 top-0 flex items-start gap-4 bg-gradient-to-b from-black/80 to-transparent px-4 pb-20 pt-4 md:px-8 md:pt-6">
          {onBack && (
            <TvButton focusKey="PLAYER_BACK" aria-label="Back" className={controlButton} onClick={onBack}>
              <ArrowLeftIcon size={24} />
            </TvButton>
          )}
          <div className="min-w-0 pt-1">
            <h1 className="truncate text-xl font-semibold text-white md:text-2xl">{title}</h1>
            <div className="mt-1.5 flex items-center gap-2">
              {quality && <span className={tag}>{quality}</span>}
              {format.hdr && <span className={tag}>{format.hdr}</span>}
            </div>
            {format.hdrNote && <p className="mt-2 text-sm text-white/70">{format.hdrNote}</p>}
          </div>
          {/* Top right, as in most video apps. Only when a TV to cast to is on the network (or while casting). */}
          {(casting.available || castingToTv) && (
            <TvButton
              focusKey="PLAYER_CAST"
              aria-label={castingToTv ? "Casting: change device or stop" : "Cast to a TV"}
              className={`${controlButton} ml-auto shrink-0`}
              onClick={casting.chooseDevice}
            >
              <BroadcastIcon size={24} className={castingToTv ? "text-accent" : undefined} />
            </TvButton>
          )}
        </div>

        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/60 to-transparent px-4 pb-4 pt-24 md:px-8 md:pb-6">
          <SeekBar current={time.current} duration={time.duration} buffered={time.buffered} step={SKIP_SECONDS} onSeek={seekTo} onActivity={showControls} />
          <FocusContext.Provider value={focusKey}>
            {/* Three columns, so play stays in the exact centre: the side columns share the rest. */}
            <div ref={ref} className="mt-2 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center">
              <div className="flex min-w-0 items-center gap-3">
                {/* Phones and tablets only. The icon shows the way the screen will turn. */}
                {rotation.available && (
                  <TvButton
                    focusKey="PLAYER_ROTATE"
                    aria-label={rotation.landscape ? "Rotate to portrait" : "Rotate to landscape"}
                    className={`${controlButton} shrink-0`}
                    onClick={rotation.rotate}
                  >
                    <DeviceMobileIcon size={24} className={rotation.landscape ? "" : "rotate-90"} />
                  </TvButton>
                )}
                {subtitles.error && <p className="hidden truncate pr-4 text-sm text-danger-soft md:block">{subtitles.error}</p>}
              </div>
              <div className="flex items-center gap-1 md:gap-4">
                <TvButton focusKey="PLAYER_REWIND" aria-label={`Back ${SKIP_SECONDS} seconds`} className={controlButton} onClick={() => skipBy(-SKIP_SECONDS)}>
                  <UndoIcon size={24} />
                </TvButton>
                <TvButton focusKey={PLAY_FOCUS_KEY} aria-label={playing ? "Pause" : "Play"} className={playButton} onClick={togglePlay}>
                  {playing ? <PauseIcon size={28} /> : <TriangleRightIcon size={40} className="ml-1" />}
                </TvButton>
                <TvButton focusKey="PLAYER_FORWARD" aria-label={`Forward ${SKIP_SECONDS} seconds`} className={controlButton} onClick={() => skipBy(SKIP_SECONDS)}>
                  <RedoIcon size={24} />
                </TvButton>
              </div>
              <div className="flex items-center justify-self-end gap-1 md:gap-4">
                <TvButton focusKey={SETTINGS_FOCUS_KEY} aria-label="Settings: subtitles, audio, version" className={controlButton} onClick={() => setPanelOpen(true)}>
                  <GearIcon size={24} />
                </TvButton>
                <TvButton
                  focusKey="PLAYER_FULLSCREEN"
                  aria-label={fullscreen ? "Exit full screen" : "Full screen"}
                  className={controlButton}
                  onClick={toggleFullscreen}
                >
                  {fullscreen ? <ScreenNormalIcon size={24} /> : <ScreenFullIcon size={24} />}
                </TvButton>
              </div>
            </div>
          </FocusContext.Provider>
        </div>
      </div>

      {showingUpNext && (
        <UpNextCard
          key={upNextTiming.phase}
          movie={upNext.movie}
          onPlay={upNext.onPlay}
          onCancel={upNextTiming.dismiss}
          cancelLabel={upNextTiming.phase === "credits" ? "Watch credits" : "Cancel"}
          paused={upNextTiming.phase === "credits" && !playing}
          returnFocus={PLAY_FOCUS_KEY}
        />
      )}
      {panelOpen && (
        <SettingsPanel
          subtitles={{
            tracks: subtitles.tracks,
            selected: subtitles.selected,
            loading: subtitles.loading,
            onSelect: subtitles.select,
            onLoadFile: subtitles.loadFile,
            preferredLanguage: subtitles.preferredLanguage,
            onSearch: subtitlesPath ? subtitles.searchOnline : null,
            onPickOnline: subtitles.addOnline,
            delay: subtitleDelay,
            onDelay: setSubtitleDelay,
            size: subtitleSize,
            onSize: (size) => setSetting("subtitleSize", size),
          }}
          audio={{ tracks: audioTracks, onSelect: selectAudioTrack, delay: audioDelay, onDelay: setAudioDelay }}
          versions={{
            items: versions?.items ?? [],
            current: versions?.current,
            onSelect: (id) => id !== versions?.current && versions?.onSelect(id, video()?.currentTime ?? 0),
          }}
          onClose={closePanel}
        />
      )}
    </div>
  );
}

// The subtitle lines showing now, drawn over the video. Follows the video's clock every
// frame while playing (timeupdate is too coarse); `delay` > 0 shows them later.
function SubtitleOverlay({ videoRef, cues, delay, size, raised }) {
  const [lines, setLines] = useState([]);
  useEffect(() => {
    if (cues.length === 0) return;
    let frame;
    let last = "";
    const tick = () => {
      const v = videoRef.current;
      const now = v ? cuesAt(cues, v.currentTime - delay) : [];
      const key = now.join("\n");
      if (key !== last) {
        last = key;
        setLines(now);
      }
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [videoRef, cues, delay]);

  if (cues.length === 0 || lines.length === 0) return null;
  return (
    <div className={`pointer-events-none absolute inset-x-0 z-10 flex flex-col items-center gap-1 px-8 text-center transition-[bottom] ${raised ? "bottom-48" : "bottom-12"}`}>
      {lines.map((text, i) => (
        <p
          key={i}
          className={`max-w-5xl whitespace-pre-line rounded bg-black/60 px-3 py-1 font-semibold leading-snug text-white ${size}`}
          style={{ textShadow: "0 2px 4px rgb(0 0 0 / 0.9)" }}
        >
          {text}
        </p>
      ))}
    </div>
  );
}

// Shown over the (empty) picture while the video plays on a TV.
function CastingMessage({ connecting }) {
  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black text-white/85">
      <BroadcastIcon size={48} className="text-accent" />
      <p className="text-xl">{connecting ? "Connecting to your TV…" : "Playing on your TV"}</p>
      <p className="text-sm text-muted/80">Subtitles and audio timing stay on this device.</p>
    </div>
  );
}

// What a swipe or scroll is doing: volume, brightness, or the seek target.
function GestureIndicator({ indicator }) {
  const { kind } = indicator;
  const pct = Math.round((indicator.value ?? 0) * 100);
  return (
    <div className="pointer-events-none absolute left-1/2 top-1/3 z-20 flex -translate-x-1/2 items-center gap-3 rounded-xl bg-black/70 px-6 py-4 text-2xl font-semibold text-white tabular-nums">
      {kind === "seek" ? (
        <>
          <span>{`${indicator.delta < 0 ? "−" : "+"}${formatTime(Math.abs(indicator.delta))}`}</span>
          <span className="text-lg font-normal text-white/75">{formatTime(indicator.target)}</span>
        </>
      ) : (
        <>
          {kind === "brightness" ? <SunIcon size={28} /> : pct === 0 ? <MuteIcon size={28} /> : <UnmuteIcon size={28} />}
          <span>{pct}%</span>
        </>
      )}
    </div>
  );
}

// Connecting to the torrent / buffering overlay.
function Connecting({ status, started }) {
  const mb = (bytes) => (bytes / 1024 / 1024).toFixed(1);
  return (
    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-3 text-white/85">
      <div className="h-12 w-12 animate-spin rounded-full border-4 border-muted/30 border-t-accent" />
      <p className="text-xl">{started ? "Buffering…" : status?.ready ? "Starting…" : "Connecting to peers…"}</p>
      {status && (
        <p className="text-sm text-muted/80">
          {status.peers} {status.peers === 1 ? "peer" : "peers"} · {mb(status.downloadSpeed)} MB/s
          {status.size ? ` · ${mb(status.downloaded)} of ${mb(status.size)} MB` : ""}
        </p>
      )}
    </div>
  );
}

// The stream's HDR format for the title badge, and a note when it can't be seen here.
// { hdr: "HDR10" | … | null, hdrNote: string | null }
function useVideoFormat(infoPath) {
  const [format, setFormat] = useState({ hdr: null, hdrNote: null });
  useEffect(() => {
    if (!infoPath) return;
    let cancelled = false;
    (async () => {
      const info = await getStreamInfo(infoPath).catch(() => null);
      if (!info?.hdr || cancelled) return;
      const support = await hdrSupport();
      let hdrNote = null;
      if (!support.decode) hdrNote = `This device can't decode ${info.hdr}: it plays in standard range (SDR).`;
      else if (!support.screen) hdrNote = `${info.hdr} shows in standard range (SDR) on this screen.`;
      if (!cancelled) setFormat({ hdr: info.hdr, hdrNote });
    })();
    return () => {
      cancelled = true;
    };
  }, [infoPath]);
  return format;
}

// The browser can't play this container or codec at all (not a network problem): Shaka says
// so up front, or the <video> fails with "not supported" or a decode error.
function isUnsupportedFormat(err, video) {
  if (err?.code === shaka.util.Error.Code.CONTENT_UNSUPPORTED_BY_BROWSER) return true;
  const mediaError = video?.error?.code;
  return mediaError === 4 /* MEDIA_ERR_SRC_NOT_SUPPORTED */ || mediaError === 3 /* DECODE */;
}

function describeError(err, video) {
  if (isUnsupportedFormat(err, video)) return "This device can't play this version. Go back and pick another quality.";
  const mediaError = video?.error?.code;
  if (mediaError === 2 /* NETWORK */) return "The stream stopped: no peers are sending data right now. Try again later or pick another version.";
  return `Playback failed${err?.code ? ` (Shaka error ${err.code})` : err?.message ? `: ${err.message}` : ""}.`;
}

// The timeline. Remote: focus it and press left/right to seek by `step` seconds (it keeps
// left/right; up/down leave it). Mouse and touch: press or drag anywhere on it; the time
// under the pointer shows while dragging and is applied on release.
function SeekBar({ current, duration, buffered = 0, step, onSeek, onActivity }) {
  const barRef = useRef(null);
  const [drag, setDrag] = useState(null); // seconds under the pointer while dragging
  const { ref, focused } = useTvFocusable({
    focusKey: "PLAYER_SEEK",
    onArrowPress: (direction) => {
      if (direction !== "left" && direction !== "right") return true;
      onSeek(Math.min(Math.max(0, current + (direction === "right" ? step : -step)), Math.max(0, duration - 1)));
      onActivity?.();
      return false;
    },
    onEnterPress: () => {},
  });

  const timeAt = (clientX) => {
    const rect = barRef.current.getBoundingClientRect();
    return Math.min(Math.max(0, (clientX - rect.left) / rect.width), 1) * duration;
  };
  const onPointerDown = (e) => {
    if (!duration) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag(timeAt(e.clientX));
    onActivity?.();
  };
  const onPointerMove = (e) => {
    if (drag === null) return;
    setDrag(timeAt(e.clientX));
    onActivity?.();
  };
  const onPointerUp = (e) => {
    if (drag === null) return;
    onSeek(timeAt(e.clientX));
    setDrag(null);
  };

  const shown = drag ?? current;
  const pct = (s) => (duration ? `${(s / duration) * 100}%` : "0%");

  return (
    <div className="flex items-center gap-3 text-sm font-medium text-white/80 md:gap-4">
      <span className="min-w-12 text-right tabular-nums md:w-20">{formatTime(shown)}</span>
      <div
        ref={ref}
        role="slider"
        aria-label="Seek"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(shown)}
        aria-valuetext={formatTime(shown)}
        tabIndex={-1}
        className="own-focus relative flex-1 cursor-pointer touch-none py-3"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => setDrag(null)}
      >
        <div ref={barRef} className={`relative rounded-full bg-white/25 transition-[height] ${focused || drag !== null ? "h-2" : "h-1"}`}>
          <div className="absolute inset-y-0 left-0 rounded-full bg-white/30" style={{ width: pct(buffered) }} />
          <div className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: pct(shown) }} />
          <div
            className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow transition-[width,height] ${
              focused || drag !== null ? "h-5 w-5" : "h-3 w-3"
            }`}
            style={{ left: pct(shown) }}
          />
        </div>
      </div>
      <span className="min-w-12 tabular-nums md:w-20">{formatTime(duration)}</span>
    </div>
  );
}
