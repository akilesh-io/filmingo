import { getSeason } from "@/api/catalog";

// Where a series continues: the episode in the saved progress, else the first episode of
// the first season. { season, episode } or null when it has no seasons yet.
export function startingEpisode(series, progress) {
  if (progress?.season != null) return { season: progress.season, episode: progress.episode };
  const first = series.seasons?.[0];
  return first ? { season: first.number, episode: 1 } : null;
}

// The episode after `season`/`episode`: the next one in its season, else the first of the
// next season. null after the last aired episode.
export async function findNextEpisode(series, season, episode) {
  const { episodes } = await getSeason(series.id, season);
  const laterInSeason = episodes.find((e) => e.episode > episode);
  if (laterInSeason) return laterInSeason;
  const nextSeason = series.seasons.find((s) => s.number > season);
  if (!nextSeason) return null;
  const next = await getSeason(series.id, nextSeason.number);
  return next.episodes[0] ?? null;
}
