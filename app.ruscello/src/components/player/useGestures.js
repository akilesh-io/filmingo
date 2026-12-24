import { useEffect, useRef, useState } from "react";

// Touch and trackpad gestures for the player (MX Player / VLC style):
// - Touch: swipe up/down on the right half for volume, on the left half for brightness;
//   swipe sideways to seek (previewed while dragging, applied on release); tap to show or
//   hide the controls; double-tap the left or right third to skip back or forward.
// - Mouse/trackpad: scroll sideways to seek (applied once scrolling stops), up/down for volume.
// Gestures that start on a control (button, slider, dialog) are left to it.
//
// Returns the pointer/wheel handlers for the player's root element, `flashIndicator(value)`
// to show the indicator for a moment (the desktop's arrow keys use it), and `indicator`, what
// to show while a gesture runs: { kind: "volume" | "brightness", value (0..1.5) } or
// { kind: "seek", delta, target } (seconds).
const SWIPE_SEEK_SECONDS = 90; // a swipe across the whole width
const WHEEL_SEEK_PER_PX = 0.1;
const WHEEL_VOLUME_PER_PX = 0.0015;
const START_PX = 16; // movement before a touch counts as a swipe
const TAP_MS = 300;
const DOUBLE_TAP_MS = 300;
const WHEEL_COMMIT_MS = 450;
const INDICATOR_MS = 700;
export const BRIGHTNESS_RANGE = [0.25, 1.5];

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
const onControl = (target) => target instanceof Element && target.closest("button, a, input, [role=slider], [role=dialog]");

export default function useGestures({ getVideo, brightness, setBrightness, onSeek, onSkip, onTap, onActivity }) {
  const [indicator, setIndicator] = useState(null);
  const touch = useRef(null);
  const lastTap = useRef(null);
  const wheel = useRef(null); // { time, delta } while scroll-seeking
  const wheelTimer = useRef(null);
  const hideTimer = useRef(null);

  const show = (value) => {
    clearTimeout(hideTimer.current);
    setIndicator(value);
  };
  const hideSoon = () => {
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setIndicator(null), INDICATOR_MS);
  };
  useEffect(
    () => () => {
      clearTimeout(hideTimer.current);
      clearTimeout(wheelTimer.current);
    },
    []
  );

  const duration = () => getVideo()?.duration || 0;
  const seekTarget = (from, delta) => clamp(from + delta, 0, Math.max(0, duration() - 1));

  const onPointerDown = (e) => {
    if (e.pointerType !== "touch" || onControl(e.target)) return;
    const v = getVideo();
    const rect = e.currentTarget.getBoundingClientRect();
    touch.current = {
      id: e.pointerId,
      x0: e.clientX,
      y0: e.clientY,
      t0: Date.now(),
      rect,
      side: e.clientX - rect.left < rect.width / 2 ? "left" : "right",
      mode: null,
      volume: v?.muted ? 0 : (v?.volume ?? 1),
      brightness,
      time: v?.currentTime ?? 0,
      target: null,
    };
  };

  const onPointerMove = (e) => {
    const t = touch.current;
    if (!t || e.pointerId !== t.id) return;
    const dx = e.clientX - t.x0;
    const dy = e.clientY - t.y0;
    if (!t.mode) {
      if (Math.hypot(dx, dy) < START_PX) return;
      t.mode = Math.abs(dx) > Math.abs(dy) ? "seek" : t.side === "right" ? "volume" : "brightness";
    }
    onActivity?.();
    if (t.mode === "seek") {
      const delta = (dx / t.rect.width) * SWIPE_SEEK_SECONDS;
      t.target = seekTarget(t.time, delta);
      show({ kind: "seek", delta: t.target - t.time, target: t.target });
    } else if (t.mode === "volume") {
      const value = clamp(t.volume - dy / (t.rect.height * 0.6), 0, 1);
      const v = getVideo();
      if (v) {
        v.volume = value;
        v.muted = value === 0;
      }
      show({ kind: "volume", value });
    } else {
      const [lo, hi] = BRIGHTNESS_RANGE;
      const value = clamp(t.brightness - (dy / (t.rect.height * 0.6)) * (hi - lo), lo, hi);
      setBrightness(value);
      show({ kind: "brightness", value });
    }
  };

  const onPointerUp = (e) => {
    const t = touch.current;
    if (!t || e.pointerId !== t.id) return;
    touch.current = null;
    if (t.mode === "seek" && t.target !== null) onSeek(t.target);
    if (t.mode) return hideSoon();
    if (Date.now() - t.t0 > TAP_MS) return;

    // A tap: toggle the controls. A second tap on a side third soon after: skip.
    const third = (e.clientX - t.rect.left) / t.rect.width;
    const zone = third < 1 / 3 ? "left" : third > 2 / 3 ? "right" : "middle";
    const prev = lastTap.current;
    if (prev && Date.now() - prev.at < DOUBLE_TAP_MS && prev.zone === zone && zone !== "middle") {
      lastTap.current = null;
      onSkip(zone === "right" ? 1 : -1);
      onTap(); // undo the first tap's toggle
      return;
    }
    lastTap.current = { at: Date.now(), zone };
    onTap();
  };

  const onPointerCancel = () => {
    touch.current = null;
    hideSoon();
  };

  const onWheel = (e) => {
    if (onControl(e.target)) return;
    const v = getVideo();
    if (!v) return;
    onActivity?.();
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      // Sideways: accumulate, show the target, seek once the scrolling stops.
      const prev = wheel.current ?? { time: v.currentTime, delta: 0 };
      const w = { time: prev.time, delta: prev.delta + e.deltaX * WHEEL_SEEK_PER_PX };
      wheel.current = w;
      const target = seekTarget(w.time, w.delta);
      show({ kind: "seek", delta: target - w.time, target });
      clearTimeout(wheelTimer.current);
      wheelTimer.current = setTimeout(() => {
        wheel.current = null;
        onSeek(target);
        hideSoon();
      }, WHEEL_COMMIT_MS);
    } else if (e.deltaY) {
      const value = clamp((v.muted ? 0 : v.volume) - e.deltaY * WHEEL_VOLUME_PER_PX, 0, 1);
      v.volume = value;
      v.muted = value === 0;
      show({ kind: "volume", value });
      hideSoon();
    }
  };

  const flashIndicator = (value) => {
    show(value);
    hideSoon();
  };

  return { indicator, flashIndicator, handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onWheel } };
}
