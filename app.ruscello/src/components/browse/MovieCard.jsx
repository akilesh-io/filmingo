import { mediaUrl } from "@/api/catalog";
import useTvFocusable from "@/tv/useTvFocusable";

// Keep the focused card's row near the middle of the screen while moving through rows.
const CARD_SCROLL = { block: "center", inline: "nearest", behavior: "smooth" };

// A poster card. Enter or click opens the movie (`onSelect(movie, focusKey)`).
export default function MovieCard({ movie, focusKey, onSelect, className = "" }) {
  const select = () => onSelect(movie, focusKey);
  const { ref } = useTvFocusable({ focusKey, onEnterPress: select, scrollOptions: CARD_SCROLL });

  return (
    <button
      ref={ref}
      type="button"
      onClick={select}
      aria-label={`${movie.title} (${movie.year}), rated ${movie.rating}`}
      className={`group relative shrink-0 overflow-hidden rounded-md bg-neutral-800 text-left ${className}`}
    >
      <img
        src={mediaUrl(movie.poster)}
        alt=""
        loading="lazy"
        className="aspect-[2/3] w-full object-cover"
        onError={(e) => (e.currentTarget.style.visibility = "hidden")}
      />
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent p-2 pt-8 opacity-0 transition-opacity group-hover:opacity-100 group-data-[focused=true]:opacity-100">
        <p className="line-clamp-2 text-sm font-semibold text-white">{movie.title}</p>
        <p className="text-xs text-neutral-300">
          {movie.year} · ★ {movie.rating}
        </p>
      </div>
    </button>
  );
}
