import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useParams } from "react-router";
import ReactPlayer from "react-player";
import screenfull from "screenfull";

import Control, { PLAY_FOCUS_KEY } from "@/components/Control";
import { formatTime } from "@/components/format";
import { socket } from "@/context/socketUrl";
import { pause as pauseNavigation, resume as resumeNavigation, setFocus } from "@/tv/navigation";
import { getRemoteAction, isEditable } from "@/tv/remoteKeys";

// Hide the overlay controls after this long without mouse or remote activity (while playing).
const CONTROLS_IDLE_MS = 3000;

export default function Video({ videoFilePath }) {
  const videoPlayerRef = useRef(null);
  const videoAndControl = useRef(null);
  const lastActivity = useRef(0);
  const [controlsVisible, setControlsVisible] = useState(true);
  const { id: roomName } = useParams();
  const [videoState, setVideoState] = useState({
    playing: false,
    muted: false,
    volume: 1,
    played: 0, // fraction 0–1
    currentTime: 0,
    duration: 0,
    seeking: false,
    fullScreen: false,
  });

  const { playing, muted, volume, played, currentTime, duration, fullScreen } = videoState;
  // Paused playback always shows the controls.
  const showingControls = controlsVisible || !playing;

  const player = () => videoPlayerRef.current;

  // Seek to an absolute time in seconds.
  const seekToSeconds = (seconds) => {
    const p = player();
    if (p && Number.isFinite(seconds)) p.currentTime = seconds;
  };
  // Seek to a fraction (0–1) of the duration.
  const seekToFraction = (fraction) => {
    const p = player();
    if (p && Number.isFinite(p.duration)) seekToSeconds(fraction * p.duration);
  };

  const playPauseHandler = () => {
    setVideoState((s) => ({ ...s, playing: !s.playing }));
    socket.emit("playPause", playing, { room: roomName });
  };

  // Seek by `delta` seconds locally and send the same absolute time to the room.
  const skipBy = (delta) => {
    const p = player();
    if (!p) return;
    const target = p.currentTime + delta;
    seekToSeconds(target);
    socket.emit("Winds", target, { room: roomName });
  };
  const rewindHandler = () => skipBy(-5);
  const fastForwardHandler = () => skipBy(10);

  const timeUpdateHandler = () => {
    const p = player();
    if (!p) return;

    const duration = Number.isFinite(p.duration) ? p.duration : 0;
    setVideoState((s) =>
      s.seeking
        ? s
        : {
            ...s,
            currentTime: p.currentTime,
            duration,
            played: duration ? p.currentTime / duration : 0,
          }
    );
  };

  const durationChangeHandler = () => {
    const p = player();
    if (p && Number.isFinite(p.duration)) {
      setVideoState((s) => ({ ...s, duration: p.duration }));
    }
  };

  const seekHandler = (_e, value) => {
    const percent = Number(value);
    setVideoState((s) => ({ ...s, played: percent / 100 }));
    seekToFraction(percent / 100);
    socket.emit("videoSeek", percent, { room: roomName });
  };

  const seekMouseUpHandler = (_e, value) => {
    setVideoState((s) => ({ ...s, seeking: false }));
    seekToFraction(Number(value) / 100);
  };

  const setVolume = (value) => {
    const newVolume = Number(value) / 100;
    setVideoState((s) => ({ ...s, volume: newVolume, muted: newVolume === 0 }));
  };
  const volumeChangeHandler = (_e, value) => setVolume(value);
  // Remote left/right on the seek slider: 10 s per press.
  const seekStepHandler = (direction) => skipBy(direction * 10);
  const volumeSeekUpHandler = (_e, value) => setVolume(value);

  const muteHandler = () => {
    setVideoState((s) => ({ ...s, muted: !s.muted }));
  };

  const onSeekMouseDownHandler = () => {
    setVideoState((s) => ({ ...s, seeking: true }));
  };

  const showControls = () => {
    lastActivity.current = Date.now();
    setControlsVisible(true);
  };

  const syncVideoHandler = () => {
    const p = player();
    if (p) socket.emit("syncVideo", p.currentTime, { room: roomName });
  };

  useEffect(() => {
    // The sender emits its state *before* toggling, so the receiver inverts it.
    const onPlayPause = (wasPlaying) => {
      setVideoState((s) => ({ ...s, playing: !wasPlaying }));
    };
    const onSeek = (percent) => {
      const p = videoPlayerRef.current;
      if (p && Number.isFinite(p.duration)) p.currentTime = (Number(percent) / 100) * p.duration;
    };
    const onSeekToTime = (seconds) => {
      const p = videoPlayerRef.current;
      if (p) p.currentTime = Number(seconds);
    };

    socket.on("updatePlayPause", onPlayPause);
    socket.on("updateSeek", onSeek);
    socket.on("updateWinds", onSeekToTime);
    socket.on("updateVideo", onSeekToTime);
    return () => {
      socket.off("updatePlayPause", onPlayPause);
      socket.off("updateSeek", onSeek);
      socket.off("updateWinds", onSeekToTime);
      socket.off("updateVideo", onSeekToTime);
    };
  }, []);

  function handleClickFullscreen() {
    if (!screenfull.isEnabled || !videoAndControl.current) return;
    screenfull.toggle(videoAndControl.current);
  }

  // Track fullscreen from the browser too, so leaving it with Esc/Back keeps the icon right.
  useEffect(() => {
    if (!screenfull.isEnabled) return;
    const onChange = () => setVideoState((s) => ({ ...s, fullScreen: screenfull.isFullscreen }));
    screenfull.on("change", onChange);
    return () => screenfull.off("change", onChange);
  }, []);

  // Start remote focus on Play when the player opens.
  useEffect(() => {
    setFocus(PLAY_FOCUS_KEY);
  }, []);

  // Auto-hide the controls after CONTROLS_IDLE_MS without activity, only while playing.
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

  // While the controls are hidden there is nothing to navigate: pause spatial navigation so
  // the keydown handler below can use the arrows for seeking.
  useEffect(() => {
    if (showingControls) resumeNavigation();
    else pauseNavigation();
  }, [showingControls]);
  useEffect(() => () => resumeNavigation(), []);

  // Keyboard and remote: Space and media keys control playback, Back leaves fullscreen.
  // With the controls hidden, left/right skip and any other key brings the controls back.
  const onKeyDown = useEffectEvent((e) => {
    if (isEditable(e.target)) return;
    const controlsWereHidden = !showingControls;
    showControls();

    switch (e.code === "Space" ? "playPause" : getRemoteAction(e)) {
      case "playPause":
        playPauseHandler();
        break;
      case "play":
        if (!playing) playPauseHandler();
        break;
      case "pause":
      case "stop":
        if (playing) playPauseHandler();
        break;
      case "fastForward":
        fastForwardHandler();
        break;
      case "rewind":
        rewindHandler();
        break;
      case "back":
        if (!fullScreen) return;
        handleClickFullscreen();
        break;
      default: {
        if (!controlsWereHidden) return;
        if (e.key === "ArrowLeft") rewindHandler();
        else if (e.key === "ArrowRight") fastForwardHandler();
        // A key that woke the hidden controls (or seeked) must not also navigate or press
        // the focused control. Spatial navigation listens later on window (bubble phase).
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
    // Capture phase: runs before page-level handlers (e.g. the room's Back -> home), which
    // skip the event once this has consumed it (preventDefault).
    const listener = (e) => onKeyDown(e);
    window.addEventListener("keydown", listener, true);
    return () => window.removeEventListener("keydown", listener, true);
  }, []);

  return (
    <div className="flex flex-col items-center justify-center w-full h-full py-2">
      <div ref={videoAndControl} className="relative">
        <div
          className={
            fullScreen
              ? "h-full"
              : "md:max-w-screen-lg xl:max-w-screen-lg 2xl:max-w-screen-xl h-full"
          }
          onMouseMove={showControls}
        >
          <ReactPlayer
            className="object-cover p-0 m-0 pointer-events-none"
            ref={videoPlayerRef}
            src={videoFilePath}
            width="100%"
            height="100%"
            playing={playing}
            volume={volume}
            muted={muted}
            onTimeUpdate={timeUpdateHandler}
            onDurationChange={durationChangeHandler}
          />
          <div className="object-cover p-0 m-0">
            <Control
              visible={showingControls}
              onPlayPause={playPauseHandler}
              playing={playing}
              onRewind={rewindHandler}
              onForward={fastForwardHandler}
              played={played}
              onSeek={seekHandler}
              onSeekMouseUp={seekMouseUpHandler}
              onSeekStep={seekStepHandler}
              onVolumeChangeHandler={volumeChangeHandler}
              onVolumeSeekUp={volumeSeekUpHandler}
              volume={volume}
              mute={muted}
              onMute={muteHandler}
              duration={formatTime(duration)}
              currentTime={formatTime(currentTime)}
              onMouseSeekDown={onSeekMouseDownHandler}
              fullScreen={fullScreen}
              handleClickFullscreen={handleClickFullscreen}
              onSync={syncVideoHandler}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
