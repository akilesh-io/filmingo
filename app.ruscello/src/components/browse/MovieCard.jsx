import { useEffect, useRef, useState } from "react";
import { mediaUrl } from "@/api/catalog";
import useTvFocusable from "@/tv/useTvFocusable";
import Rating from "@/components/Rating";
import { useSetting } from "@/lib/settings";
import { CARD_HEIGHTS } from "./styles";
import TrailerPreview from "./TrailerPreview";

// Keep the focused card's row near the middle of the screen while moving through rows.
const CARD_SCROLL = { block: "center", inline: "nearest", behavior: "smooth" };
// How long a card must stay focused (or hovered) before its trailer starts: moving
// through a row shouldn't start a player on every card passed.
const PREVIEW_DELAY_MS = 1000;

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

// A movie card. Enter or click opens the movie (`onSelect(movie, focusKey)`). While a
// landscape card has focus or hover, its trailer plays over it (muted) when there is one.
export default function MovieCard({ movie, focusKey, onSelect, className = "" }) {
  const select = () => onSelect(movie, focusKey);
  const cardStyle = useSetting("cardStyle");
  // Failed images, counted per style: switching style starts from its first choice again.
  const [failures, setFailures] = useState({ cardStyle, count: 0 });
  const failed = failures.cardStyle === cardStyle ? failures.count : 0;
  const image = imageChoices(movie, cardStyle)[failed];
  const landscape = image ? image.landscape : cardStyle !== "poster";
  // Trailers preview on landscape cards only: a 16:9 video in a 2:3 poster would be mostly bars.
  const hasTrailer = landscape && Boolean(movie.trailer?.embed);

  const [preview, setPreview] = useState(false);
  const timer = useRef(null);
  const active = useRef({ focus: false, hover: false });
  const update = (change) => {
    Object.assign(active.current, change);
    const on = active.current.focus || active.current.hover;
    if (on && hasTrailer && !timer.current) {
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
    onFocus: () => update({ focus: true }),
    onBlur: () => update({ focus: false }),
  });

  return (
    <button
      ref={ref}
      type="button"
      onClick={select}
      onMouseEnter={() => update({ hover: true })}
      onMouseLeave={() => update({ hover: false })}
      aria-label={`${movie.title} (${movie.year}), rated ${movie.rating}`}
      className={`group relative shrink-0 overflow-hidden rounded-md bg-ink-800 text-left ${CARD_HEIGHTS[cardStyle]} ${
        landscape ? "aspect-video" : "aspect-[2/3]"
      } ${className}`}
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
      {preview && <TrailerPreview trailer={movie.trailer} />}

      {/* Landscape stills carry no title art: their title is always shown. Posters show it on focus. */}
      <div
        className={`absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/90 to-transparent p-2 pt-8 transition-opacity ${
          movie.progress?.duration > 0 ? "pb-3.5" : ""
        } ${
          landscape ? "" : "opacity-0 group-hover:opacity-100 group-data-[focused=true]:opacity-100"
        }`}
      >
        <p className={`font-semibold text-white ${landscape ? "line-clamp-1 text-sm md:text-base" : "line-clamp-2 text-sm"}`}>
          {movie.title}
        </p>
        <p className="text-xs text-muted">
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
  );
}
