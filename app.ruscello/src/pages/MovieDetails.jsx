import { Suspense, use, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { ArrowDownIcon, ArrowLeftIcon, ArrowUpIcon, CheckIcon, CopyIcon, DownloadIcon, PlayIcon, PlusIcon } from "@primer/octicons-react";
import { addToList, getMovie, getMyState, getSimilar, mediaUrl, removeFromList } from "@/api/catalog";
import ErrorBoundary from "@/components/ErrorBoundary";
import { MovieRowSkeleton, MovieRowView } from "@/components/browse/MovieRow";
import { primaryButton, secondaryButton } from "@/components/browse/styles";
import { canPlay, formatTime, pickDownload, watchPath } from "@/lib/playback";
import { FocusContext, setFocus } from "@/tv/navigation";
import TvButton from "@/tv/TvButton";
import useBackKey from "@/tv/useBackKey";
import useTvFocusable from "@/tv/useTvFocusable";
import Rating from "@/components/Rating";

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
    <div className="min-h-screen bg-ink-950 pb-16 text-white">
      <ErrorBoundary label="Couldn't load this movie" resetKeys={[id]} className="pt-28">
        <Suspense fallback={<div className="h-[70vh] animate-pulse bg-ink-900" aria-busy="true" />}>
          <Details id={id} onBack={goBack} />
        </Suspense>
      </ErrorBoundary>
    </div>
  );
}

function Details({ id, onBack }) {
  const navigate = useNavigate();
  const movie = use(getMovie(id));
  const mine = use(getMyState(id));
  const { ref, focusKey } = useTvFocusable({ focusKey: ACTIONS_FOCUS_KEY, saveLastFocusedChild: true });
  const hours = Math.floor(movie.runtime / 60);

  return (
    <>
      <section className="relative">
        <img src={mediaUrl(movie.backdrop)} alt="" className="absolute inset-0 h-full w-full object-cover opacity-40" />
        <div className="absolute inset-0 bg-gradient-to-r from-ink-950 via-ink-950/80 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-ink-950 to-transparent" />

        <div className="relative flex gap-10 px-6 pb-12 pt-28 md:px-12">
          <img src={mediaUrl(movie.posterLarge || movie.poster)} alt="" className="hidden w-64 shrink-0 self-start rounded-lg shadow-2xl md:block" />
          <div className="max-w-3xl space-y-5">
            <h1 className="text-4xl font-bold md:text-5xl">{movie.title}</h1>
            <p className="text-lg text-muted">
              <Rating value={movie.rating} className="font-semibold text-muted" /> · {movie.year}
              {movie.runtime && ` · ${hours ? `${hours}h ` : ""}${movie.runtime % 60}m`}
              {movie.certification && ` · ${movie.certification}`}
              {movie.language && ` · ${movie.language.toUpperCase()}`}
            </p>
            <p className="text-muted/80">{movie.genres.join(" · ")}</p>

            <FocusContext.Provider value={focusKey}>
              <div ref={ref} className="flex flex-wrap gap-3">
                <PlayButton movie={movie} progress={mine.progress} />
                <ListButton movieId={movie.id} inList={mine.inList} />
                <TvButton focusKey="DETAILS_BACK" scrollOptions={TOP_OF_PAGE} className={secondaryButton} onClick={onBack}>
                  <ArrowLeftIcon size={24} /> Back
                </TvButton>
              </div>
            </FocusContext.Provider>

            {movie.description && <p className="text-lg leading-relaxed text-white/85">{movie.description}</p>}
            {movie.cast.length > 0 && (
              <p className="text-muted/80">
                <span className="text-muted/60">Cast: </span>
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

// Play (or Resume) the best version this device can play.
function PlayButton({ movie, progress }) {
  const navigate = useNavigate();
  const resumeDownload = progress && movie.downloads.find((d) => d.id === progress.downloadId && canPlay(d));
  const download = resumeDownload ?? pickDownload(movie.downloads);
  if (!download) return null;
  return (
    <TvButton
      focusKey="DETAILS_PLAY"
      scrollOptions={TOP_OF_PAGE}
      className={primaryButton}
      onClick={() => navigate(watchPath(movie.id, download.id))}
    >
      <PlayIcon size={24} /> {progress ? `Resume from ${formatTime(progress.position)}` : `Play ${download.quality}`}
    </TvButton>
  );
}

function ListButton({ movieId, inList: initial }) {
  // Shown at once; the server's answer (and refreshed home rows) follow.
  const [inList, setInList] = useState(initial);
  const toggle = async () => {
    setInList(!inList);
    try {
      await (inList ? removeFromList(movieId) : addToList(movieId));
      toast.success(inList ? "Removed from My list" : "Added to My list");
    } catch (err) {
      setInList(inList);
      toast.error(`Couldn't update My list: ${err.message}`);
    }
  };
  return (
    <TvButton focusKey="DETAILS_LIST" scrollOptions={TOP_OF_PAGE} className={secondaryButton} onClick={toggle}>
      {inList ? <CheckIcon size={24} /> : <PlusIcon size={24} />} My list
    </TvButton>
  );
}

function Downloads({ movie }) {
  const navigate = useNavigate();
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
            <li key={t.id} className="flex items-center gap-4 rounded-lg bg-ink-900 p-4">
              <div className="min-w-0 flex-1">
                <p className="text-lg font-bold">
                  {t.quality} <span className="text-sm font-normal capitalize text-muted/80">{t.kind}</span>
                </p>
                <p className="text-sm text-muted/80">
                  {t.size} · {t.codec} · {t.audioChannels} ch
                </p>
                <p className="text-sm">
                  <span className="inline-flex items-center gap-1 text-ok">
                    <ArrowUpIcon aria-label="Seeds" className="h-[0.9em] w-[0.9em]" />
                    {t.seeds}
                  </span>{" "}
                  <span className="ml-2 inline-flex items-center gap-1 text-muted/80">
                    <ArrowDownIcon aria-label="Peers" className="h-[0.9em] w-[0.9em]" />
                    {t.peers}
                  </span>
                </p>
              </div>
              {canPlay(t) && (
                <TvButton
                  aria-label={`Play ${t.quality} ${t.kind}`}
                  className="rounded-md bg-ink-800 p-3 hover:bg-ink-700"
                  onClick={() => navigate(watchPath(movie.id, t.id))}
                >
                  <PlayIcon size={24} />
                </TvButton>
              )}
              <TvButton
                aria-label={`Copy ${t.quality} ${t.kind} magnet link`}
                className="rounded-md bg-ink-800 p-3 hover:bg-ink-700"
                onClick={() => copyMagnet(t)}
              >
                <CopyIcon size={24} />
              </TvButton>
              <TvLink aria-label={`Download ${t.quality} ${t.kind} .torrent file`} href={mediaUrl(t.file)} className="rounded-md bg-ink-800 p-3 hover:bg-ink-700">
                <DownloadIcon size={24} />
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
