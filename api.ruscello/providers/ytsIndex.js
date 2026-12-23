// A local copy of the YTS catalogue (the yts_movies table), so search can filter on what
// the YTS API ignores (language, year), sort by year, and give real totals.
//
// Kept up to date in the background:
// - a full crawl in YTS's "most downloaded" order, then in its "most liked" order, when the
//   last one is over FULL_CRAWL_EVERY_MS old (so on first start). Positions in those orders
//   become popular_rank and liked_rank, since YTS lists don't include the counts.
// - every hour, the newest additions, until a page of movies we already have.
// Search uses the index once the first "most downloaded" crawl has finished.
const { db, transaction } = require("../db");

const PAGE_SIZE = 50; // the YTS API maximum
const PARALLEL_REQUESTS = 4;
const FULL_CRAWL_EVERY_MS = 7 * 24 * 60 * 60 * 1000;
const CHECK_EVERY_MS = 60 * 60 * 1000;
const MAX_NEW_PAGES = 20;
const FIRST_RUN_DELAY_MS = 5000;

const ORDERS = {
  popular: { sortBy: "download_count", rankColumn: "popular_rank" },
  liked: { sortBy: "like_count", rankColumn: "liked_rank" },
};

const SORT_SQL = {
  popular: "popular_rank IS NULL, popular_rank, added_at DESC",
  liked: "liked_rank IS NULL, liked_rank, popular_rank IS NULL, popular_rank",
  latest: "added_at DESC",
  rating: "rating DESC, popular_rank IS NULL, popular_rank",
  year: "year DESC, popular_rank IS NULL, popular_rank",
};

const upsertMovie = db.prepare(`
  INSERT INTO yts_movies (id, title, imdb_code, year, rating, language, genres, qualities, added_at,
                          popular_rank, liked_rank, summary, seen_at)
  VALUES (:id, :title, :imdbCode, :year, :rating, :language, :genres, :qualities, :addedAt,
          :popularRank, :likedRank, :summary, :seenAt)
  ON CONFLICT (id) DO UPDATE SET
    title = excluded.title, imdb_code = excluded.imdb_code, year = excluded.year,
    rating = excluded.rating, language = excluded.language, genres = excluded.genres,
    qualities = excluded.qualities, added_at = excluded.added_at,
    popular_rank = COALESCE(excluded.popular_rank, yts_movies.popular_rank),
    liked_rank = COALESCE(excluded.liked_rank, yts_movies.liked_rank),
    summary = excluded.summary, seen_at = excluded.seen_at
`);
const selectExists = db.prepare("SELECT 1 FROM yts_movies WHERE id = ?");
const countMovies = db.prepare("SELECT COUNT(*) AS n FROM yts_movies");
const deleteNotSeenSince = db.prepare("DELETE FROM yts_movies WHERE seen_at < ?");
const selectState = db.prepare("SELECT value FROM sync_state WHERE name = ?");
const upsertState = db.prepare(`
  INSERT INTO sync_state (name, value) VALUES (?, ?)
  ON CONFLICT (name) DO UPDATE SET value = excluded.value
`);

function getState(name) {
  return Number(selectState.get(name)?.value ?? 0);
}

// "|720p|1080p|1080p.x265|": every quality, plus quality.x265 for HEVC files, as the YTS
// API's quality filter names them.
function qualitiesOf(m) {
  const qualities = new Set();
  for (const t of m.torrents ?? []) {
    qualities.add(t.quality);
    if (t.video_codec === "x265") qualities.add(`${t.quality}.x265`);
  }
  return `|${[...qualities].join("|")}|`;
}

// YTS has a few entries without a title or year; they're never worth listing.
function isListable(m) {
  return Boolean(m.title) && Boolean(m.year);
}

/**
 * @param {object} deps
 * @param {(params) => Promise<{movie_count, movies}>} deps.fetchList  one list_movies page
 * @param {(m) => object} deps.summary  a YTS movie as a Summary
 */
function createYtsIndex({ fetchList, summary }) {
  let running = false;

  function saveMovies(movies, ranks = {}) {
    const seenAt = Date.now();
    transaction(() => {
      movies.filter(isListable).forEach((m, i) => {
        upsertMovie.run({
          id: m.id,
          title: m.title,
          imdbCode: m.imdb_code || null,
          year: m.year,
          rating: m.rating ?? null,
          language: m.language || null,
          genres: `|${(m.genres ?? []).join("|")}|`,
          qualities: qualitiesOf(m),
          addedAt: m.date_uploaded_unix ? m.date_uploaded_unix * 1000 : null,
          popularRank: ranks.popular?.(i) ?? null,
          likedRank: ranks.liked?.(i) ?? null,
          summary: JSON.stringify(summary(m)),
          seenAt,
        });
      });
    });
  }

  // Every page of YTS's list in one order, a few requests at a time. Returns how many pages
  // failed (after one retry each).
  async function crawl(orderName) {
    const { sortBy, rankColumn } = ORDERS[orderName];
    const listPage = (page) => fetchList({ sort_by: sortBy, order_by: "desc", limit: PAGE_SIZE, page });
    const first = await listPage(1);
    const pageCount = Math.ceil(first.movie_count / PAGE_SIZE);
    console.log(`[yts-index] crawling ${pageCount} pages (${orderName})`);

    const savePage = (page, movies) => {
      const rankOf = (i) => (page - 1) * PAGE_SIZE + i + 1;
      saveMovies(movies, { [orderName]: rankOf });
    };
    savePage(1, first.movies ?? []);

    let nextPage = 2;
    let failed = 0;
    async function worker() {
      while (nextPage <= pageCount) {
        const page = nextPage++;
        try {
          savePage(page, (await listPage(page)).movies ?? []);
        } catch {
          try {
            await new Promise((resolve) => setTimeout(resolve, 2000));
            savePage(page, (await listPage(page)).movies ?? []);
          } catch (err) {
            failed++;
            console.warn(`[yts-index] page ${page} failed: ${err.message}`);
          }
        }
        if (page % 400 === 0) console.log(`[yts-index] ${orderName}: page ${page} of ${pageCount}`);
      }
    }
    await Promise.all(Array.from({ length: PARALLEL_REQUESTS }, worker));
    console.log(`[yts-index] ${orderName} crawl done: ${countMovies.get().n} movies, ${failed} pages failed (${rankColumn})`);
    return failed;
  }

  async function fullCrawl() {
    const startedAt = Date.now();
    const popularFailures = await crawl("popular");
    upsertState.run("popular_crawl", String(Date.now()));
    // Movies YTS no longer lists: only safe to drop after a crawl that missed no page.
    if (popularFailures === 0) deleteNotSeenSince.run(startedAt);
    await crawl("liked");
    upsertState.run("liked_crawl", String(Date.now()));
  }

  // The newest additions, page by page, until a page holds nothing new.
  async function addNewMovies() {
    let added = 0;
    for (let page = 1; page <= MAX_NEW_PAGES; page++) {
      const data = await fetchList({ sort_by: "date_added", order_by: "desc", limit: PAGE_SIZE, page });
      const movies = data.movies ?? [];
      const fresh = movies.filter((m) => !selectExists.get(m.id));
      saveMovies(movies);
      added += fresh.length;
      if (fresh.length === 0 || movies.length < PAGE_SIZE) break;
    }
    if (added > 0) console.log(`[yts-index] added ${added} new movies`);
  }

  async function sync() {
    if (running) return;
    running = true;
    try {
      if (Date.now() - getState("popular_crawl") > FULL_CRAWL_EVERY_MS) await fullCrawl();
      else if (!getState("liked_crawl")) await crawl("liked").then(() => upsertState.run("liked_crawl", String(Date.now())));
      else await addNewMovies();
    } catch (err) {
      console.warn(`[yts-index] sync failed: ${err.message}`);
    } finally {
      running = false;
    }
  }

  function start() {
    setTimeout(sync, FIRST_RUN_DELAY_MS).unref();
    setInterval(sync, CHECK_EVERY_MS).unref();
  }

  function isReady() {
    return getState("popular_crawl") > 0;
  }

  function status() {
    return { movies: countMovies.get().n, ready: isReady(), syncing: running, lastFullCrawl: getState("popular_crawl") || null };
  }

  // Search the index: every filter, real totals. Same arguments and result as a provider's
  // catalog.search.
  function search({ query, genre, quality, minRating, year, language, sort = "popular" }, page = 1) {
    const where = [];
    const params = [];
    if (query && /^tt\d{5,10}$/i.test(query)) {
      where.push("imdb_code = ?");
      params.push(query.toLowerCase());
    } else if (query) {
      where.push("title LIKE ? ESCAPE '\\'");
      params.push(`%${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    }
    if (genre) {
      where.push("genres LIKE ?");
      params.push(`%|${genre}|%`);
    }
    if (quality) {
      where.push("qualities LIKE ?");
      params.push(`%|${quality}|%`);
    }
    if (minRating) {
      where.push("rating >= ?");
      params.push(minRating);
    }
    if (year) {
      where.push("year = ?");
      params.push(year);
    }
    if (language) {
      where.push("language = ?");
      params.push(language);
    }
    const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
    const orderSql = SORT_SQL[sort] ?? SORT_SQL.popular;

    const total = db.prepare(`SELECT COUNT(*) AS n FROM yts_movies ${whereSql}`).get(...params).n;
    const rows = db
      .prepare(`SELECT summary FROM yts_movies ${whereSql} ORDER BY ${orderSql} LIMIT ? OFFSET ?`)
      .all(...params, PAGE_SIZE, (page - 1) * PAGE_SIZE);
    return { items: rows.map((row) => JSON.parse(row.summary)), total, hasMore: page * PAGE_SIZE < total };
  }

  return { start, isReady, status, search };
}

module.exports = { createYtsIndex };
