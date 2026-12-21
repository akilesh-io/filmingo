import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router";
import ReactPlayer from "react-player";
import screenfull from "screenfull";

import Control from "@/components/Control";
import { formatTime } from "@/components/format";
import { socket } from "@/context/socketUrl";

// Hide the overlay controls after this long without mouse movement (while playing).
const CONTROLS_IDLE_MS = 2000;

export default function Video({ videoFilePath }: { videoFilePath: string }) {
  const videoPlayerRef = useRef<HTMLVideoElement | null>(null);
  const controlRef = useRef<HTMLDivElement | null>(null);
  const videoAndControl = useRef<HTMLDivElement | null>(null);
  const lastMouseMove = useRef(0);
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

  const player = () => videoPlayerRef.current;

  // Seek to an absolute time in seconds.
  const seekToSeconds = (seconds: number) => {
    const p = player();
    if (p && Number.isFinite(seconds)) p.currentTime = seconds;
  };
  // Seek to a fraction (0–1) of the duration.
  const seekToFraction = (fraction: number) => {
    const p = player();
    if (p && Number.isFinite(p.duration)) seekToSeconds(fraction * p.duration);
  };

  const playPauseHandler = () => {
    setVideoState((s) => ({ ...s, playing: !s.playing }));
    socket.emit("playPause", playing, { room: roomName });
  };

  // Seek by `delta` seconds locally and send the same absolute time to the room.
  const skipBy = (delta: number) => {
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

    // Controls start visible and only auto-hide once the mouse has moved over the player.
    const controls = controlRef.current;
    if (controls?.style.visibility === "visible" && Date.now() - lastMouseMove.current > CONTROLS_IDLE_MS) {
      controls.style.visibility = "hidden";
    }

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

  const seekHandler = (_e: Event, value: number | number[]) => {
    const percent = Number(value);
    setVideoState((s) => ({ ...s, played: percent / 100 }));
    seekToFraction(percent / 100);
    socket.emit("videoSeek", percent, { room: roomName });
  };

  const seekMouseUpHandler = (_e: unknown, value: number | number[]) => {
    setVideoState((s) => ({ ...s, seeking: false }));
    seekToFraction(Number(value) / 100);
  };

  const setVolume = (value: number | number[]) => {
    const newVolume = Number(value) / 100;
    setVideoState((s) => ({ ...s, volume: newVolume, muted: newVolume === 0 }));
  };
  const volumeChangeHandler = (_e: unknown, value: number | number[]) => setVolume(value);
  const volumeSeekUpHandler = (_e: unknown, value: number | number[]) => setVolume(value);

  const muteHandler = () => {
    setVideoState((s) => ({ ...s, muted: !s.muted }));
  };

  const onSeekMouseDownHandler = () => {
    setVideoState((s) => ({ ...s, seeking: true }));
  };

  const mouseMoveHandler = () => {
    if (controlRef.current) controlRef.current.style.visibility = "visible";
    lastMouseMove.current = Date.now();
  };

  const syncVideoHandler = () => {
    const p = player();
    if (p) socket.emit("syncVideo", p.currentTime, { room: roomName });
  };

  useEffect(() => {
    // The sender emits its state *before* toggling, so the receiver inverts it.
    const onPlayPause = (wasPlaying: boolean) => {
      setVideoState((s) => ({ ...s, playing: !wasPlaying }));
    };
    const onSeek = (percent: number | string) => {
      const p = videoPlayerRef.current;
      if (p && Number.isFinite(p.duration)) p.currentTime = (Number(percent) / 100) * p.duration;
    };
    const onSeekToTime = (seconds: number | string) => {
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
    setVideoState((s) => ({ ...s, fullScreen: !s.fullScreen }));
    screenfull.toggle(videoAndControl.current);
  }

  return (
    <div className="flex flex-col items-center justify-center w-full h-full py-2">
      <div ref={videoAndControl} className="relative">
        <div
          className={
            fullScreen
              ? "h-full"
              : "md:max-w-screen-lg xl:max-w-screen-lg 2xl:max-w-screen-xl h-full"
          }
          onMouseMove={mouseMoveHandler}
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
              onPlayPause={playPauseHandler}
              playing={playing}
              onRewind={rewindHandler}
              onForward={fastForwardHandler}
              played={played}
              onSeek={seekHandler}
              onSeekMouseUp={seekMouseUpHandler}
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
              controlRef={controlRef}
              onSync={syncVideoHandler}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
