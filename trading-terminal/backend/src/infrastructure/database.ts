import { mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import mysql from "mysql2/promise";
import { randomUUID } from "node:crypto";
import { root } from "./environment.js";
export type Row = Record<string, any>;
export type Params = (string | number | null)[];
export interface Tx {
  rows: (s: string, p?: Params) => Promise<Row[]>;
  run: (s: string, p?: Params) => Promise<void>;
  one: (s: string, p?: Params) => Promise<Row | undefined>;
}
function tx(rows: Tx["rows"], run: Tx["run"]): Tx {
  return { rows, run, one: async (s, p) => (await rows(s, p))[0] };
}
let sqlite: DatabaseSync | undefined, pool: mysql.Pool | undefined;
let queue = Promise.resolve();
export async function transaction<T>(fn: (t: Tx) => Promise<T>, lock = true): Promise<T> {
  if (pool) {
    const c = await pool.getConnection();
    try {
      await c.beginTransaction();
      if (lock) await c.query("SELECT id FROM application_settings WHERE id='engine' FOR UPDATE");
      const out = await fn(
        tx(
          async (s, p = []) => (await c.query(s, p))[0] as Row[],
          async (s, p = []) => {
            await c.query(s, p);
          },
        ),
      );
      await c.commit();
      return out;
    } catch (e) {
      await c.rollback();
      throw e;
    } finally {
      c.release();
    }
  }
  const before = queue;
  let release!: () => void;
  queue = new Promise((r) => {
    release = r;
  });
  await before;
  try {
    const db = sqlite!;
    db.exec("BEGIN IMMEDIATE");
    try {
      const out = await fn(
        tx(
          async (s, p = []) => db.prepare(s).all(...p) as Row[],
          async (s, p = []) => {
            db.prepare(s).run(...p);
          },
        ),
      );
      db.exec("COMMIT");
      return out;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  } finally {
    release();
  }
}
export async function initDb() {
  const uri = process.env.MYSQL_URL;
  const migration = readFileSync(resolve(root, "backend/migrations/001_core.sql"), "utf8");
  if (uri) {
    const keyFile = process.env.MYSQL_SERVER_PUBLIC_KEY_FILE;
    pool = mysql.createPool({
      uri,
      ...(keyFile ? { serverPublicKey: readFileSync(keyFile, "utf8") } : {}),
    });
    for (const sql of migration
      .split(";")
      .map((x) => x.trim())
      .filter(Boolean)) {
      try {
        await pool.query(sql);
      } catch (e) {
        if ((e as { code?: string }).code !== "ER_DUP_KEYNAME") throw e;
      }
    }
    await pool.query("INSERT IGNORE INTO application_settings(id,value) VALUES ('engine','0')");
  } else {
    const file = process.env.TERMINAL_DB || resolve(root, "var/terminal.sqlite3");
    if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
    sqlite = new DatabaseSync(file);
    sqlite.exec("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=10000;");
    sqlite.exec(
      migration
        .replace(/DECIMAL\(20,4\)/g, "TEXT")
        .replace(/CREATE INDEX /g, "CREATE INDEX IF NOT EXISTS "),
    );
    sqlite.exec("INSERT OR IGNORE INTO application_settings(id,value) VALUES ('engine','0')");
  }
}
export async function closeDb() {
  await pool?.end();
  pool = undefined;
  sqlite?.close();
  sqlite = undefined;
}
export const uuid = randomUUID;
export async function audit(t: Tx, owner: string | null, action: string, detail: string) {
  await t.run("INSERT INTO audit_logs VALUES(?,?,?,?,?)", [uuid(), owner, action, detail, Date.now()]);
}
export async function setting(t: Tx, key: string, fallback: string) {
  return (await t.one("SELECT value FROM application_settings WHERE id=?", [key]))?.value ?? fallback;
}
export async function putSetting(t: Tx, key: string, v: string) {
  if (await t.one("SELECT id FROM application_settings WHERE id=?", [key]))
    await t.run("UPDATE application_settings SET value=? WHERE id=?", [v, key]);
  else await t.run("INSERT INTO application_settings VALUES(?,?)", [key, v]);
}
