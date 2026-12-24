import { useEffect, useEffectEvent, useState } from "react";
import { PlayIcon, XIcon } from "@primer/octicons-react";
import { mediaUrl } from "@/api/catalog";
import Rating from "@/components/Rating";
import { FocusContext, setFocus } from "@/tv/navigation";
import { getRemoteAction } from "@/tv/remoteKeys";
import TvButton from "@/tv/TvButton";
import useTvFocusable from "@/tv/useTvFocusable";

const COUNTDOWN_SECONDS = 10;
const PLAY_FOCUS_KEY = "UPNEXT_PLAY";

const button = "inline-flex items-center gap-2 whitespace-nowrap rounded px-4 py-2 text-sm font-semibold uppercase tracking-wider text-white";

// Shown during the credits and at the end of a movie: the next one to watch, which plays by
// itself after a countdown (stopped while `paused`, e.g. the credits are paused to read them).
// Play now starts it at once; the other button (`cancelLabel`) or Back puts the card away.
// It takes the remote (a focus boundary) while it shows, and gives it to `returnFocus` after.
export default function UpNextCard({ movie, onPlay, onCancel, cancelLabel = "Cancel", paused = false, returnFocus }) {
  const [secondsLeft, setSecondsLeft] = useState(COUNTDOWN_SECONDS);
  const { ref, focusKey } = useTvFocusable({ focusKey: "UPNEXT", isFocusBoundary: true });

  const giveFocusBack = useEffectEvent(() => returnFocus && setFocus(returnFocus));
  useEffect(() => {
    setFocus(PLAY_FOCUS_KEY);
    return () => giveFocusBack();
  }, []);

  useEffect(() => {
    if (paused) return;
    const timer = setInterval(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(timer);
  }, [paused]);

  const playWhenTimeIsUp = useEffectEvent(() => onPlay());
  useEffect(() => {
    if (secondsLeft === 0) playWhenTimeIsUp();
  }, [secondsLeft]);

  // Back cancels (before the page's Back handler, which skips handled keys).
  const onKey = useEffectEvent((e) => {
    if (e.defaultPrevented || getRemoteAction(e) !== "back") return;
    e.preventDefault();
    onCancel();
  });
  useEffect(() => {
    const listener = (e) => onKey(e);
    window.addEventListener("keydown", listener, true);
    return () => window.removeEventListener("keydown", listener, true);
  }, []);

  const elapsed = 1 - secondsLeft / COUNTDOWN_SECONDS;
  return (
    <div role="dialog" aria-label={`Up next: ${movie.title}`} className="absolute inset-x-4 bottom-36 z-40 md:inset-x-auto md:right-8 md:w-[34rem] short:bottom-28">
      <FocusContext.Provider value={focusKey}>
        <div ref={ref} className="flex gap-4 rounded-xl bg-ink-950/95 p-3 shadow-2xl ring-1 ring-white/10">
          <div className="relative aspect-video w-32 shrink-0 self-start overflow-hidden rounded-md bg-ink-800 md:w-44">
            <img src={mediaUrl(movie.thumb || movie.backdrop || movie.poster)} alt="" className="h-full w-full object-cover" />
            {/* Fills up as the countdown runs. */}
            <div className="absolute inset-x-0 bottom-0 h-1 bg-white/20">
              <div className="h-full bg-accent transition-[width] duration-1000 ease-linear" style={{ width: `${elapsed * 100}%` }} />
            </div>
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted">Up next{paused ? "" : ` in ${secondsLeft} s`}</p>
            <p className="line-clamp-2 font-semibold text-white md:text-lg">{movie.title}</p>
            <p className="text-sm text-muted">
              <Rating value={movie.rating} /> · {movie.year}
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <TvButton focusKey={PLAY_FOCUS_KEY} className={`${button} bg-accent hover:bg-accent-hover`} onClick={onPlay}>
                <PlayIcon size={16} /> Play now
              </TvButton>
              <TvButton focusKey="UPNEXT_CANCEL" className={`${button} bg-white/10 hover:bg-white/20`} onClick={onCancel}>
                <XIcon size={16} /> {cancelLabel}
              </TvButton>
            </div>
          </div>
        </div>
      </FocusContext.Provider>
    </div>
  );
}
