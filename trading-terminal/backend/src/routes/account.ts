import type { Router } from "express";
import { z } from "zod";
import type { BrokerAdapter } from "../trading/brokers.js";
import { transaction, audit } from "../infrastructure/database.js";
import { feeRule, price } from "../trading/engine.js";
import { calculator } from "../trading/reports.js";
import {
  readPaperSettings,
  updateRiskSettings,
  updatePaperSettings,
  updateFeeSettings,
  resetPaperAccount,
} from "../trading/paper-account.js";
import { session, type OwnedRoutes } from "./context.js";

const name = z.string().trim().min(1).max(64);

export function registerAccountRoutes(r: Router, { get, write }: OwnedRoutes, broker: BrokerAdapter) {
  get("/settings", readPaperSettings);
  write("put", "/settings/risk", (t, id, req) => updateRiskSettings(t, id, req.body));
  write("put", "/settings/paper", (t, id, req) => updatePaperSettings(t, id, req.body));
  write("put", "/settings/fees", (t, id, req) => updateFeeSettings(t, id, req.body));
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
  write("post", "/reset", (t, id, req) => resetPaperAccount(t, id, req.body.confirm), true);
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
}
