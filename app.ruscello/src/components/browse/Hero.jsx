import { InfoIcon } from "@primer/octicons-react";
import { mediaUrl } from "@/api/catalog";
import { FocusContext } from "@/tv/navigation";
import TvButton from "@/tv/TvButton";
import useTvFocusable from "@/tv/useTvFocusable";
import { primaryButton } from "./styles";
import Rating from "@/components/Rating";

export const HERO_FOCUS_KEY = "HERO";
const TOP_OF_PAGE = { block: "end", inline: "nearest", behavior: "smooth" };

// Big featured banner for the movie the server picked (GET /api/v1/home `hero`).
export default function Hero({ movie, onSelect }) {
  return movie ? <HeroBanner movie={movie} onSelect={onSelect} /> : <div className="h-32" />;
}

function HeroBanner({ movie, onSelect }) {
  const { ref, focusKey } = useTvFocusable({ focusKey: HERO_FOCUS_KEY, saveLastFocusedChild: true });

  return (
    // At least 75% of the screen (and 28rem), taller if the text needs it; pt-24 keeps the
    // text clear of the nav bar on short screens.
    <section className="relative flex min-h-[max(28rem,calc(75vh/var(--ui-zoom,1)))] items-end pt-24">
      {/* The sharp still; the backdrop (often blurred) if there's none or it fails. */}
      <img
        src={mediaUrl(movie.thumbLarge || movie.backdrop)}
        alt=""
        className="absolute inset-0 h-full w-full object-cover"
        onError={(e) => {
          const fallback = mediaUrl(movie.backdrop);
          if (movie.backdrop && e.currentTarget.src !== fallback) e.currentTarget.src = fallback;
        }}
      />
      <div className="absolute inset-0 bg-gradient-to-r from-black/90 via-black/50 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-ink-950 to-transparent" />

      <div className="relative max-w-2xl space-y-4 px-6 pb-24 md:px-12">
        <h1 className="text-4xl font-bold text-white drop-shadow md:text-6xl short:text-4xl">{movie.title}</h1>
        <p className="text-white/85">
          <Rating value={movie.rating} className="font-semibold text-muted" /> · {movie.year}
          {movie.kind === "series" && " · Series"}
          {movie.runtime && ` · ${Math.floor(movie.runtime / 60)}h ${movie.runtime % 60}m`}
          {movie.certification && ` · ${movie.certification}`} · {movie.genres.slice(0, 3).join(", ")}
        </p>
        <p className="line-clamp-3 text-lg text-white/85 short:line-clamp-2 short:text-base">{movie.summary}</p>

        <FocusContext.Provider value={focusKey}>
          <div ref={ref} className="flex gap-3 pt-2">
            <TvButton
              focusKey="HERO_INFO"
              scrollOptions={TOP_OF_PAGE}
              className={primaryButton}
              onClick={() => onSelect(movie, "HERO_INFO")}
            >
              <InfoIcon size={24} /> More info
            </TvButton>
          </div>
        </FocusContext.Provider>
      </div>
    </section>
  );
}

export function HeroSkeleton() {
  return <section className="h-[calc(75vh/var(--ui-zoom,1))] min-h-[28rem] animate-pulse bg-ink-900" aria-busy="true" />;
}
