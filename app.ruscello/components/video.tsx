import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/router";
import ReactPlayer from "react-player/lazy";
import screenfull from "screenfull";

import Control from "@/components/Control";
import { formatTime } from "@/components/format";
import { socket } from "@/context/socketUrl";

export default function Video({ videoFilePath }) {
  const videoPlayerRef = useRef<any>(null);
  const controlRef = useRef<any>(null);
  const router = useRouter();
  const videoAndControl = useRef<any>(null);
  const idleTicks = useRef(0);
  const { id: roomName } = router.query;
  const [videoState, setVideoState] = useState({
    playing: false,
    muted: false,
    volume: 1,
    played: 0,
    seeking: false,
    buffer: true,
    fullScreen: false,
  });

  //Destructuring the properties from the videoState
  const { playing, muted, volume, played, seeking, fullScreen } = videoState;

  const currentTime = videoPlayerRef.current
    ? videoPlayerRef.current.getCurrentTime()
    : "00:00";
  const duration = videoPlayerRef.current
    ? videoPlayerRef.current.getDuration()
    : "00:00";

  const formatCurrentTime = formatTime(currentTime);
  const formatDuration = formatTime(duration);

  const playPauseHandler = () => {
    setVideoState((s) => ({ ...s, playing: !s.playing }));
    socket.emit("playPause", playing, { room: roomName });
  };

  // Seek by `delta` seconds locally and send the same absolute time to the room.
  const skipBy = (delta: number) => {
    const target = videoPlayerRef.current.getCurrentTime() + delta;
    videoPlayerRef.current.seekTo(target);
    socket.emit("Winds", target, { room: roomName });
  };
  const rewindHandler = () => skipBy(-5);
  const fastForwardHandler = () => skipBy(10);

  const progressHandler = (state) => {
    if (idleTicks.current > 0.5) {
      controlRef.current.style.visibility = "hidden";
    } else if (controlRef.current.style.visibility === "visible") {
      idleTicks.current += 1;
    }

    if (!seeking) {
      setVideoState((s) => ({ ...s, ...state }));
    }
  };

  const seekHandler = (e, value) => {
    setVideoState((s) => ({ ...s, played: parseFloat(value) / 100 }));
    videoPlayerRef.current.seekTo(parseFloat(value) / 100);
    socket.emit("videoSeek", value, { room: roomName });
  };

  const seekMouseUpHandler = (e, value) => {
    setVideoState((s) => ({ ...s, seeking: false }));
    videoPlayerRef.current.seekTo(value / 100);
  };

  const setVolume = (value) => {
    const newVolume = parseFloat(value) / 100;
    setVideoState((s) => ({ ...s, volume: newVolume, muted: newVolume === 0 }));
  };
  const volumeChangeHandler = (e, value) => setVolume(value);
  const volumeSeekUpHandler = (e, value) => setVolume(value);

  const muteHandler = () => {
    setVideoState((s) => ({ ...s, muted: !s.muted }));
  };

  const onSeekMouseDownHandler = () => {
    setVideoState((s) => ({ ...s, seeking: true }));
  };

  const mouseMoveHandler = () => {
    controlRef.current.style.visibility = "visible";
    idleTicks.current = 0;
  };

  const bufferStartHandler = () => {
    setVideoState((s) => ({ ...s, buffer: true }));
  };

  const bufferEndHandler = () => {
    setVideoState((s) => ({ ...s, buffer: false }));
  };

  const syncVideoHandler = () => {
    const currentTime = videoPlayerRef.current.getCurrentTime();
    socket.emit("syncVideo", currentTime, { room: roomName });
  };

  useEffect(() => {
    // The sender emits its state *before* toggling, so the receiver inverts it.
    const onPlayPause = (wasPlaying) => {
      setVideoState((s) => ({ ...s, playing: !wasPlaying }));
    };
    const onSeek = (percent) => {
      videoPlayerRef.current?.seekTo(parseFloat(percent) / 100);
    };
    const onSeekToTime = (seconds) => {
      videoPlayerRef.current?.seekTo(parseFloat(seconds));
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
    if (screenfull.isEnabled) {
      setVideoState((s) => ({ ...s, fullScreen: !s.fullScreen }));
    }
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
            url={videoFilePath}
            width="100%"
            height="100%"
            playing={playing}
            volume={volume}
            muted={muted}
            onProgress={progressHandler}
            onBuffer={bufferStartHandler}
            onBufferEnd={bufferEndHandler}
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
              duration={formatDuration}
              currentTime={formatCurrentTime}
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
