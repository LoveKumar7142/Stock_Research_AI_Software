import { z } from "zod";
import { audit, setting, putSetting, uuid, type Tx } from "../infrastructure/database.js";
import { insist } from "../infrastructure/errors.js";
import { cancel, feeRule, active, price, account } from "./engine.js";
import { rates } from "./reports.js";
import { D, money } from "./money.js";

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

export async function readPaperSettings(t: Tx, id: string) {
  return {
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
  };
}

export async function updateRiskSettings(t: Tx, id: string, input: unknown) {
  const b = riskBody.parse(input);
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
}

export async function updatePaperSettings(t: Tx, id: string, input: unknown) {
  const b = paperBody.parse(input),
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
}

export async function updateFeeSettings(t: Tx, id: string, input: unknown) {
  const f = rates.parse(input);
  await t.run("INSERT INTO brokerage_rules VALUES(?,?,?,?)", [
    uuid(),
    id,
    Date.now(),
    JSON.stringify(f),
  ]);
  await audit(t, id, "fees.update", "Effective immediately");
}

export async function resetPaperAccount(t: Tx, id: string, confirmation: unknown) {
  insist(confirmation === "RESET PAPER", "Type RESET PAPER to confirm");
  const a = await account(t, id);
  await t.run("DELETE FROM trading_charges WHERE trade_id IN (SELECT id FROM trades WHERE owner=?)", [
    id,
  ]);
  await t.run("DELETE FROM holdings WHERE position_id IN (SELECT id FROM positions WHERE owner=?)", [
    id,
  ]);
  await t.run("DELETE FROM order_events WHERE order_id IN (SELECT id FROM orders WHERE owner=?)", [id]);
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
}
