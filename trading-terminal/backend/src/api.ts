import express from "express";
import type { Request, Response } from "express";
import { z } from "zod";
import { type BrokerAdapter } from "./brokers.js";
import { transaction, type Tx, uuid, audit, setting, putSetting } from "./db.js";
import { insist } from "./config.js";
import {
  ticket,
  command,
  cancel,
  ownOrder,
  feeRule,
  active,
  price,
  account,
  changeReserve,
} from "./engine.js";
import { sign, resolveSession, changePassword, clear, type Session } from "./session.js";
import { candles } from "./market.js";
import { dashboard, calculator, rates } from "./reports.js";
import { D, money } from "./money.js";
import { limit, dedupGate, readCache, writeCache } from "./cache.js";
const name = z.string().trim().min(1).max(64);
const riskBody = z.object({
  max_lots: z.number().int().min(1).max(10000),
  max_value: price,
  loss_limit: price,
  deviation: price.refine((x) => D(x).lte(100)),
  halted: z.boolean(),
});
const paperBody = z.object({
  opening: price,
  slippage: z.number().int().min(0).max(50),
  spread: z.number().int().min(1).max(30),
  fill_lots: z.number().int().min(1).max(100),
});
const session = (res: Response) => res.locals.session as Session;
const param = (req: Request, name: string) => String(req.params[name]);
export function api(broker: BrokerAdapter, notify: (owner: string) => void) {
  const r = express.Router();
  r.get("/health", (_req, res) =>
    res.json({ mode: "paper", live: false, provider: process.env.BROKER_PROVIDER || "paper" }),
  );
  r.get("/bootstrap", async (_req, res) =>
    res.json({ setup: !(await transaction((t) => t.one("SELECT id FROM users LIMIT 1"), false)) }),
  );
  for (const op of ["register", "login"])
    r.post("/" + op, async (req, res) => {
      await limit("auth:" + req.ip, 16, 300);
      insist(req.headers["x-terminal-client"] === "1", "Use the local terminal", 403);
      await sign(req, res, op === "register");
    });
  r.use(async (req, res, next) => {
    const s = await resolveSession(req.cookies?.delta_session);
    insist(s, "Sign in to Delta Desk", 401);
    res.locals.session = s;
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method))
      insist(req.get("X-CSRF-Token") === s.csrf, "Session security check failed", 403);
    await limit("api:" + s.owner, 1200, 60);
    next();
  });
  r.get("/me", (_req, res) => res.json(session(res)));
  r.post("/logout", async (_req, res) => {
    await transaction((t) => t.run("DELETE FROM user_sessions WHERE id=?", [session(res).id]));
    clear(res);
    res.json({ ok: true });
  });
  r.post("/password", async (req, res) => {
    await transaction((t) => changePassword(t, session(res), req.body));
    clear(res);
    res.json({ ok: true });
  });
  type Work = (t: Tx, id: string, req: Request) => Promise<unknown>;
  const get = (path: string, work: Work) =>
    r.get(path, async (req, res) =>
      res.json(await transaction((t) => work(t, session(res).owner, req), false)),
    );
  const write = (method: "post" | "put" | "delete", path: string, work: Work, idem = false) =>
    r[method](path, async (req, res) => {
      const id = session(res).owner,
        key = req.get("Idempotency-Key") || "";
      const exec = () =>
        transaction((t) =>
          idem
            ? command(t, id, key, [req.method, req.path, req.body], () => work(t, id, req))
            : work(t, id, req),
        );
      const result = idem ? await dedupGate(id + ":" + key, exec) : await exec();
      notify(id);
      res.json(result ?? { ok: true });
    });
  r.get("/instruments", async (req, res) => {
    const q = String(req.query.q || "").substring(0, 100);
    const key = "instruments:" + q;
    const cached = await readCache(key);
    if (cached) {
      res.type("json").send(cached);
      return;
    }
    const result = await transaction((t) => broker.search(t, q), false);
    await writeCache(key, JSON.stringify(result), 2);
    res.json(result);
  });
  get("/chain", (t, _, req) => broker.optionChain(t, String(req.query.underlying || "NIFTY")));
  get("/candles/:id", (t, _, req) => {
    const n = Number(req.query.minutes || 1);
    insist([1, 3, 5, 15, 30, 60, 1440].includes(n), "Unsupported interval");
    return candles(t, param(req, "id"), n);
  });
  get("/depth/:id", async (t, _, req) => {
    const i = await t.one(
      "SELECT i.tick,i.lot,q.bid,q.ask,q.ts FROM instruments i JOIN market_quotes q ON q.instrument=i.id WHERE i.id=?",
      [param(req, "id")],
    );
    insist(i, "Unknown instrument", 404);
    return {
      ts: i.ts,
      levels: Array.from({ length: 5 }, (_v, n) => ({
        bid: money(
          D(i.bid).minus(D(i.tick).times(n)).lt(i.tick) ? i.tick : D(i.bid).minus(D(i.tick).times(n)),
        ),
        ask: money(D(i.ask).plus(D(i.tick).times(n))),
        bid_qty: i.lot * (n + 2),
        ask_qty: i.lot * (n + 3),
      })),
    };
  });
  get("/dashboard", (t, id) => dashboard(t, id, broker));
  get("/orders", (t, id) => broker.orderHistory(t, id));
  get("/trades", (t, id) => broker.tradeHistory(t, id));
  get("/positions", (t, id) => broker.positions(t, id));
  get("/holdings", (t, id) => broker.holdings(t, id));
  get("/orders/:id", async (t, id, req) => {
    const o = await ownOrder(t, id, param(req, "id"));
    return {
      order: o,
      events: await t.rows("SELECT * FROM order_events WHERE order_id=? ORDER BY ts,id", [o.id]),
      trades: await t.rows("SELECT * FROM trades WHERE order_id=? ORDER BY ts", [o.id]),
    };
  });
  write("post", "/quote", (t, id, req) => broker.margin(t, id, ticket.parse(req.body)));
  write("post", "/orders/:id/quote", async (t, id, req) => {
    const o = await ownOrder(t, id, param(req, "id"));
    const b = ticket.parse(req.body);
    insist(
      o.instrument === b.instrument && o.side === b.side && o.product === b.product,
      "Order identity changed",
    );
    const i = (await t.one("SELECT lot FROM instruments WHERE id=?", [o.instrument]))!;
    const rest = b.lots - o.filled / i.lot;
    insist(rest > 0, "Lots must exceed fills");
    await changeReserve(t, id, D(o.reserved).neg());
    const q = await broker.margin(t, id, { ...b, lots: rest }, o.id);
    await changeReserve(t, id, o.reserved);
    return q;
  });
  write("post", "/orders", (t, id, req) => broker.placeOrder(t, id, ticket.parse(req.body)), true);
  write(
    "put",
    "/orders/:id",
    (t, id, req) => broker.modifyOrder(t, id, param(req, "id"), ticket.parse(req.body)),
    true,
  );
  write("delete", "/orders/:id", (t, id, req) => broker.cancelOrder(t, id, param(req, "id")), true);
  write(
    "post",
    "/exit-all",
    async (t, id, req) => {
      insist(req.body.confirm === "EXIT ALL", "Confirm exit all");
      const open = await t.rows("SELECT * FROM orders WHERE owner=? AND status IN " + active, [id]);
      for (const o of open) await broker.cancelOrder(t, id, o.id, "Exit all requested");
      const result = [];
      for (const p of await broker.positions(t, id))
        if (p.qty) {
          const out = await broker.placeOrder(t, id, {
            instrument: p.instrument,
            side: "SELL",
            product: p.product,
            type: "Market",
            lots: p.qty / p.lot,
            limit: null,
            trigger: null,
          });
          insist(out.status !== "Rejected", out.reason);
          result.push(out);
        }
      return result;
    },
    true,
  );
  get("/watchlists", async (t, id) => {
    const lists = await t.rows("SELECT * FROM watchlists WHERE owner=? ORDER BY name", [id]);
    for (const l of lists)
      l.items = (
        await t.rows("SELECT instrument FROM watchlist_items WHERE list_id=? ORDER BY rank_no", [l.id])
      ).map((i) => i.instrument);
    return lists;
  });
  async function ownList(t: Tx, id: string, list: string) {
    insist(
      await t.one("SELECT id FROM watchlists WHERE owner=? AND id=?", [id, list]),
      "Watchlist not found",
      404,
    );
  }
  write("post", "/watchlists", async (t, id, req) => {
    const n = name.parse(req.body.name);
    insist(
      !(await t.one("SELECT id FROM watchlists WHERE owner=? AND name=?", [id, n])),
      "Name already used",
      409,
    );
    const list = uuid();
    await t.run("INSERT INTO watchlists VALUES(?,?,?)", [list, id, n]);
    return { id: list };
  });
  write("put", "/watchlists/:id", async (t, id, req) => {
    const l = param(req, "id");
    await ownList(t, id, l);
    const b = z
      .object({ name: name.optional(), items: z.array(z.string().max(80)).max(250).optional() })
      .strict()
      .parse(req.body);
    if (b.name) {
      insist(
        !(await t.one("SELECT id FROM watchlists WHERE owner=? AND name=? AND id<>?", [id, b.name, l])),
        "Name already used",
        409,
      );
      await t.run("UPDATE watchlists SET name=? WHERE id=?", [b.name, l]);
    }
    if (b.items) {
      insist(new Set(b.items).size === b.items.length, "Duplicate instrument");
      await t.run("DELETE FROM watchlist_items WHERE list_id=?", [l]);
      for (const [i, v] of b.items.entries()) {
        insist(await t.one("SELECT id FROM instruments WHERE id=?", [v]), "Unknown instrument");
        await t.run("INSERT INTO watchlist_items VALUES(?,?,?)", [l, v, i]);
      }
    }
  });
  write("delete", "/watchlists/:id", async (t, id, req) => {
    await ownList(t, id, param(req, "id"));
    await t.run("DELETE FROM watchlists WHERE id=?", [param(req, "id")]);
  });
  get("/settings", async (t, id) => ({
    risk: await t.one("SELECT * FROM risk_settings WHERE id=?", [id]),
    account: await account(t, id),
    fees: (await feeRule(t, id)).rates,
    slippage: Number(await setting(t, "slippage", "1")),
    spread: Number(await setting(t, "spread", "2")),
    fill_lots: Number(await setting(t, "fill_lots", "1")),
    broker: {
      provider: "Paper",
      api: "Not Configured",
      authentication: "Not Configured",
      static_ip: "Not Configured",
      market_data: "Simulated",
      execution: "Paper only",
    },
  }));
  write("put", "/settings/risk", async (t, id, req) => {
    const b = riskBody.parse(req.body);
    await t.run(
      "UPDATE risk_settings SET max_lots=?,max_value=?,loss_limit=?,deviation=?,halted=? WHERE id=?",
      [b.max_lots, b.max_value, b.loss_limit, b.deviation, +b.halted, id],
    );
    if (b.halted)
      for (const o of await t.rows(
        "SELECT id FROM orders WHERE owner=? AND side='BUY' AND status IN " + active,
        [id],
      ))
        await cancel(t, id, o.id, "Emergency stop");
    await audit(t, id, "risk.update", JSON.stringify(b));
  });
  write("put", "/settings/paper", async (t, id, req) => {
    const b = paperBody.parse(req.body),
      a = await account(t, id),
      delta = D(b.opening).minus(a.opening);
    insist(D(a.available).plus(delta).gte(0), "Opening balance adjustment would consume reserved funds");
    await t.run("UPDATE paper_accounts SET opening=?,cash=? WHERE id=?", [
      money(b.opening),
      money(D(a.cash).plus(delta)),
      id,
    ]);
    if (!delta.isZero())
      await t.run("INSERT INTO fund_transactions VALUES(?,?,?,?,?,?)", [
        uuid(),
        id,
        null,
        money(delta),
        "Opening balance adjustment",
        Date.now(),
      ]);
    for (const k of ["slippage", "spread", "fill_lots"] as const) await putSetting(t, k, String(b[k]));
    await audit(t, id, "paper.update", JSON.stringify(b));
  });
  write("put", "/settings/fees", async (t, id, req) => {
    const f = rates.parse(req.body);
    await t.run("INSERT INTO brokerage_rules VALUES(?,?,?,?)", [
      uuid(),
      id,
      Date.now(),
      JSON.stringify(f),
    ]);
    await audit(t, id, "fees.update", "Effective immediately");
  });
  write("post", "/calculator", async (t, id, req) => {
    const b = z
      .object({ buy: price, sell: price, qty: z.number().int().min(1).max(10000000) })
      .parse(req.body);
    return calculator(b.buy, b.sell, b.qty, (await feeRule(t, id)).rates);
  });
  write("post", "/contract-notes", async (t, id, req) => {
    const b = z
      .object({
        reference: name,
        date: z.string().date(),
        charges: z.string().regex(/^\d{1,9}(\.\d{1,2})?$/),
      })
      .strict()
      .parse(req.body);
    await audit(t, id, "note.import", JSON.stringify(b));
    return b;
  });
  get("/contract-notes", (t, id) =>
    t.rows(
      "SELECT id,detail,ts FROM audit_logs WHERE owner=? AND action='note.import' ORDER BY ts DESC",
      [id],
    ),
  );
  write(
    "post",
    "/reset",
    async (t, id, req) => {
      insist(req.body.confirm === "RESET PAPER", "Type RESET PAPER to confirm");
      const a = await account(t, id);
      await t.run(
        "DELETE FROM trading_charges WHERE trade_id IN (SELECT id FROM trades WHERE owner=?)",
        [id],
      );
      await t.run("DELETE FROM holdings WHERE position_id IN (SELECT id FROM positions WHERE owner=?)", [
        id,
      ]);
      await t.run("DELETE FROM order_events WHERE order_id IN (SELECT id FROM orders WHERE owner=?)", [
        id,
      ]);
      for (const table of ["fund_transactions", "trades", "orders", "positions", "daily_pnl"])
        await t.run("DELETE FROM " + table + " WHERE owner=?", [id]);
      await t.run("UPDATE paper_accounts SET cash=opening,reserved='0' WHERE id=?", [id]);
      await t.run("INSERT INTO fund_transactions VALUES(?,?,?,?,?,?)", [
        uuid(),
        id,
        null,
        a.opening,
        "Paper account reset",
        Date.now(),
      ]);
      await audit(t, id, "paper.reset", "Owner confirmed");
    },
    true,
  );
  r.get("/export.csv", async (_req, res) => {
    const trades = await transaction((t) => broker.tradeHistory(t, session(res).owner), false),
      cols = ["id", "order_id", "instrument", "side", "qty", "price", "realized", "charges", "ts"];
    const esc = (v: unknown) => '"' + String(v ?? "").replaceAll('"', '""') + '"';
    res
      .attachment("delta-paper-trades.csv")
      .send(
        [cols.join(","), ...trades.map((row) => cols.map((k) => esc(row[k])).join(","))].join("\r\n"),
      );
  });
  return r;
}
