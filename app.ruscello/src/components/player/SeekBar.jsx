import { useRef, useState } from "react";
import { formatTime } from "@/lib/playback";
import useTvFocusable from "@/tv/useTvFocusable";

// The timeline. Remote: focus it and press left/right to seek by `step` seconds (it keeps
// left/right; up/down leave it). Mouse and touch: press or drag anywhere on it; the time
// under the pointer shows while dragging and is applied on release.
export default function SeekBar({ current, duration, buffered = 0, step, onSeek, onActivity }) {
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
