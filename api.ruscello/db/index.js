// SQLite database, using Node's built-in `node:sqlite` (no native dependency).
//
// The file lives at DB_PATH (default: data/filmingo.db). Opening it applies any
// pending migrations from db/migrations, so `require("./db")` gives a ready database.
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { instrumentDatabase } = require("../lib/requestLog");

// Minimal migration runner.
//
// Migrations are files in db/migrations named `<number>_<name>.sql`, e.g. `001_create_rooms.sql`.
// They run in numeric order, each in its own transaction. The number of the last applied
// migration is stored in `PRAGMA user_version`, so each file runs exactly once.
// Never edit a migration that has already run anywhere; add a new one instead.
const MIGRATION_FILE = /^(\d+)_[\w-]+\.sql$/;

function listMigrations(dir) {
  if (!fs.existsSync(dir)) return [];
  const migrations = fs
    .readdirSync(dir)
    .map((file) => {
      const match = MIGRATION_FILE.exec(file);
      return match && { version: Number(match[1]), file, fullPath: path.join(dir, file) };
    })
    .filter(Boolean)
    .sort((a, b) => a.version - b.version);

  for (let i = 1; i < migrations.length; i++) {
    if (migrations[i].version === migrations[i - 1].version) {
      throw new Error(`Duplicate migration number ${migrations[i].version}: ${migrations[i - 1].file}, ${migrations[i].file}`);
    }
  }
  return migrations;
}

function migrate(db, dir) {
  const current = db.prepare("PRAGMA user_version").get().user_version;
  const pending = listMigrations(dir).filter((m) => m.version > current);

  for (const m of pending) {
    const sql = fs.readFileSync(m.fullPath, "utf8");
    db.exec("BEGIN");
    try {
      db.exec(sql);
      db.exec(`PRAGMA user_version = ${m.version}`);
      db.exec("COMMIT");
      console.log(`[db] applied migration ${m.file}`);
    } catch (err) {
      db.exec("ROLLBACK");
      throw new Error(`[db] migration ${m.file} failed: ${err.message}`, { cause: err });
    }
  }
  return pending.length;
}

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
