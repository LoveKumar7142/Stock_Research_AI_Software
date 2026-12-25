
        CREATE TABLE IF NOT EXISTS instruments (
          isin TEXT PRIMARY KEY, symbol TEXT NOT NULL, name TEXT NOT NULL, series TEXT NOT NULL,
          active INTEGER NOT NULL DEFAULT 1);
        CREATE INDEX IF NOT EXISTS by_symbol ON instruments(symbol COLLATE NOCASE);
        CREATE TABLE IF NOT EXISTS sessions (day TEXT PRIMARY KEY, digest TEXT NOT NULL, source TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS candles (
          isin TEXT NOT NULL, day TEXT NOT NULL REFERENCES sessions(day) ON DELETE CASCADE,
          open INTEGER NOT NULL, high INTEGER NOT NULL, low INTEGER NOT NULL, close INTEGER NOT NULL,
          previous INTEGER NOT NULL, volume INTEGER NOT NULL, PRIMARY KEY(day,isin));
        CREATE INDEX IF NOT EXISTS candle_history ON candles(isin,day);
        CREATE TABLE IF NOT EXISTS watchlist (isin TEXT PRIMARY KEY REFERENCES instruments(isin));
        CREATE TABLE IF NOT EXISTS broker_profiles (
          id INTEGER PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE, template TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS broker_preference (
          id INTEGER PRIMARY KEY CHECK(id=1), profile_id INTEGER REFERENCES broker_profiles(id));
        INSERT OR IGNORE INTO broker_preference VALUES(1,NULL);
        CREATE TABLE IF NOT EXISTS broker_stock_links (
          profile_id INTEGER NOT NULL REFERENCES broker_profiles(id), isin TEXT NOT NULL REFERENCES instruments(isin),
          url TEXT NOT NULL, PRIMARY KEY(profile_id,isin));
        CREATE TABLE IF NOT EXISTS meta (id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL,
          master_at TEXT, master_modified TEXT);
        INSERT OR IGNORE INTO meta VALUES(1,0,NULL,NULL);
        CREATE TABLE IF NOT EXISTS automation_setup (
          id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL DEFAULT 0, plan TEXT,
          monitoring INTEGER NOT NULL DEFAULT 0, checked TEXT, check_key TEXT, report TEXT, issue TEXT);
        INSERT OR IGNORE INTO automation_setup(id) VALUES(1);
        