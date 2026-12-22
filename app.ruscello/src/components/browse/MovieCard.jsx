import { mediaUrl } from "@/api/catalog";
import useTvFocusable from "@/tv/useTvFocusable";
import Rating from "@/components/Rating";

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
      className={`group relative shrink-0 overflow-hidden rounded-md bg-ink-800 text-left ${className}`}
    >
      <img
        src={mediaUrl(movie.poster)}
        alt=""
        loading="lazy"
        className="aspect-[2/3] w-full object-cover"
        onError={(e) => (e.currentTarget.style.visibility = "hidden")}
      />
      {movie.progress?.duration > 0 && (
        // "Continue watching": how far in.
        <div className="absolute inset-x-2 bottom-2 z-10 h-1 rounded bg-white/30">
          <div className="h-full rounded bg-accent" style={{ width: `${Math.min(100, (movie.progress.position / movie.progress.duration) * 100)}%` }} />
        </div>
      )}
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent p-2 pt-8 opacity-0 transition-opacity group-hover:opacity-100 group-data-[focused=true]:opacity-100">
        <p className="line-clamp-2 text-sm font-semibold text-white">{movie.title}</p>
        <p className="text-xs text-muted">
          {movie.year} · <Rating value={movie.rating} />
        </p>
      </div>
    </button>
  );
}
