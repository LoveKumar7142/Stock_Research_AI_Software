import { z } from "zod";
import {
  BY_KEY,
  RULES,
  FAMILIES,
  WINDOW,
  measure,
  percentiles,
} from "./indicators.js";
import { HttpError, requireThat } from "../infrastructure/errors.js";
import { round, mean } from "../infrastructure/numbers.js";
import { istDay } from "../infrastructure/time.js";
import { fetchMaster, fetchHistory } from "./exchange.js";

export const Scan = z
  .strictObject({
    algorithm: z.string().default("best"),
    isin: z.string().max(12).nullable().default(null),
    minimum: z.number().min(0).max(10000000).nullable().default(null),
    maximum: z.number().min(0).max(10000000).nullable().default(null),
    scope: z.enum(["all", "watchlist"]).default("all"),
  })
  .superRefine((body, ctx) => {
    if (body.algorithm !== "best" && !BY_KEY[body.algorithm])
      ctx.addIssue({ code: "custom", message: "Unknown algorithm." });
    if (
      body.minimum !== null &&
      body.maximum !== null &&
      body.minimum > body.maximum
    )
      ctx.addIssue({
        code: "custom",
        message: "Minimum price must be below the maximum.",
      });
  });
export const BASE = ` FROM instruments i LEFT JOIN candles c ON i.isin=c.isin AND c.day=(SELECT MAX(day) FROM sessions)
LEFT JOIN watchlist w ON w.isin=i.isin WHERE i.active=1 `;
export const COLUMNS = `i.isin,i.symbol,i.name,i.series,c.day,c.open,c.high,c.low,c.close,c.previous,c.volume,
 CASE WHEN c.previous>0 THEN 100.0*(c.close-c.previous)/c.previous END AS change,(w.isin IS NOT NULL) AS watched`;

export function continuous(rows, dates) {
  const keep = [];
  for (const [index, bar] of [...rows].reverse().entries()) {
    if (bar.day !== dates[index]) break;
    if (keep.length) {
      const previous = keep.at(-1).previous;
      if (
        !previous ||
        Math.abs(previous - bar.close) > Math.max(1, bar.close * 0.005)
      )
        break;
    }
    keep.push(bar);
  }
  return keep.reverse();
}
export class Market {
  constructor(store) {
    this.store = store;
    this.cache = null;
    this.stopped = false;
    this.job = { running: false, phase: "Idle", sessions: 0, issue: null };
    this.pending = Promise.resolve();
  }
  status() {
    const db = this.store,
      meta = db.get("SELECT * FROM meta");
    const dates = db.get(
      "SELECT COUNT(*) AS days, MIN(day) AS first_day, MAX(day) AS as_of FROM sessions",
    );
    const stats = db.get(
      `SELECT COUNT(*) AS quoted,COALESCE(SUM(close>previous AND previous>0),0) AS advancing,
      COALESCE(SUM(close<previous AND previous>0),0) AS declining,COALESCE(SUM(close=previous AND previous>0),0) AS unchanged
      FROM candles JOIN instruments USING(isin) WHERE active=1 AND day=?`,
      dates.as_of,
    );
    return {
      instruments: db.get(
        "SELECT COUNT(*) AS n FROM instruments WHERE active=1",
      ).n,
      watching: db.get(
        "SELECT COUNT(*) AS n FROM watchlist JOIN instruments USING(isin) WHERE active=1",
      ).n,
      ...dates,
      master_at: meta.master_at,
      master_modified: meta.master_modified,
      revision: meta.revision,
      replay: this.replayEnabled ?? process.env.DESK_ENABLE_REPLAY === "1",
      broker: !!process.env.UPSTOX_MARKET_TOKEN,
      source: "NSE CM final bhavcopy",
      job: { ...this.job },
      ...stats,
    };
  }
  stocks(input = {}) {
    const { q, view, page, size } = z
      .object({
        q: z.string().max(100).default(""),
        view: z
          .enum(["all", "gainers", "losers", "active", "watchlist"])
          .default("all"),
        page: z.coerce.number().int().min(1).max(100000).default(1),
        size: z.coerce.number().int().min(1).max(100).default(25),
      })
      .parse(input);
    let where = BASE;
    const params = [],
      term = q.trim().toUpperCase();
    if (term) {
      where +=
        " AND (instr(upper(i.symbol),?) OR instr(upper(i.name),?) OR instr(i.isin,?))";
      params.push(term, term, term);
    }
    const conditions = {
      gainers: "c.close>c.previous AND c.previous>0",
      losers: "c.close<c.previous",
      active: "c.volume>0",
      watchlist: "w.isin IS NOT NULL",
    };
    if (conditions[view]) where += " AND " + conditions[view];
    const order =
      ({
        gainers: "change DESC,",
        losers: "change ASC,",
        active: "c.volume DESC,",
      }[view] || "") +
      " CASE WHEN i.symbol=? THEN 0 WHEN instr(i.symbol,?)=1 THEN 1 ELSE 2 END,i.symbol,i.isin";
    return {
      total: this.store.get("SELECT COUNT(*) AS n" + where, ...params).n,
      items: this.store.all(
        "SELECT " +
          COLUMNS +
          where +
          " ORDER BY " +
          order +
          " LIMIT ? OFFSET ?",
        ...params,
        term,
        term,
        size,
        (page - 1) * size,
      ),
      page,
      size,
    };
  }
  stock(isin) {
    const row = this.store.get(
      "SELECT " + COLUMNS + BASE + " AND i.isin=?",
      isin,
    );
    requireThat(row, 404, "Stock is outside the current NSE equity directory.");
    return row;
  }
  detail(isin) {
    return {
      stock: this.stock(isin),
      history: this.store
        .all(
          "SELECT day,open,high,low,close,previous,volume FROM candles WHERE isin=? ORDER BY day DESC LIMIT ?",
          isin,
          WINDOW,
        )
        .reverse(),
    };
  }
  watch(isin, enabled) {
    this.stock(isin);
    this.store.run(
      enabled
        ? "INSERT OR IGNORE INTO watchlist VALUES(?)"
        : "DELETE FROM watchlist WHERE isin=?",
      isin,
    );
    return { enabled };
  }
  analysis() {
    const db = this.store,
      revision = db.get("SELECT revision FROM meta").revision;
    if (this.cache?.revision === revision) return this.cache;
    const dates = db
      .all("SELECT day FROM sessions ORDER BY day DESC LIMIT ?", WINDOW)
      .map((r) => r.day);
    const equity = Object.fromEntries(
      db.all("SELECT " + COLUMNS + BASE).map((r) => [r.isin, r]),
    );
    const byStock = {};
    if (dates.length)
      for (const row of db.all(
        `SELECT c.* FROM candles c JOIN instruments i USING(isin) WHERE i.active=1 AND c.day>=? ORDER BY c.day`,
        dates.at(-1),
      ))
        (byStock[row.isin] ??= []).push(row);
    const raw = {},
      counts = {},
      ranks = {};
    for (const [isin, rows] of Object.entries(byStock)) {
      const recent = continuous(rows, dates);
      raw[isin] = measure(recent);
      counts[isin] = recent.length;
    }
    for (const rule of RULES)
      ranks[rule.key] = percentiles(
        Object.fromEntries(
          Object.entries(raw)
            .filter(([, values]) => Object.hasOwn(values, rule.key))
            .map(([isin, values]) => [
              isin,
              values[rule.key] * (rule.lower ? -1 : 1),
            ]),
        ),
      );
    ranks.best = {};
    for (const [isin, values] of Object.entries(raw))
      if (Object.keys(values).length === RULES.length)
        ranks.best[isin] = mean(
          FAMILIES.map((g) =>
            mean(
              RULES.filter((r) => r.family === g).map(
                (r) => ranks[r.key][isin],
              ),
            ),
          ),
        );
    this.cache = {
      revision,
      equity,
      raw,
      ranks,
      counts,
      day: dates[0] ?? null,
    };
    return this.cache;
  }
  scan(input = {}) {
    const body = Scan.parse(input),
      { equity, raw, ranks, counts, day } = this.analysis();
    const saved = new Set(
      this.store.all("SELECT isin FROM watchlist").map((r) => r.isin),
    );
    if (body.isin)
      requireThat(
        equity[body.isin],
        404,
        "Stock is outside the current directory.",
      );
    let universe = body.isin ? [body.isin] : Object.keys(equity);
    if (body.scope === "watchlist")
      universe = universe.filter((i) => saved.has(i));
    const scores = ranks[body.algorithm];
    const eligible = universe.filter(
      (i) =>
        Object.hasOwn(scores, i) &&
        (body.minimum === null || equity[i].close >= body.minimum * 100) &&
        (body.maximum === null || equity[i].close <= body.maximum * 100),
    );
    eligible.sort(
      (a, b) =>
        scores[b] - scores[a] ||
        equity[a].symbol.localeCompare(equity[b].symbol, "en") ||
        a.localeCompare(b),
    );
    return {
      algorithm: body.algorithm,
      as_of: day,
      universe: universe.length,
      eligible: eligible.length,
      comparable: Object.keys(scores).length,
      quoted: universe.filter((i) => equity[i].close !== null).length,
      required: body.algorithm === "best" ? 50 : BY_KEY[body.algorithm].bars,
      available: body.isin ? counts[body.isin] || 0 : null,
      results: eligible.slice(0, 5).map((i) => ({
        stock: { ...equity[i], watched: saved.has(i) },
        score: round(scores[i], 2),
        sessions: counts[i],
        components: RULES.filter(
          (r) =>
            Object.hasOwn(raw[i], r.key) &&
            ["best", r.key].includes(body.algorithm),
        ).map((r) => ({
          key: r.key,
          name: r.name,
          value: round(raw[i][r.key], 4),
          score: round(ranks[r.key][i], 2),
          unit: r.unit,
        })),
      })),
    };
  }
  sync() {
    if (!this.job.running && !this.stopped) {
      this.job = { running: true, phase: "Starting", sessions: 0, issue: null };
      this.pending = this.synchronize();
    }
    return { ...this.job };
  }
  async synchronize() {
    const issues = [];
    try {
      this.job.phase = "Updating stock directory";
      try {
        await fetchMaster(this.store, () => this.stopped);
      } catch (error) {
        issues.push(error.message);
      }
      if (!this.stopped) {
        this.job.phase = "Loading daily sessions";
        try {
          await fetchHistory(
            this.store,
            (n) => {
              this.job.sessions = n;
            },
            () => this.stopped,
          );
        } catch (error) {
          issues.push(error.message);
        }
      }
    } finally {
      this.job = {
        ...this.job,
        running: false,
        phase: "Finished",
        issue: issues.join(" ") || null,
      };
    }
  }
  maintain() {
    const s = this.status(),
      now = new Date(),
      local = new Date(+now + 330 * 60000);
    const date = new Date(istDay() + "T12:00:00Z");
    if (local.getUTCHours() * 60 + local.getUTCMinutes() < 990)
      date.setUTCDate(date.getUTCDate() - 1);
    while ([0, 6].includes(date.getUTCDay()))
      date.setUTCDate(date.getUTCDate() - 1);
    if (
      !s.master_at ||
      s.master_at.slice(0, 10) !== istDay() ||
      !s.as_of ||
      s.as_of < date.toISOString().slice(0, 10) ||
      s.days < 50
    )
      this.sync();
  }
}
