-- Cached responses from third-party APIs (the YTS movie catalogue), keyed by request.
CREATE TABLE api_cache (
  key        TEXT PRIMARY KEY,           -- endpoint plus sorted query string
  body       TEXT NOT NULL,              -- JSON of the response's `data`
  fetched_at INTEGER NOT NULL            -- Unix time in ms
);

CREATE INDEX api_cache_fetched_at ON api_cache (fetched_at);
