import { useEffect, useEffectEvent, useRef, useState } from "react";
import { readPlayerEvent } from "@/lib/embedEvents";
import { EMBED_SANDBOX } from "@/lib/embedSandbox";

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
export default function EmbedPlayer({ stream, title, startAt = 0, onProgress, onPlayerEvent, onRemoteChange, playerRef }) {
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
