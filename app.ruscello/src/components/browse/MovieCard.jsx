import { useEffect, useRef, useState } from "react";
import { mediaUrl } from "@/api/catalog";
import ListToggle from "./ListToggle";
import useTvFocusable from "@/tv/useTvFocusable";
import Rating from "@/components/Rating";
import { episodeLabel } from "@/lib/playback";
import { useSetting } from "@/lib/settings";
import { CARD_HEIGHTS } from "./styles";
import StillsPreview from "./StillsPreview";

// Keep the focused card's row near the middle of the screen while moving through rows.
const CARD_SCROLL = { block: "center", inline: "nearest", behavior: "smooth" };
// How long a card must stay focused (or hovered) before its preview starts loading: just
// enough to skip the cards a held arrow key passes over (it repeats every ~120 ms).
const PREVIEW_DELAY_MS = 150;

// Whether the user is on a remote or keyboard (tv/inputMode.js). With touch or a mouse a
// card's focus is left over from earlier, so only hover counts.
const usingKeys = () => document.documentElement.dataset.input === "keys";

// Cards are sized by height, and the width follows the image. The "cardStyle" setting picks
// the preferred shape, a 16:9 landscape still or the 2:3 poster, and the height that suits
// it; a movie without that shape uses the other at the same height, so rows stay aligned.
// (CARD_HEIGHTS, in ./styles.)
// Landscape card widths at the landscape heights' breakpoints, so `srcset` picks the light still on a
// 1080p TV and the large one on denser screens.
const LANDSCAPE_SIZES = "(min-width: 1536px) 341px, (min-width: 768px) 284px, 256px";

// The images a card can show, best first. Landscape: the sharp still (two sizes), then the
// backdrop (often blurred). Poster: the 2:3 cover. The preferred shape goes first; a failed
// image moves to the next.
function imageChoices(movie, cardStyle) {
  const landscape = [];
  if (movie.thumb) {
    const srcSet = movie.thumbLarge ? `${mediaUrl(movie.thumb)} 350w, ${mediaUrl(movie.thumbLarge)} 1280w` : undefined;
    landscape.push({ src: mediaUrl(movie.thumb), srcSet, landscape: true });
  }
  if (movie.backdrop) landscape.push({ src: mediaUrl(movie.backdrop), landscape: true });
  const poster = movie.poster ? [{ src: mediaUrl(movie.poster), landscape: false }] : [];
  return cardStyle === "poster" ? [...poster, ...landscape] : [...landscape, ...poster];
}

// A movie card. Enter or click opens the movie (`onSelect(movie, focusKey)`).
// Pointed at with a mouse (desktop) or focused with the remote (TV), the card grows and,
// after a moment, plays its stills as a short clip (StillsPreview). A mouse also gets a My
// list button in the corner (ListToggle). Phones have no hover: a tap opens the movie.
export default function MovieCard({ movie, focusKey, onSelect, className = "" }) {
  const select = () => onSelect(movie, focusKey);
  const cardStyle = useSetting("cardStyle");
  // Failed images, counted per style: switching style starts from its first choice again.
  const [failures, setFailures] = useState({ cardStyle, count: 0 });
  const failed = failures.cardStyle === cardStyle ? failures.count : 0;
  const image = imageChoices(movie, cardStyle)[failed];
  const landscape = image ? image.landscape : cardStyle !== "poster";

  // Grown: pointed at with a mouse, or focused while on a remote or keyboard. The stills
  // preview starts once it has stayed grown for PREVIEW_DELAY_MS.
  const [grown, setGrown] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [preview, setPreview] = useState(false);
  const timer = useRef(null);
  const active = useRef({ focus: false, hover: false });
  const update = (change) => {
    Object.assign(active.current, change);
    const on = active.current.focus || active.current.hover;
    setGrown(on);
    setHovered(active.current.hover);
    if (on && !timer.current) {
      timer.current = setTimeout(() => setPreview(true), PREVIEW_DELAY_MS);
    } else if (!on) {
      clearTimeout(timer.current);
      timer.current = null;
      setPreview(false);
    }
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  const { ref } = useTvFocusable({
    focusKey,
    onEnterPress: select,
    scrollOptions: CARD_SCROLL,
    onFocus: () => update({ focus: usingKeys() }),
    onBlur: () => update({ focus: false }),
  });

  // The card and its My list button grow together; hover covers both, so moving onto the
  // button keeps the card grown.
  return (
    <div
      onPointerEnter={(e) => e.pointerType === "mouse" && update({ hover: true })}
      onPointerLeave={() => update({ hover: false })}
      className={`relative shrink-0 transition-[scale] duration-300 ${grown ? "z-10 scale-110" : ""} ${className}`}
    >
      <button
        ref={ref}
        type="button"
        onClick={select}
        aria-label={`${movie.title} (${movie.year}), rated ${movie.rating}`}
        className={`grows-on-focus group relative block overflow-hidden rounded-md bg-ink-800 text-left ${CARD_HEIGHTS[cardStyle]} ${
          landscape ? "aspect-video" : "aspect-[2/3]"
        }`}
      >
        {image && (
          <img
            key={image.src}
            src={image.src}
            srcSet={image.srcSet}
            sizes={image.srcSet ? LANDSCAPE_SIZES : undefined}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover"
            onError={() => setFailures({ cardStyle, count: failed + 1 })}
          />
        )}
        {preview && <StillsPreview movie={movie} />}
        {movie.kind === "series" && (
          <span className="absolute left-2 top-2 z-10 rounded-sm bg-ink-950/80 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white">
            Series
          </span>
        )}

        {/* Landscape stills carry no title art: their title is always shown. Posters show it when grown. */}
        <div
          className={`absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/90 to-transparent p-2 pt-8 transition-opacity ${
            movie.progress?.duration > 0 ? "pb-3.5" : ""
          } ${
            landscape || grown ? "" : "opacity-0"
          }`}
        >
          <p className={`font-semibold text-white ${landscape ? "line-clamp-1 text-sm md:text-base" : "line-clamp-2 text-sm"}`}>
            {movie.title}
          </p>
          <p className="text-xs text-muted">
            {/* Continue watching: the episode a series stopped in. */}
            {movie.progress?.season != null && `${episodeLabel(movie.progress.season, movie.progress.episode)} · `}
            {movie.year} · <Rating value={movie.rating} />
          </p>
        </div>
        {movie.progress?.duration > 0 && (
          // "Continue watching": how far in. Always visible, under the title.
          <div className="absolute inset-x-2 bottom-1 z-20 h-1 rounded bg-white/30">
            <div
              className="h-full rounded bg-accent"
              style={{ width: `${Math.min(100, (movie.progress.position / movie.progress.duration) * 100)}%` }}
            />
          </div>
        )}
      </button>
      {hovered && <ListToggle movie={movie} />}
    </div>
  );
}
