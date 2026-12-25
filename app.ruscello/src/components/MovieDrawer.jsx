import { Suspense, use, useEffect, useEffectEvent, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { toast } from "sonner";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  GlobeIcon,
  PlayIcon,
  PlusIcon,
  XIcon,
} from "@primer/octicons-react";
import { MovieRowSkeleton, MovieRowView } from "@/components/MovieCards";
import { ErrorBoundary, primaryButton, secondaryButton, TvButton, Rating } from "@/components/ui";
import { addToList, getMovie, getMyState, getSeason, getSimilar, mediaUrl, removeFromList } from "@/lib/api";
import { useMovieDrawer } from "@/lib/hooks";
import {
  canPlay,
  episodeLabel,
  formatTime,
  pickDownload,
  progressStreamId,
  streamProgressId,
  watchEpisodePath,
  watchOnlinePath,
  watchPath,
  startingEpisode,
} from "@/lib/playback";
import { FocusContext, setFocus, getRemoteAction, useTvFocusable } from "@/lib/tv";

const DRAWER_FOCUS_KEY = "DETAILS_DRAWER";
const ACTIONS_FOCUS_KEY = "DETAILS_ACTIONS";
// The main buttons show the drawer from its top: the title above them stays in view, and
// they never sit level with the floating Close (Up only moves to what's entirely above).
const SCROLL_TO_DRAWER_TOP = {
  scrollOptions: false,
  onFocus: (layout) => layout.node?.closest("[data-drawer-panel]")?.scrollTo({ top: 0, behavior: "smooth" }),
};

// A movie's details, in a drawer that slides up over the current page (`?movie=<id>`, see
// lib/hooks.js). It's a focus boundary, so the remote stays inside; Back, Close or a
// click outside it closes it, and focus returns to the card that opened it.
export default function MovieDrawer() {
  const { movieId } = useMovieDrawer();
  return movieId ? <Drawer id={movieId} /> : null;
}

function Drawer({ id }) {
  const { returnFocus, showMovie, close } = useMovieDrawer();
  const { ref, focusKey } = useTvFocusable({ focusKey: DRAWER_FOCUS_KEY, isFocusBoundary: true });
  const panelRef = useRef(null);

  // While open, the page behind doesn't scroll. On closing, focus goes back where it was.
  useEffect(() => {
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
      if (returnFocus) setFocus(returnFocus);
    };
    // Only on opening and closing: returnFocus doesn't change while it's open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A new movie (also from More like this) starts at the top, on its Play button.
  useEffect(() => {
    panelRef.current?.scrollTo(0, 0);
    setFocus(ACTIONS_FOCUS_KEY);
  }, [id]);

  // Back closes the drawer (before the page's own Back handler, which skips handled keys).
  const onKey = useEffectEvent((e) => {
    if (e.defaultPrevented || getRemoteAction(e) !== "back") return;
    e.preventDefault();
    close();
  });
  useEffect(() => {
    const listener = (e) => onKey(e);
    window.addEventListener("keydown", listener, true);
    return () => window.removeEventListener("keydown", listener, true);
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center px-2 sm:px-6 lg:px-12" role="dialog" aria-modal="true" aria-label="Movie details">
      <div className="absolute inset-0 animate-fade-in bg-black/70" onClick={close} />
      <FocusContext.Provider value={focusKey}>
        {/* The panel scrolls; navigation measures from it (it's positioned), so it accounts for that scroll. */}
        <div
          ref={(node) => {
            ref.current = node;
            panelRef.current = node;
          }}
          data-drawer-panel
          className="relative max-h-[calc(90vh/var(--ui-zoom,1))] w-full max-w-7xl animate-drawer-up overflow-y-auto overscroll-contain rounded-t-2xl bg-ink-950 pb-[env(safe-area-inset-bottom)] text-white shadow-2xl"
        >
          <div className="sticky top-0 z-20 flex h-0 justify-end">
            <TvButton
              focusKey="DETAILS_CLOSE"
              aria-label="Close"
              title="Close"
              className="round-focus mr-4 mt-4 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink-800/90 hover:bg-ink-700"
              onClick={close}
            >
              <XIcon size={24} />
            </TvButton>
          </div>
          <ErrorBoundary label="Couldn't load this movie" resetKeys={[id]} className="pt-20">
            <Suspense fallback={<div className="h-[calc(60vh/var(--ui-zoom,1))] animate-pulse bg-ink-900" aria-busy="true" />}>
              <Details id={id} onShowMovie={showMovie} />
            </Suspense>
          </ErrorBoundary>
        </div>
      </FocusContext.Provider>
    </div>
  );
}

function Details({ id, onShowMovie }) {
  // Opened on API streaming: watching online comes first.
  const preferOnline = useLocation().pathname === "/api-streaming";
  const movie = use(getMovie(id));
  const mine = use(getMyState(id));
  const { ref, focusKey } = useTvFocusable({ focusKey: ACTIONS_FOCUS_KEY, saveLastFocusedChild: true, ...SCROLL_TO_DRAWER_TOP });
  const hours = Math.floor(movie.runtime / 60);
  // A series plays episode by episode: the one it continues from, in the player last used.
  const isSeries = movie.kind === "series";
  const start = isSeries ? startingEpisode(movie, mine.progress) : null;
  const nextUp = start ? seriesEpisodeToPlay(movie, use(getSeason(id, start.season)), start, mine.progress) : null;

  return (
    <>
      <section className="relative">
        <img src={mediaUrl(movie.backdrop)} alt="" className="absolute inset-0 h-full w-full rounded-t-2xl object-cover opacity-40" />
        <div className="absolute inset-0 bg-gradient-to-r from-ink-950 via-ink-950/80 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-ink-950 to-transparent" />

        <div className="relative flex gap-10 px-6 pb-10 pt-16 md:px-12 md:pt-12">
          <img src={mediaUrl(movie.posterLarge || movie.poster)} alt="" className="hidden w-56 shrink-0 self-start rounded-lg shadow-2xl md:block" />
          <div className="max-w-3xl space-y-5">
            <h2 className="pr-12 text-3xl font-bold md:text-5xl short:text-2xl">{movie.title}</h2>
            <p className="text-lg text-muted">
              <Rating value={movie.rating} className="font-semibold text-muted" /> · {movie.year}
              {isSeries && ` · ${movie.seasons.length} ${movie.seasons.length === 1 ? "season" : "seasons"}`}
              {!isSeries && movie.runtime && ` · ${hours ? `${hours}h ` : ""}${movie.runtime % 60}m`}
              {movie.certification && ` · ${movie.certification}`}
              {movie.language && ` · ${movie.language.toUpperCase()}`}
            </p>
            <p className="text-muted/80">{movie.genres.join(" · ")}</p>

            <FocusContext.Provider value={focusKey}>
              <div ref={ref} className="flex flex-wrap gap-3">
                {isSeries ? (
                  nextUp && <SeriesPlayButton series={movie} nextUp={nextUp} progress={mine.progress} />
                ) : (
                  <PlayButtons movie={movie} progress={mine.progress} preferOnline={preferOnline} />
                )}
                <ListButton movieId={movie.id} inList={mine.inList} />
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

      {start && <SeriesEpisodes series={movie} start={start} progress={mine.progress} />}

      {(movie.streams?.length ?? 0) > 1 && (
        <OnlinePlayers players={movie.streams.map((stream) => ({ stream, path: watchOnlinePath(movie.id, stream.id) }))} />
      )}
      {(nextUp?.episode.streams.length ?? 0) > 1 && (
        <OnlinePlayers
          title={`Online players for ${episodeLabel(nextUp.episode.season, nextUp.episode.episode)}`}
          players={nextUp.episode.streams.map((stream) => ({
            stream,
            path: watchEpisodePath(movie.id, stream.id, nextUp.episode.season, nextUp.episode.episode),
          }))}
        />
      )}

      {movie.downloads.length > 0 && <Downloads movie={movie} />}

      <ErrorBoundary label="Couldn't load suggestions" resetKeys={[id]}>
        <Suspense fallback={<MovieRowSkeleton title="More like this" />}>
          <Suggestions id={id} onSelect={onShowMovie} />
        </Suspense>
      </ErrorBoundary>
    </>
  );
}

// Play the torrent (the best version this device can play) and watch online (the first
// embed player). Resume continues the way it was last watched, and that comes first;
// otherwise online comes first when the movie was opened from API streaming.
function PlayButtons({ movie, progress, preferOnline }) {
  const navigate = useNavigate();
  const streams = movie.streams ?? [];
  const resumeStream = progress && streams.find((s) => streamProgressId(s.id) === progress.downloadId);
  const stream = resumeStream ?? streams[0];
  const resumeDownload = progress && movie.downloads.find((d) => d.id === progress.downloadId && canPlay(d));
  const download = resumeDownload ?? pickDownload(movie.downloads);
  const resume = progress && `Resume from ${formatTime(progress.position)}`;

  const torrent = download && {
    key: "torrent",
    path: watchPath(movie.id, download.id),
    label: resume && !resumeStream ? resume : `Play ${download.quality}`,
    Icon: PlayIcon,
  };
  const online = stream && {
    key: "online",
    path: watchOnlinePath(movie.id, stream.id),
    label: resumeStream ? `${resume} online` : "Watch online",
    Icon: GlobeIcon,
  };
  const onlineFirst = resumeStream ? true : resumeDownload ? false : preferOnline || !torrent;
  const buttons = (onlineFirst ? [online, torrent] : [torrent, online]).filter(Boolean);

  return buttons.map(({ key, path, label, Icon }, i) => (
    <TvButton
      key={key}
      focusKey={i === 0 ? "DETAILS_PLAY" : "DETAILS_PLAY_ALT"}
      {...SCROLL_TO_DRAWER_TOP}
      className={i === 0 ? primaryButton : secondaryButton}
      onClick={() => navigate(path)}
    >
      <Icon size={24} /> {label}
    </TvButton>
  ));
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
    <TvButton focusKey="DETAILS_LIST" {...SCROLL_TO_DRAWER_TOP} className={secondaryButton} onClick={toggle}>
      {inList ? <CheckIcon size={24} /> : <PlusIcon size={24} />} My list
    </TvButton>
  );
}

// The episode a series' Play button starts, and in which player: the saved episode (else
// S1 E1), in the player last used (else the first). { episode, stream } or null.
function seriesEpisodeToPlay(series, season, start, progress) {
  const episode = season.episodes.find((e) => e.episode === start.episode) ?? season.episodes[0];
  if (!episode) return null;
  const lastPlayerId = progressStreamId(progress?.downloadId);
  const stream = episode.streams.find((s) => s.id === lastPlayerId) ?? episode.streams[0];
  return stream ? { episode, stream } : null;
}

// "Play S1 E1", or "Resume S2 E3 from 12:34" when that episode was started.
function SeriesPlayButton({ series, nextUp, progress }) {
  const navigate = useNavigate();
  const { episode, stream } = nextUp;
  const label = episodeLabel(episode.season, episode.episode);
  const startedThisOne = progress?.season === episode.season && progress.episode === episode.episode && progress.position >= 5;
  return (
    <TvButton
      focusKey="DETAILS_PLAY"
      {...SCROLL_TO_DRAWER_TOP}
      className={primaryButton}
      onClick={() => navigate(watchEpisodePath(series.id, stream.id, episode.season, episode.episode))}
    >
      <PlayIcon size={24} /> {startedThisOne ? `Resume ${label} from ${formatTime(progress.position)}` : `Play ${label}`}
    </TvButton>
  );
}

// Every embed player that has the movie (or the series' next episode), when there's more than
// one: "Watch online" plays the first (or the one last watched with), and these are the others
// to try when it doesn't work. A player that reports no playback (`events`) can't save the
// place or offer Up next. `players`: [{ stream, path }].
function OnlinePlayers({ players, title = "Online players" }) {
  const navigate = useNavigate();
  const { ref, focusKey } = useTvFocusable({ focusKey: "DETAILS_PLAYERS", saveLastFocusedChild: true });

  return (
    <section className="space-y-3 px-6 pb-10 md:px-12">
      <h2 className="text-xl font-semibold">{title}</h2>
      <FocusContext.Provider value={focusKey}>
        <ul ref={ref} className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {players.map(({ stream, path }) => (
            <li key={stream.id} className="flex items-center gap-4 rounded-lg bg-ink-900 p-4">
              <div className="min-w-0 flex-1">
                <p className="text-lg font-bold">{stream.name}</p>
                <p className="text-sm text-muted/80">{stream.events ? "Saves your place" : "Doesn't save your place"}</p>
              </div>
              <TvButton
                aria-label={`Watch online with ${stream.name}`}
                className="rounded-md bg-ink-800 p-3 hover:bg-ink-700"
                onClick={() => navigate(path)}
              >
                <PlayIcon size={24} />
              </TvButton>
            </li>
          ))}
        </ul>
      </FocusContext.Provider>
    </section>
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

// A series' episodes in the movie drawer: a row of seasons, then the chosen season's
// episodes. Picking an episode plays it in the player last used for the series (else the
// first). `start` is the episode the series continues from ({ season, episode }), whose
// season shows first; `progress` the saved place.
function SeriesEpisodes({ series, start, progress }) {
  const [season, setSeason] = useState(start.season);

  return (
    <section className="space-y-4 px-6 pb-10 md:px-12">
      <h2 className="text-xl font-semibold">Episodes</h2>
      {series.seasons.length > 1 && <SeasonPicker seasons={series.seasons} current={season} onPick={setSeason} />}
      <ErrorBoundary label="Couldn't load this season" resetKeys={[series.id, season]}>
        <Suspense fallback={<EpisodeListSkeleton />}>
          <EpisodeList key={season} series={series} season={season} progress={progress} current={start} />
        </Suspense>
      </ErrorBoundary>
    </section>
  );
}

function SeasonPicker({ seasons, current, onPick }) {
  const { ref, focusKey } = useTvFocusable({ focusKey: "DETAILS_SEASONS", saveLastFocusedChild: true });
  return (
    <FocusContext.Provider value={focusKey}>
      {/* Long-running series have dozens of seasons: the row scrolls sideways. */}
      <div ref={ref} className="no-scrollbar relative -mx-1 flex gap-2 overflow-x-auto px-1 py-1">
        {seasons.map((s) => (
          <TvButton
            key={s.number}
            focusKey={`DETAILS_SEASON_${s.number}`}
            aria-pressed={s.number === current}
            className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold ${
              s.number === current ? "bg-white text-ink-950" : "bg-white/10 text-white hover:bg-white/20"
            }`}
            onClick={() => onPick(s.number)}
          >
            {s.name}
          </TvButton>
        ))}
      </div>
    </FocusContext.Provider>
  );
}

function EpisodeList({ series, season, progress, current }) {
  const { episodes } = use(getSeason(series.id, season));
  const navigate = useNavigate();
  const { ref, focusKey } = useTvFocusable({ focusKey: `DETAILS_EPISODES_${season}`, saveLastFocusedChild: true });
  const lastPlayerId = progressStreamId(progress?.downloadId);

  if (episodes.length === 0) return <p className="text-muted">No episodes have aired yet.</p>;

  return (
    <FocusContext.Provider value={focusKey}>
      <ol ref={ref} className="grid gap-2 lg:grid-cols-2">
        {episodes.map((e) => {
          const stream = e.streams.find((s) => s.id === lastPlayerId) ?? e.streams[0];
          const isCurrent = e.season === current.season && e.episode === current.episode;
          const savedHere = isCurrent && progress?.season === e.season;
          const watched = savedHere && progress.duration > 0 ? progress.position / progress.duration : 0;
          const stoppedAt = savedHere && progress.position >= 5 ? progress.position : null;
          return (
            <li key={e.episode}>
              <TvButton
                aria-label={`Play episode ${e.episode}: ${e.title}`}
                disabled={!stream}
                className="flex w-full gap-4 rounded-lg p-2 text-left hover:bg-white/5 disabled:opacity-50"
                onClick={() => navigate(watchEpisodePath(series.id, stream.id, e.season, e.episode))}
              >
                <span className="relative aspect-video w-36 shrink-0 overflow-hidden rounded-md bg-ink-800 md:w-44">
                  {e.still && <img src={mediaUrl(e.still)} alt="" loading="lazy" className="h-full w-full object-cover" />}
                  <span className="absolute inset-0 flex items-center justify-center bg-black/20">
                    <span className="flex h-9 w-9 items-center justify-center rounded-full bg-black/60">
                      <PlayIcon size={18} />
                    </span>
                  </span>
                  {watched > 0 && (
                    <span className="absolute inset-x-1 bottom-1 h-1 rounded bg-white/30">
                      <span className="block h-full rounded bg-accent" style={{ width: `${Math.min(100, watched * 100)}%` }} />
                    </span>
                  )}
                </span>
                <span className="min-w-0 space-y-1 py-0.5">
                  <span className="block font-semibold text-white">
                    {e.episode}. {e.title}
                  </span>
                  <span className="block text-sm text-muted">{episodeFacts(e, stoppedAt)}</span>
                  {e.summary && <span className="line-clamp-2 text-sm text-muted/80">{e.summary}</span>}
                </span>
              </TvButton>
            </li>
          );
        })}
      </ol>
    </FocusContext.Provider>
  );
}

// "62m · 17 Apr 2011 · Stopped at 12:34"
function episodeFacts(e, stoppedAt) {
  const facts = [];
  if (e.runtime) facts.push(`${e.runtime}m`);
  if (e.airDate) facts.push(formatAirDate(e.airDate));
  if (stoppedAt != null) facts.push(`Stopped at ${formatTime(stoppedAt)}`);
  return facts.join(" · ");
}

// "2011-04-17" -> "17 Apr 2011"
function formatAirDate(date) {
  return new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function EpisodeListSkeleton() {
  return (
    <div className="grid gap-2 lg:grid-cols-2" aria-busy="true">
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="flex gap-4 p-2">
          <div className="aspect-video w-36 shrink-0 animate-pulse rounded-md bg-ink-800 md:w-44" />
          <div className="flex-1 space-y-2 py-1">
            <div className="h-4 w-2/3 animate-pulse rounded bg-ink-800" />
            <div className="h-3 w-1/3 animate-pulse rounded bg-ink-800" />
          </div>
        </div>
      ))}
    </div>
  );
}
