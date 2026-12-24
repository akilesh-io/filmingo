// The viewer's personal data (single-user app, no accounts): "My list" and watch progress.
// A series has one saved position, in the episode last watched (`season`, `episode`).
const { db } = require("../db");

// Watched past this fraction counts as finished: it leaves "Continue watching".
const FINISHED_AT = 0.95;

const stmts = {
  listAdd: db.prepare(`
    INSERT INTO my_list (movie_id, movie, added_at) VALUES (?, ?, ?)
    ON CONFLICT (movie_id) DO UPDATE SET movie = excluded.movie`),
  listRemove: db.prepare("DELETE FROM my_list WHERE movie_id = ?"),
  listHas: db.prepare("SELECT 1 FROM my_list WHERE movie_id = ?"),
  list: db.prepare("SELECT movie FROM my_list ORDER BY added_at DESC LIMIT 50"),
  progressSave: db.prepare(`
    INSERT INTO watch_progress (movie_id, movie, download_id, position, duration, season, episode, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (movie_id) DO UPDATE SET movie = excluded.movie, download_id = excluded.download_id,
      position = excluded.position, duration = excluded.duration, season = excluded.season,
      episode = excluded.episode, updated_at = excluded.updated_at`),
  progressGet: db.prepare("SELECT download_id, position, duration, season, episode FROM watch_progress WHERE movie_id = ?"),
  progressRemove: db.prepare("DELETE FROM watch_progress WHERE movie_id = ?"),
  inProgress: db.prepare(`
    SELECT movie, position, duration, season, episode FROM watch_progress
    WHERE duration IS NULL OR position < duration * ${FINISHED_AT}
    ORDER BY updated_at DESC LIMIT 20`),
  lastWatched: db.prepare("SELECT movie FROM watch_progress ORDER BY updated_at DESC LIMIT 1"),
};

// Keep only Summary fields in snapshots (see providers/index.js).
const SUMMARY_FIELDS = ["id", "kind", "title", "year", "rating", "runtime", "genres", "summary", "certification", "poster", "backdrop", "thumb", "thumbLarge", "trailer"];
const snapshot = (movie) => JSON.stringify(Object.fromEntries(SUMMARY_FIELDS.map((k) => [k, movie[k] ?? null])));

module.exports = {
  addToList: (movie) => stmts.listAdd.run(movie.id, snapshot(movie), Date.now()),
  removeFromList: (movieId) => stmts.listRemove.run(movieId),
  list: () => stmts.list.all().map((r) => JSON.parse(r.movie)),

  saveProgress: (movie, { downloadId, position, duration, season, episode }) =>
    stmts.progressSave.run(movie.id, snapshot(movie), downloadId ?? null, position, duration ?? null, season ?? null, episode ?? null, Date.now()),
  removeProgress: (movieId) => stmts.progressRemove.run(movieId),
  // Movies started and not finished, most recent first, with { progress: { position, duration,
  // season, episode } } (season and episode for a series).
  continueWatching: () =>
    stmts.inProgress.all().map((r) => ({
      ...JSON.parse(r.movie),
      progress: { position: r.position, duration: r.duration, season: r.season, episode: r.episode },
    })),
  lastWatched: () => {
    const row = stmts.lastWatched.get();
    return row ? JSON.parse(row.movie) : null;
  },

  // The viewer's state for one movie.
  movieState(movieId) {
    const p = stmts.progressGet.get(movieId);
    const finished = p?.duration && p.position >= p.duration * FINISHED_AT;
    return {
      inList: Boolean(stmts.listHas.get(movieId)),
      progress:
        p && !finished
          ? { downloadId: p.download_id, position: p.position, duration: p.duration, season: p.season, episode: p.episode }
          : null,
    };
  },
};
