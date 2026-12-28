import type { Router } from "express";
import type { BrokerAdapter } from "../trading/brokers.js";
import { transaction } from "../infrastructure/database.js";
import { insist } from "../infrastructure/errors.js";
import { candles } from "../market/simulation.js";
import { dashboard } from "../trading/reports.js";
import { D, money } from "../trading/money.js";
import { readCache, writeCache } from "../infrastructure/cache.js";
import { param, type OwnedRoutes } from "./context.js";

export function registerMarketRoutes(r: Router, { get }: OwnedRoutes, broker: BrokerAdapter) {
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
}
