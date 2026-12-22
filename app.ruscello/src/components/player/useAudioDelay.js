import { useEffect, useRef } from "react";

const MAX_DELAY = 5;

// Delay a <video>'s sound by `seconds` (0 to 5), for files whose sound comes before the
// picture. Web Audio routes the element's sound through a delay; the graph is only built
// once a delay is first set (it then owns the element's sound until unmount). The media
// must be CORS-enabled (the <video> has crossOrigin="anonymous"), or Web Audio gets silence.
//
// Sound can only be made later, not earlier: a browser can't play sound before the picture.
export default function useAudioDelay(videoRef, seconds) {
  const graph = useRef(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || (!graph.current && seconds <= 0)) return;
    if (!graph.current) {
      const AudioCtx = window.AudioContext ?? window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const source = ctx.createMediaElementSource(video);
      const delay = ctx.createDelay(MAX_DELAY);
      source.connect(delay).connect(ctx.destination);
      graph.current = { ctx, delay };
    }
    const { ctx, delay } = graph.current;
    delay.delayTime.setValueAtTime(Math.min(Math.max(seconds, 0), MAX_DELAY), ctx.currentTime);
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
  }, [videoRef, seconds]);

  useEffect(
    () => () => {
      graph.current?.ctx.close().catch(() => {});
      graph.current = null;
    },
    []
  );
}
