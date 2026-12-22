import { useNavigate } from "react-router";
import PlayArrow from "@mui/icons-material/PlayArrow";
import InfoOutlined from "@mui/icons-material/InfoOutlined";
import { mediaUrl } from "@/api/catalog";
import { newRoomPath } from "@/lib/rooms";
import { FocusContext } from "@/tv/navigation";
import TvButton from "@/tv/TvButton";
import useTvFocusable from "@/tv/useTvFocusable";
import { primaryButton, secondaryButton } from "./styles";

export const HERO_FOCUS_KEY = "HERO";
const TOP_OF_PAGE = { block: "end", inline: "nearest", behavior: "smooth" };

// Big featured banner for the movie the server picked (GET /api/v1/home `hero`).
export default function Hero({ movie, onSelect }) {
  return movie ? <HeroBanner movie={movie} onSelect={onSelect} /> : <div className="h-32" />;
}

function HeroBanner({ movie, onSelect }) {
  const navigate = useNavigate();
  const { ref, focusKey } = useTvFocusable({ focusKey: HERO_FOCUS_KEY, saveLastFocusedChild: true });

  return (
    <section className="relative flex h-[75vh] min-h-[28rem] items-end">
      <img src={mediaUrl(movie.backdrop)} alt="" className="absolute inset-0 h-full w-full object-cover" />
      <div className="absolute inset-0 bg-gradient-to-r from-black/90 via-black/50 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-neutral-950 to-transparent" />

      <div className="relative max-w-2xl space-y-4 px-6 pb-24 md:px-12">
        <h1 className="text-4xl font-bold text-white drop-shadow md:text-6xl">{movie.title}</h1>
        <p className="text-neutral-200">
          <span className="font-semibold text-green-400">★ {movie.rating}</span> · {movie.year}
          {movie.runtime && ` · ${Math.floor(movie.runtime / 60)}h ${movie.runtime % 60}m`}
          {movie.certification && ` · ${movie.certification}`} · {movie.genres.slice(0, 3).join(", ")}
        </p>
        <p className="line-clamp-3 text-lg text-neutral-200">{movie.summary}</p>

        <FocusContext.Provider value={focusKey}>
          <div ref={ref} className="flex gap-3 pt-2">
            {movie.trailer && (
              <TvButton
                focusKey="HERO_TRAILER"
                scrollOptions={TOP_OF_PAGE}
                className={primaryButton}
                onClick={() => navigate(newRoomPath(movie.trailer.url))}
              >
                <PlayArrow /> Watch trailer together
              </TvButton>
            )}
            <TvButton
              focusKey="HERO_INFO"
              scrollOptions={TOP_OF_PAGE}
              className={secondaryButton}
              onClick={() => onSelect(movie, "HERO_INFO")}
            >
              <InfoOutlined /> More info
            </TvButton>
          </div>
        </FocusContext.Provider>
      </div>
    </section>
  );
}

export function HeroSkeleton() {
  return <section className="h-[75vh] min-h-[28rem] animate-pulse bg-neutral-900" aria-busy="true" />;
}
