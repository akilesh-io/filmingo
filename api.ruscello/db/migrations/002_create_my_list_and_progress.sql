-- Personal data for the (single) viewer: "My list" and where they stopped watching.
-- `movie` is a JSON snapshot of the movie summary, so these rows render without a
-- provider round-trip.
CREATE TABLE my_list (
  movie_id TEXT PRIMARY KEY,
  movie TEXT NOT NULL,
  added_at INTEGER NOT NULL
);
CREATE INDEX my_list_added_at ON my_list (added_at);

CREATE TABLE watch_progress (
  movie_id TEXT PRIMARY KEY,
  movie TEXT NOT NULL,
  download_id TEXT,
  position REAL NOT NULL,
  duration REAL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX watch_progress_updated_at ON watch_progress (updated_at);
