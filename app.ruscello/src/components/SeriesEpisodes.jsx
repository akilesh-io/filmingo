import { Suspense, use, useState } from "react";
import { useNavigate } from "react-router";
import { PlayIcon } from "@primer/octicons-react";
import { getSeason, mediaUrl } from "@/api/catalog";
import ErrorBoundary from "@/components/ErrorBoundary";
import { formatTime, progressStreamId, watchEpisodePath } from "@/lib/playback";
import { FocusContext } from "@/tv/navigation";
import TvButton from "@/tv/TvButton";
import useTvFocusable from "@/tv/useTvFocusable";

// A series' episodes in the movie drawer: a row of seasons, then the chosen season's
// episodes. Picking an episode plays it in the player last used for the series (else the
// first). `start` is the episode the series continues from ({ season, episode }), whose
// season shows first; `progress` the saved place.
export default function SeriesEpisodes({ series, start, progress }) {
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
