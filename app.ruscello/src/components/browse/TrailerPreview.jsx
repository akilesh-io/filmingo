import { useEffect, useRef, useState } from "react";
import { EMBED_SANDBOX } from "@/lib/embedSandbox";

// A muted, control-less trailer playing over a card (YouTube only, via the `trailer.embed`
// URL from the API). It talks to the player with postMessage (the embed API's "listening"
// handshake), without loading YouTube's script into the app, and shows itself only once the
// video is actually playing. A trailer that can't play (embedding disabled, removed,
// blocked) never shows: the card keeps its image.
// The iframe can never take focus (tabIndex -1, no pointer events), so the remote keeps
// driving the app.
const PLAYING = 1;
const ENDED = 0;
// YouTube shows its title bar and a play animation for the first seconds of playback: reveal
// the video after they've gone.
const REVEAL_DELAY_MS = 2500;

export default function TrailerPreview({ trailer }) {
  const frame = useRef(null);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    let reveal;
    const onMessage = (e) => {
      if (e.source !== frame.current?.contentWindow) return;
      let data;
      try {
        data = typeof e.data === "string" ? JSON.parse(e.data) : e.data;
      } catch {
        return;
      }
      const state = data?.event === "onStateChange" ? data.info : data?.info?.playerState;
      if (state === PLAYING) reveal ??= setTimeout(() => setPlaying(true), REVEAL_DELAY_MS);
      else if (state === ENDED || data?.event === "onError") {
        clearTimeout(reveal);
        reveal = undefined;
        setPlaying(false);
      }
    };
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      clearTimeout(reveal);
    };
  }, []);

  if (trailer?.type !== "youtube" || !trailer.embed) return null;

  const src = new URL(trailer.embed);
  for (const [k, v] of Object.entries({
    autoplay: 1,
    mute: 1,
    controls: 0,
    disablekb: 1,
    fs: 0,
    playsinline: 1,
    rel: 0,
    iv_load_policy: 3,
    enablejsapi: 1,
    origin: window.location.origin,
  }))
    src.searchParams.set(k, v);

  // Ask the player to send its events (state changes, errors) to this window.
  const listen = () =>
    frame.current?.contentWindow?.postMessage(JSON.stringify({ event: "listening", id: trailer.key, channel: "widget" }), "*");

  return (
    <iframe
      ref={frame}
      src={src.href}
      title=""
      aria-hidden="true"
      tabIndex={-1}
      allow="autoplay; encrypted-media"
      sandbox={EMBED_SANDBOX}
      onLoad={listen}
      className={`pointer-events-none absolute inset-0 h-full w-full border-0 transition-opacity duration-500 ${
        playing ? "opacity-100" : "opacity-0"
      }`}
    />
  );
}
