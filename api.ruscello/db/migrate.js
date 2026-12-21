// Minimal migration runner.
//
// Migrations are files in db/migrations named `<number>_<name>.sql`, e.g. `001_create_rooms.sql`.
// They run in numeric order, each in its own transaction. The number of the last applied
// migration is stored in `PRAGMA user_version`, so each file runs exactly once.
// Never edit a migration that has already run anywhere; add a new one instead.
const fs = require("node:fs");
const path = require("node:path");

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

module.exports = { migrate, listMigrations };
