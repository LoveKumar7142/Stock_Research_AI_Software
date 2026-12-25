import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { z } from "zod";
import { connect } from "./database.js";
import { ROOT, round } from "./config.js";
import { HttpError, requireThat } from "./http.js";
import * as m from "./replay-market.js";
import { readStatus } from "./feed.js";
import { providerSnapshot } from "./provider.js";

export const START_CASH = 10000000,
  TICK_SECONDS = 15;
export const Profile = z
  .strictObject({
    min_price: z.number().int().min(1).max(1000000).default(50),
    max_price: z.number().int().min(1).max(1000000).default(5000),
    sector: z.string().default("All sectors"),
    horizon: z.enum(["Intraday", "Long term"]).default("Intraday"),
    capital: z.number().int().min(1).max(10000000).default(25000),
    min_volume: z.number().int().min(0).max(1000000000).default(0),
  })
  .refine(
    (p) => p.min_price <= p.max_price,
    "Minimum price must be less than or equal to maximum price.",
  )
  .refine(
    (p) =>
      p.sector === "All sectors" ||
      m.data().catalog.some((r) => r[2] === p.sector),
    "Choose a listed sector.",
  );
export const Risk = z.strictObject({
  risk_rupees: z.number().int().min(1).max(100000).default(300),
  daily_loss: z.number().int().min(1).max(100000).default(1500),
  max_positions: z.number().int().min(1).max(12).default(3),
  stop_pct: z.number().min(0.1).max(30).default(1),
  target_pct: z.number().min(0.1).max(100).default(2),
  trailing: z.boolean().default(false),
});
export const Switch = z.strictObject({ enabled: z.boolean() });
export const Selection = z.strictObject({ symbol: z.string().min(1).max(16) });
export const Entry = z.strictObject({
  run_id: z.number().int().positive(),
  symbol: z.string().min(1).max(16),
});
const conflict = (ok, detail) => requireThat(ok, 409, detail);
export const charge = (notional) => Math.floor((notional * 8 + 9999) / 10000);
export const slip = (price, side) => {
  const delta = Math.floor((price * 2 + 9999) / 10000);
  return side === "Buy" ? price + delta : Math.max(1, price - delta);
};
const runPayload = (row) =>
  row ? { id: row.id, ...JSON.parse(row.payload) } : null;
// Keep idempotency fingerprints compatible with persisted Python commands.
function pyJSON(value, key = "") {
  if (value === null) return "null";
  if (Array.isArray(value))
    return "[" + value.map((v) => pyJSON(v)).join(", ") + "]";
  if (typeof value === "object")
    return (
      "{" +
      Object.keys(value)
        .sort()
        .map((k) => pyJSON(k) + ": " + pyJSON(value[k], k))
        .join(", ") +
      "}"
    );
  if (typeof value === "string")
    return JSON.stringify(value).replace(
      /[\u007f-\uffff]/g,
      (ch) => "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0"),
    );
  if (
    typeof value === "number" &&
    ["stop_pct", "target_pct"].includes(key) &&
    Number.isInteger(value)
  )
    return value.toFixed(1);
  return JSON.stringify(value);
}
export function exitTrigger(bar, stop, target) {
  if (bar.open <= stop) return [bar.open, "Gap through stop"];
  if (bar.open >= target) return [bar.open, "Gap through target"];
  if (bar.low <= stop) return [stop, "Stop loss"];
  if (bar.high >= target) return [target, "Target reached"];
  return null;
}
export class Replay {
  constructor(
    filename = process.env.DESK_DB || path.join(ROOT, "var", "paper.sqlite3"),
  ) {
    this.db = connect(filename);
    this.db.db.exec(
      readFileSync(new URL("./data/replay.sql", import.meta.url), "utf8"),
    );
    this.db.transaction(() => {
      const columns = this.db
        .all("PRAGMA table_info(positions)")
        .map((r) => r.name);
      if (!columns.includes("book"))
        this.db.db.exec(
          "ALTER TABLE positions ADD COLUMN book TEXT NOT NULL DEFAULT 'Intraday'",
        );
      if (!columns.includes("opened_cursor"))
        this.db.db.exec(
          "ALTER TABLE positions ADD COLUMN opened_cursor INTEGER NOT NULL DEFAULT 0",
        );
      this.db.run(
        "INSERT OR IGNORE INTO account(id,cursor,cash,day_equity,profile,risk) VALUES(1,?,?,?,?,?)",
        m.FIRST,
        START_CASH,
        START_CASH,
        JSON.stringify(Profile.parse({})),
        JSON.stringify(Risk.parse({})),
      );
      if (!this.db.get("SELECT 1 FROM activity LIMIT 1"))
        this.log(
          m.FIRST,
          "Workspace",
          "Local paper account opened with ₹1,00,000 in simulated cash.",
        );
      this.scan();
    });
  }
  account() {
    return this.db.get("SELECT * FROM account WHERE id=1");
  }
  log(cursor, kind, detail) {
    this.db.run(
      "INSERT INTO activity(cursor,kind,detail) VALUES(?,?,?)",
      cursor,
      kind,
      detail,
    );
  }
  scan() {
    const a = this.account(),
      old = this.db.get(
        "SELECT * FROM runs WHERE cursor=? AND revision=?",
        a.cursor,
        a.revision,
      );
    if (old) return runPayload(old);
    const report = m.buildReport(
      JSON.parse(a.profile),
      JSON.parse(a.risk),
      a.cursor,
    );
    const id = Number(
      this.db.run(
        "INSERT INTO runs(cursor,revision,payload) VALUES(?,?,?)",
        a.cursor,
        a.revision,
        JSON.stringify(report),
      ).lastInsertRowid,
    );
    this.log(
      a.cursor,
      "Research",
      `Scan #${id} · ${report.candidates.length} candidates.`,
    );
    return { id, ...report };
  }
  positions(cursor, opening = false) {
    return this.db
      .all("SELECT * FROM positions ORDER BY symbol")
      .map((item) => {
        const bar = m.barAt(item.symbol, cursor),
          mark = opening ? bar.open : bar.close;
        return {
          ...item,
          mark,
          value: mark * item.qty,
          pnl: (mark - item.entry) * item.qty - item.entry_fee,
        };
      });
  }
  balance(a = this.account(), cursor = a.cursor, opening = false) {
    const positions = this.positions(cursor, opening),
      invested = positions.reduce((sum, p) => sum + p.value, 0),
      equity = a.cash + invested;
    return {
      cash: a.cash,
      invested,
      equity,
      day_pnl: equity - a.day_equity,
      total_pnl: equity - START_CASH,
      positions,
    };
  }
  cancel(reason) {
    return this.db.run(
      "UPDATE orders SET status='Cancelled',reason=? WHERE status='Queued'",
      reason,
    ).changes;
  }
  halt(cursor, reason) {
    const cancelled = this.cancel(reason);
    this.db.run("UPDATE account SET halted=1 WHERE id=1");
    this.log(
      cursor,
      "Risk",
      `${reason} · ${cancelled} pending entries cancelled.`,
    );
  }
  queue(runId, symbol) {
    const a = this.account(),
      row = this.db.get("SELECT * FROM runs WHERE id=?", runId);
    conflict(
      !a.halted && a.cursor < m.LAST,
      "Paper entries are halted or the replay has ended.",
    );
    conflict(
      row && row.cursor === a.cursor && row.revision === a.revision,
      "This scan has expired. Run a fresh scan.",
    );
    const report = runPayload(row),
      pick = report.candidates.find((p) => p.symbol === symbol);
    conflict(
      pick && pick.status === "Eligible" && pick.quantity >= 1,
      "This candidate does not meet the research and sizing gates.",
    );
    const pending = this.db
        .all("SELECT symbol FROM orders WHERE status='Queued'")
        .map((r) => r.symbol),
      portfolio = this.balance(a),
      owned = portfolio.positions.map((p) => p.symbol),
      risk = report.risk;
    conflict(
      ![...owned, ...pending].includes(symbol) &&
        owned.length + pending.length < risk.max_positions,
      "Symbol is already allocated or the position limit has been reached.",
    );
    conflict(
      portfolio.day_pnl > -risk.daily_loss * 100,
      "Daily paper loss limit reached.",
    );
    conflict(
      Math.min(
        portfolio.cash,
        report.profile.capital * 100 - portfolio.invested,
      ) >= pick.price,
      "Insufficient available paper allocation.",
    );
    const id = Number(
      this.db.run(
        "INSERT INTO orders(symbol,side,status,cursor,run_id,reason) VALUES(?,'Buy','Queued',?,?,?)",
        symbol,
        a.cursor,
        runId,
        "Next replay bar open",
      ).lastInsertRowid,
    );
    this.log(a.cursor, "Order", `Paper buy #${id} queued · ${symbol}.`);
    return id;
  }
  fill(order, cursor) {
    const a = this.account(),
      risk = JSON.parse(a.risk),
      profile = JSON.parse(a.profile),
      book = this.balance(a, cursor, true),
      entry = slip(m.barAt(order.symbol, cursor).open, "Buy");
    const available = Math.min(
        book.cash,
        profile.capital * 100 - book.invested,
      ),
      lossRoom = risk.daily_loss * 100 + book.day_pnl;
    const stop = Math.max(
        1,
        Math.min(entry - 1, round(entry * (1 - risk.stop_pct / 100))),
      ),
      target = Math.max(entry + 1, round(entry * (1 + risk.target_pct / 100)));
    const perShareRisk = entry - slip(stop, "Sell") + 2 * charge(entry),
      openRisk = book.positions.reduce(
        (sum, p) =>
          sum +
          Math.max(0, p.mark - slip(p.stop, "Sell")) * p.qty +
          charge(p.value),
        0,
      );
    const qty = Math.min(
      Math.floor(available / (entry + charge(entry))),
      Math.floor(
        Math.min(risk.risk_rupees * 100, lossRoom - openRisk) / perShareRisk,
      ),
    );
    if (
      a.halted ||
      order.cursor !== cursor - 1 ||
      qty < 1 ||
      book.positions.length >= risk.max_positions ||
      entry < profile.min_price * 100 ||
      entry > profile.max_price * 100
    ) {
      this.db.run(
        "UPDATE orders SET status='Cancelled',reason=? WHERE id=?",
        "Entry failed current price, risk, cash or expiry gate",
        order.id,
      );
      this.log(
        cursor,
        "Risk",
        `${order.symbol} entry cancelled at the fill gate.`,
      );
      return;
    }
    const fee = charge(entry * qty);
    this.db.run("UPDATE account SET cash=cash-? WHERE id=1", entry * qty + fee);
    this.db.run(
      "UPDATE orders SET status='Filled',cursor=?,qty=?,price=?,fee=?,reason='Next bar open' WHERE id=?",
      cursor,
      qty,
      entry,
      fee,
      order.id,
    );
    this.db.run(
      "INSERT INTO positions(symbol,qty,entry,entry_fee,stop,target,trailing,stop_pct,run_id,book,opened_cursor) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
      order.symbol,
      qty,
      entry,
      fee,
      stop,
      target,
      Number(risk.trailing),
      risk.stop_pct,
      order.run_id,
      profile.horizon,
      cursor,
    );
    this.log(
      cursor,
      "Fill",
      `Paper buy · ${qty} ${order.symbol} at ₹${(entry / 100).toFixed(2)}.`,
    );
  }
  sell(position, cursor, mark, reason) {
    const qty = position.qty,
      price = slip(mark, "Sell"),
      fee = charge(price * qty),
      realized = (price - position.entry) * qty - fee - position.entry_fee;
    this.db.run("UPDATE account SET cash=cash+? WHERE id=1", price * qty - fee);
    this.db.run("DELETE FROM positions WHERE symbol=?", position.symbol);
    this.db.run(
      "INSERT INTO orders(symbol,side,status,cursor,run_id,qty,price,fee,reason,realized) VALUES(?,'Sell','Filled',?,?,?,?,?,?,?)",
      position.symbol,
      cursor,
      position.run_id,
      qty,
      price,
      fee,
      reason,
      realized,
    );
    this.log(
      cursor,
      "Exit",
      `${position.symbol} · ${reason} · net ₹${(realized / 100).toFixed(2)}.`,
    );
  }
  advance() {
    let a = this.account();
    const cursor = a.cursor + 1;
    conflict(
      cursor <= m.LAST,
      "Replay finished. The paper ledger remains available.",
    );
    if (cursor % m.SESSION_BARS === 0)
      this.db.run(
        "UPDATE account SET day_equity=? WHERE id=1",
        this.balance(a, cursor - 1).equity,
      );
    this.db.run(
      "UPDATE account SET cursor=?,next_tick=? WHERE id=1",
      cursor,
      Date.now() / 1000 + TICK_SECONDS,
    );
    for (const order of this.db.all(
      "SELECT * FROM orders WHERE status='Queued' ORDER BY id",
    ))
      this.fill(order, cursor);
    for (const p of this.db.all("SELECT * FROM positions")) {
      const bar = m.barAt(p.symbol, cursor),
        trigger = exitTrigger(bar, p.stop, p.target);
      if (trigger) this.sell(p, cursor, ...trigger);
      else if (
        p.book === "Intraday" &&
        cursor % m.SESSION_BARS === m.SESSION_BARS - 1
      )
        this.sell(p, cursor, bar.close, "Session close");
      else if (cursor === m.LAST)
        this.sell(p, cursor, bar.close, "End of replay");
      else if (
        cursor % m.SESSION_BARS === m.SESSION_BARS - 1 &&
        Math.floor(cursor / m.SESSION_BARS) -
          Math.floor(p.opened_cursor / m.SESSION_BARS) >=
          62
      )
        this.sell(p, cursor, bar.close, "63-session horizon");
      else if (p.trailing)
        this.db.run(
          "UPDATE positions SET stop=max(stop,?) WHERE symbol=?",
          round(bar.high * (1 - p.stop_pct / 100)),
          p.symbol,
        );
    }
    a = this.account();
    const risk = JSON.parse(a.risk);
    if (!a.halted && this.balance(a, cursor).day_pnl <= -risk.daily_loss * 100)
      this.halt(cursor, "Daily paper loss limit reached");
    if (cursor === m.LAST)
      this.db.run("UPDATE account SET autoplay=0 WHERE id=1");
    else if (a.autoplay && !this.account().halted) {
      const report = this.scan();
      for (const candidate of report.candidates)
        if (candidate.status === "Eligible") {
          try {
            this.queue(report.id, candidate.symbol);
            break;
          } catch (error) {
            if (!(error instanceof HttpError) || error.status !== 409)
              throw error;
          }
        }
    }
    return { cursor };
  }
  configure(column, model) {
    requireThat(
      ["profile", "risk"].includes(column),
      422,
      "Unknown configuration.",
    );
    this.cancel("Configuration changed");
    this.db.run(
      `UPDATE account SET ${column}=?,revision=revision+1 WHERE id=1`,
      JSON.stringify(model),
    );
    this.log(
      this.account().cursor,
      "Configuration",
      `Updated ${column}. Open positions retain their exits.`,
    );
    return this.scan();
  }
  snapshot() {
    const a = this.account(),
      report = runPayload(
        this.db.get("SELECT * FROM runs ORDER BY id DESC LIMIT 1"),
      ),
      provider = this.db.get(
        "SELECT payload FROM provider_reports ORDER BY id DESC LIMIT 1",
      );
    const fills = this.db.get(
      "SELECT COUNT(*) AS closed,coalesce(sum(realized),0) AS realized,coalesce(sum(realized>0),0) AS wins FROM orders WHERE side='Sell' AND status='Filled'",
    );
    const history = (table) =>
      this.db
        .all(`SELECT * FROM ${table} ORDER BY id DESC LIMIT 100`)
        .map((row) => ({ ...row, as_of: m.stamp(row.cursor) }));
    return {
      mode: "Paper",
      source: "Fictional replay",
      cursor: a.cursor,
      last_cursor: m.LAST,
      revision: a.revision,
      as_of: m.stamp(a.cursor),
      profile: JSON.parse(a.profile),
      risk: JSON.parse(a.risk),
      sectors: [...new Set(m.data().catalog.map((r) => r[2]))].sort(),
      report,
      outlook: m.outlook(a.cursor),
      portfolio: this.balance(a),
      automation: {
        enabled: !!a.autoplay,
        halted: !!a.halted,
        seconds: TICK_SECONDS,
      },
      orders: history("orders"),
      activity: history("activity"),
      performance: fills,
      provider: {
        configured: !!process.env.UPSTOX_MARKET_TOKEN,
        stream: readStatus(),
        report: provider ? JSON.parse(provider.payload) : null,
      },
    };
  }
  execute(req, body, action) {
    const key = req.get("idempotency-key");
    requireThat(
      typeof key === "string" &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          key,
        ),
      422,
      "Send a UUID Idempotency-Key header.",
    );
    const fingerprint = createHash("sha256")
      .update(pyJSON([req.path, req.get("if-match") || null, body]))
      .digest("hex");
    return this.db.transaction(() => {
      const previous = this.db.get("SELECT * FROM commands WHERE key=?", key);
      if (previous) {
        conflict(
          previous.fingerprint === fingerprint,
          "Command key already used for a different request.",
        );
        return JSON.parse(previous.result);
      }
      const result = action();
      this.db.run(
        "INSERT INTO commands VALUES(?,?,?)",
        key,
        fingerprint,
        JSON.stringify(result),
      );
      return result;
    });
  }
  tick() {
    const a = this.account();
    if (a.autoplay && a.next_tick <= Date.now() / 1000) {
      try {
        this.db.transaction(() => this.advance());
      } catch {
        this.db.transaction(() => {
          this.db.run("UPDATE account SET autoplay=0");
          this.halt(this.account().cursor, "Replay worker error");
        });
      }
    }
  }
  register(add) {
    add("get", "/api/v1/desk", () => this.snapshot());
    add("get", "/api/v1/research-runs", () =>
      this.db.all("SELECT * FROM runs ORDER BY id DESC LIMIT 100").map((r) => ({
        id: r.id,
        as_of: m.stamp(r.cursor),
        horizon: JSON.parse(r.payload).profile.horizon,
      })),
    );
    add("get", "/api/v1/research-runs/:run_id", (req) => {
      const result = runPayload(
        this.db.get(
          "SELECT * FROM runs WHERE id=?",
          z.coerce.number().int().positive().parse(req.params.run_id),
        ),
      );
      requireThat(result, 404, "Research run not found.");
      return result;
    });
    add("post", "/api/v1/research-runs", (req) =>
      this.execute(req, {}, () => this.scan()),
    );
    for (const [endpoint, column, schema] of [
      ["/profiles/active", "profile", Profile],
      ["/risk-config", "risk", Risk],
    ])
      add(
        "put",
        "/api/v1" + endpoint,
        (req, body) =>
          this.execute(req, body, () => {
            conflict(
              req.get("if-match") === String(this.account().revision),
              "Settings changed. Reload the current values and try again.",
            );
            return this.configure(column, body);
          }),
        schema,
      );
    add(
      "post",
      "/api/v1/orders/paper",
      (req, b) =>
        this.execute(req, b, () => ({ id: this.queue(b.run_id, b.symbol) })),
      Entry,
    );
    add("post", "/api/v1/replay/advance", (req) =>
      this.execute(req, {}, () => this.advance()),
    );
    add(
      "post",
      "/api/v1/controls/halt",
      (req, b) =>
        this.execute(req, b, () => {
          const a = this.account();
          if (b.enabled) this.halt(a.cursor, "Owner halted new entries");
          else {
            conflict(
              this.balance(a).day_pnl > -JSON.parse(a.risk).daily_loss * 100,
              "The daily loss limit is still active.",
            );
            this.db.run("UPDATE account SET halted=0");
            this.log(a.cursor, "Risk", "Owner resumed paper entries.");
          }
          return { halted: b.enabled };
        }),
      Switch,
    );
    add(
      "post",
      "/api/v1/automation",
      (req, b) =>
        this.execute(req, b, () => {
          const a = this.account();
          conflict(!b.enabled || a.cursor < m.LAST, "Replay has ended.");
          this.db.run(
            "UPDATE account SET autoplay=?,next_tick=?",
            Number(b.enabled),
            Date.now() / 1000 + TICK_SECONDS,
          );
          if (!b.enabled) this.cancel("Automatic replay paused");
          this.log(
            a.cursor,
            "Automation",
            "Automatic replay " + (b.enabled ? "started" : "paused"),
          );
          return b;
        }),
      Switch,
    );
    add(
      "post",
      "/api/v1/controls/liquidate",
      (req, b) =>
        this.execute(req, b, () => {
          const row = this.db.get(
            "SELECT * FROM positions WHERE symbol=?",
            b.symbol,
          );
          conflict(row, "No open paper position in this symbol.");
          const cursor = this.account().cursor;
          this.sell(
            row,
            cursor,
            m.barAt(b.symbol, cursor).close,
            "Owner close",
          );
          return { closed: b.symbol };
        }),
      Selection,
    );
    add("post", "/api/v1/integrations/upstox/snapshot", async () => {
      const report = await providerSnapshot(JSON.parse(this.account().profile));
      this.db.run(
        "INSERT INTO provider_reports(as_of,payload) VALUES(?,?)",
        report.as_of,
        JSON.stringify(report),
      );
      return report;
    });
  }
}
