// SQLite database, using Node's built-in `node:sqlite` (no native dependency).
//
// The file lives at DB_PATH (default: data/filmingo.db). Opening it applies any
// pending migrations from db/migrations, so `require("./db")` gives a ready database.
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { migrate } = require("./migrate");
const { instrumentDatabase } = require("../lib/requestLog");

const DB_PATH = process.env.DB_PATH || path.join(__dirname, "..", "data", "filmingo.db");

if (DB_PATH !== ":memory:") {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
}

const db = new DatabaseSync(DB_PATH);

// WAL lets reads run alongside a write; wait up to 5 s on a locked database instead of failing.
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;
`);

migrate(db, path.join(__dirname, "migrations"));

// Queries run while handling a request show in its log (lib/requestLog.js).
instrumentDatabase(db);

// Run `fn` inside a transaction: commit if it returns, roll back if it throws.
function transaction(fn) {
  db.exec("BEGIN");
  try {
    const result = fn(db);
    db.exec("COMMIT");
    return result;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

function close() {
  if (db.isOpen) db.close();
}

module.exports = { db, transaction, close, DB_PATH };
