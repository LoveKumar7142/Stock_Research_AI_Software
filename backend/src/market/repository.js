import { readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../infrastructure/environment.js";
import { connect } from "../infrastructure/sqlite.js";

export function marketDatabase(
  filename = process.env.DESK_MARKET_DB ||
    path.join(ROOT, "var", "markets.sqlite3"),
) {
  const store = connect(filename);
  store.db.exec(
    readFileSync(new URL("../data/market.sql", import.meta.url), "utf8"),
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
