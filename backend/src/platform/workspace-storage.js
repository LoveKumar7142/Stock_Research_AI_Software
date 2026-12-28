import path from "node:path";
import { connect } from "../infrastructure/sqlite.js";

const PRIVATE_SCHEMA = `
CREATE TABLE IF NOT EXISTS watchlist(isin TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS broker_profiles(id INTEGER PRIMARY KEY,name TEXT NOT NULL COLLATE NOCASE UNIQUE,template TEXT NOT NULL,portal TEXT NOT NULL DEFAULT '',provider TEXT NOT NULL DEFAULT 'custom');
CREATE TABLE IF NOT EXISTS broker_preference(id INTEGER PRIMARY KEY CHECK(id=1),profile_id INTEGER REFERENCES broker_profiles(id));
INSERT OR IGNORE INTO broker_preference VALUES(1,NULL);
CREATE TABLE IF NOT EXISTS broker_stock_links(profile_id INTEGER NOT NULL REFERENCES broker_profiles(id),isin TEXT NOT NULL,url TEXT NOT NULL,PRIMARY KEY(profile_id,isin));
CREATE TABLE IF NOT EXISTS automation_setup(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL DEFAULT 0,plan TEXT,monitoring INTEGER NOT NULL DEFAULT 0,checked TEXT,check_key TEXT,report TEXT,issue TEXT);
INSERT OR IGNORE INTO automation_setup(id) VALUES(1);
CREATE TABLE IF NOT EXISTS workspace_meta(key TEXT PRIMARY KEY,value TEXT NOT NULL);
`;

export function legacyOwner(marketStore) {
  return marketStore.get(
    "SELECT value FROM platform_settings WHERE key='legacy_owner'",
  )?.value;
}

export function openWorkspaceStore(filename, marketFilename, copyLegacy) {
  const db = connect(filename);
  db.db.exec(PRIVATE_SCHEMA);
  db.run("ATTACH DATABASE ? AS market_data", path.resolve(marketFilename));
  for (const table of ["instruments", "sessions", "candles", "meta"])
    db.db.exec(
      `CREATE TEMP VIEW ${table} AS SELECT * FROM market_data.${table}`,
    );
  if (
    copyLegacy &&
    !db.get("SELECT value FROM workspace_meta WHERE key='legacy_migrated'")
  ) {
    db.transaction(() => {
      for (const table of [
        "watchlist",
        "broker_profiles",
        "broker_stock_links",
        "broker_preference",
        "automation_setup",
      ]) {
        db.run("DELETE FROM " + table);
        db.run(`INSERT INTO ${table} SELECT * FROM market_data.${table}`);
      }
      db.run("INSERT INTO workspace_meta VALUES('legacy_migrated','1')");
    });
  }
  return db;
}

export function migrateWorkspaceReplay(
  workspaceStore,
  replayStore,
  legacyStore,
  copyLegacy,
) {
  if (
    copyLegacy &&
    !workspaceStore.get(
      "SELECT value FROM workspace_meta WHERE key='legacy_replay_migrated'",
    )
  ) {
    replayStore.transaction(() => {
      for (const table of [
        "positions",
        "orders",
        "commands",
        "activity",
        "provider_reports",
        "runs",
        "account",
      ])
        replayStore.run("DELETE FROM " + table);
      for (const table of [
        "account",
        "runs",
        "orders",
        "positions",
        "activity",
        "commands",
        "provider_reports",
      ]) {
        for (const row of legacyStore.all("SELECT * FROM " + table)) {
          const keys = Object.keys(row);
          replayStore.run(
            `INSERT INTO ${table}(${keys.join(",")}) VALUES(${keys.map(() => "?").join(",")})`,
            ...keys.map((k) => row[k]),
          );
        }
      }
    });
    workspaceStore.run(
      "INSERT INTO workspace_meta VALUES('legacy_replay_migrated','1')",
    );
  }
}
