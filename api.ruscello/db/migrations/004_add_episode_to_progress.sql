-- Series: which episode the saved position is in. NULL for movies.
ALTER TABLE watch_progress ADD COLUMN season INTEGER;
ALTER TABLE watch_progress ADD COLUMN episode INTEGER;
