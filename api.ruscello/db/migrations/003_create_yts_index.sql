-- A local copy of the YTS catalogue, so search can filter on what the YTS API ignores
-- (language, year) and report real totals. Filled and refreshed by providers/ytsIndex.js.
-- `genres` and `qualities` are "|"-delimited ("|Action|Drama|") for LIKE '%|Action|%'.
-- YTS lists carry no download or like counts, so the ranks are positions in YTS's own
-- "most downloaded" and "most liked" orders, recorded while crawling them.
CREATE TABLE yts_movies (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  imdb_code TEXT,
  year INTEGER,
  rating REAL,
  language TEXT,
  genres TEXT NOT NULL,
  qualities TEXT NOT NULL,
  added_at INTEGER,
  popular_rank INTEGER,
  liked_rank INTEGER,
  summary TEXT NOT NULL,
  seen_at INTEGER NOT NULL
);
CREATE INDEX yts_movies_language ON yts_movies (language);
CREATE INDEX yts_movies_year ON yts_movies (year);
CREATE INDEX yts_movies_added_at ON yts_movies (added_at);
CREATE INDEX yts_movies_popular_rank ON yts_movies (popular_rank);
CREATE INDEX yts_movies_liked_rank ON yts_movies (liked_rank);

-- When each crawl last finished, as { name: value } (Unix ms).
CREATE TABLE sync_state (
  name TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
