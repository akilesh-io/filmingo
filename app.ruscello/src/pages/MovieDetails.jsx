import { Suspense, use, useEffect } from "react";
import { useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import ArrowBack from "@mui/icons-material/ArrowBack";
import ContentCopy from "@mui/icons-material/ContentCopy";
import Download from "@mui/icons-material/Download";
import PlayArrow from "@mui/icons-material/PlayArrow";
import { getMovie, getSimilar, mediaUrl } from "@/api/catalog";
import ErrorBoundary from "@/components/ErrorBoundary";
import { MovieRowSkeleton, MovieRowView } from "@/components/browse/MovieRow";
import { primaryButton, secondaryButton } from "@/components/browse/styles";
import { newRoomPath } from "@/lib/rooms";
import { FocusContext, setFocus } from "@/tv/navigation";
import TvButton from "@/tv/TvButton";
import useBackKey from "@/tv/useBackKey";
import useTvFocusable from "@/tv/useTvFocusable";

const ACTIONS_FOCUS_KEY = "DETAILS_ACTIONS";
const TOP_OF_PAGE = { block: "end", inline: "nearest", behavior: "smooth" };

export default function MovieDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  // Back returns to wherever the user came from (Browse restores its focus), or Home.
  const goBack = () => (window.history.state?.idx > 0 ? navigate(-1) : navigate("/"));
  useBackKey(goBack);

  useEffect(() => {
    window.scrollTo(0, 0);
    setFocus(ACTIONS_FOCUS_KEY);
  }, [id]);

  return (
    <div className="min-h-screen bg-neutral-950 pb-16 text-white">
      <ErrorBoundary label="Couldn't load this movie" resetKeys={[id]}>
        <Suspense fallback={<div className="h-[70vh] animate-pulse bg-neutral-900" aria-busy="true" />}>
          <Details id={id} onBack={goBack} />
        </Suspense>
      </ErrorBoundary>
    </div>
  );
}

function Details({ id, onBack }) {
  const navigate = useNavigate();
  const movie = use(getMovie(id));
  const { ref, focusKey } = useTvFocusable({ focusKey: ACTIONS_FOCUS_KEY, saveLastFocusedChild: true });
  const hours = Math.floor(movie.runtime / 60);

  return (
    <>
      <section className="relative">
        <img src={mediaUrl(movie.backdrop)} alt="" className="absolute inset-0 h-full w-full object-cover opacity-40" />
        <div className="absolute inset-0 bg-gradient-to-r from-neutral-950 via-neutral-950/80 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-neutral-950 to-transparent" />

        <div className="relative flex gap-10 px-6 pb-12 pt-16 md:px-12">
          <img src={mediaUrl(movie.posterLarge || movie.poster)} alt="" className="hidden w-64 shrink-0 self-start rounded-lg shadow-2xl md:block" />
          <div className="max-w-3xl space-y-5">
            <h1 className="text-4xl font-bold md:text-5xl">{movie.title}</h1>
            <p className="text-lg text-neutral-300">
              <span className="font-semibold text-green-400">★ {movie.rating}</span> · {movie.year}
              {movie.runtime && ` · ${hours ? `${hours}h ` : ""}${movie.runtime % 60}m`}
              {movie.certification && ` · ${movie.certification}`}
              {movie.language && ` · ${movie.language.toUpperCase()}`}
            </p>
            <p className="text-neutral-400">{movie.genres.join(" · ")}</p>

            <FocusContext.Provider value={focusKey}>
              <div ref={ref} className="flex flex-wrap gap-3">
                {movie.trailer && (
                  <TvButton
                    focusKey="DETAILS_TRAILER"
                    scrollOptions={TOP_OF_PAGE}
                    className={primaryButton}
                    onClick={() => navigate(newRoomPath(movie.trailer.url))}
                  >
                    <PlayArrow /> Watch trailer together
                  </TvButton>
                )}
                <TvButton focusKey="DETAILS_BACK" scrollOptions={TOP_OF_PAGE} className={secondaryButton} onClick={onBack}>
                  <ArrowBack /> Back
                </TvButton>
              </div>
            </FocusContext.Provider>

            {movie.description && <p className="text-lg leading-relaxed text-neutral-200">{movie.description}</p>}
            {movie.cast.length > 0 && (
              <p className="text-neutral-400">
                <span className="text-neutral-500">Cast: </span>
                {movie.cast.map((c) => c.name).join(", ")}
              </p>
            )}
          </div>
        </div>
      </section>

      {movie.downloads.length > 0 && <Downloads movie={movie} />}

      <ErrorBoundary label="Couldn't load suggestions" resetKeys={[id]}>
        <Suspense fallback={<MovieRowSkeleton title="More like this" />}>
          <Suggestions id={id} onSelect={(m) => navigate(`/movie/${m.id}`)} />
        </Suspense>
      </ErrorBoundary>
    </>
  );
}

function Downloads({ movie }) {
  const { ref, focusKey } = useTvFocusable({ focusKey: "DETAILS_TORRENTS", saveLastFocusedChild: true });

  const copyMagnet = async (download) => {
    try {
      await navigator.clipboard.writeText(download.magnet);
      toast.success(`Magnet link copied (${download.quality} ${download.kind})`);
    } catch {
      toast.error("Couldn't copy: the clipboard isn't available here");
    }
  };

  return (
    <section className="space-y-3 px-6 pb-10 md:px-12">
      <h2 className="text-xl font-semibold">Torrents</h2>
      <FocusContext.Provider value={focusKey}>
        <ul ref={ref} className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {movie.downloads.map((t) => (
            <li key={t.id} className="flex items-center gap-4 rounded-lg bg-neutral-900 p-4">
              <div className="min-w-0 flex-1">
                <p className="text-lg font-bold">
                  {t.quality} <span className="text-sm font-normal capitalize text-neutral-400">{t.kind}</span>
                </p>
                <p className="text-sm text-neutral-400">
                  {t.size} · {t.codec} · {t.audioChannels} ch
                </p>
                <p className="text-sm">
                  <span className="text-green-400">▲ {t.seeds}</span> <span className="text-neutral-400">▼ {t.peers}</span>
                </p>
              </div>
              <TvButton
                aria-label={`Copy ${t.quality} ${t.kind} magnet link`}
                className="rounded-md bg-white/10 p-3 hover:bg-white/20"
                onClick={() => copyMagnet(t)}
              >
                <ContentCopy />
              </TvButton>
              <TvLink aria-label={`Download ${t.quality} ${t.kind} .torrent file`} href={mediaUrl(t.file)} className="rounded-md bg-white/10 p-3 hover:bg-white/20">
                <Download />
              </TvLink>
            </li>
          ))}
        </ul>
      </FocusContext.Provider>
    </section>
  );
}

function TvLink(props) {
  const { ref } = useTvFocusable();
  return <a ref={ref} rel="noreferrer" {...props} />;
}

function Suggestions({ id, onSelect }) {
  const { items } = use(getSimilar(id));
  return <MovieRowView rowKey={`similar_${id}`} title="More like this" movies={items} onSelect={onSelect} />;
}
