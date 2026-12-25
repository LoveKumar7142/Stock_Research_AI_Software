import "./config.js";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { ROOT } from "./config.js";

export function connect(filename) {
  if (filename !== ":memory:")
    mkdirSync(path.dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec(
    "PRAGMA foreign_keys=ON; PRAGMA busy_timeout=20000; PRAGMA journal_mode=WAL;",
  );
  const store = {
    db,
    all: (sql, ...args) => db.prepare(sql).all(...args),
    get: (sql, ...args) => db.prepare(sql).get(...args),
    run: (sql, ...args) => db.prepare(sql).run(...args),
    transaction(fn) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const value = fn(store);
        if (value && typeof value.then === "function")
          throw new Error(
            "Do not hold SQLite transactions over network awaits.",
          );
        db.exec("COMMIT");
        return value;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    close: () => db.close(),
  };
  return store;
}

export function marketDatabase(
  filename = process.env.DESK_MARKET_DB ||
    path.join(ROOT, "var", "markets.sqlite3"),
) {
  const store = connect(filename);
  store.db.exec(
    readFileSync(new URL("./data/market.sql", import.meta.url), "utf8"),
  );
  store.transaction(() => {
    const columns = store
      .all("PRAGMA table_info(broker_profiles)")
      .map((r) => r.name);
    if (!columns.includes("portal"))
      store.db.exec(
        "ALTER TABLE broker_profiles ADD COLUMN portal TEXT NOT NULL DEFAULT ''",
      );
    if (!columns.includes("provider")) {
      store.db.exec(
        "ALTER TABLE broker_profiles ADD COLUMN provider TEXT NOT NULL DEFAULT 'custom'",
      );
      if (
        store.get("SELECT 1 FROM broker_profiles LIMIT 1") &&
        store.get("SELECT profile_id FROM broker_preference WHERE id=1")
          .profile_id === null
      ) {
        const key = store.run(
          "INSERT INTO broker_profiles(name,template,provider) VALUES('Groww','','groww')",
        ).lastInsertRowid;
        store.run(
          "UPDATE broker_preference SET profile_id=? WHERE id=1",
          Number(key),
        );
      }
    }
  });
  return store;
}
