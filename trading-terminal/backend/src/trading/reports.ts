import { D, money, charge, defaultFees, type Fees } from "./money.js";
import { type Tx, type Row } from "../infrastructure/database.js";
import { type BrokerAdapter } from "./brokers.js";
import { dayOf } from "../infrastructure/time.js";
import { z } from "zod";
export const rates = z
  .object(
    Object.fromEntries(
      Object.keys(defaultFees).map((k) => [
        k,
        z
          .string()
          .regex(/^\d{1,3}(\.\d{1,6})?$/)
          .refine((v) => D(v).lte(k === "brokerage" ? 999 : 100)),
      ]),
    ) as unknown as Record<keyof Fees, z.ZodType<string>>,
  )
  .strict();
export async function dashboard(t: Tx, id: string, broker: BrokerAdapter) {
  const a = await broker.funds(t, id),
    p = await broker.positions(t, id),
    trades = await broker.tradeHistory(t, id),
    orders = await broker.orderHistory(t, id);
  const today = dayOf(Date.now()),
    ds = await t.rows("SELECT * FROM daily_pnl WHERE owner=? ORDER BY day", [id]);
  const add = (xs: Row[], key: string) =>
    xs.reduce<ReturnType<typeof D>>((v, r) => v.plus(r[key] || 0), D(0));
  const realized = add(ds, "realized"),
    fee = add(ds, "charges"),
    unreal = add(p, "unrealized"),
    gross = realized.plus(unreal);
  const buckets: Record<string, { pnl: string; activity: number; fees: string; saving: string }> = {};
  const seen = new Set<string>();
  for (const tr of [...trades].reverse()) {
    const day = dayOf(Number(tr.ts)),
      b = buckets[day] || { pnl: "0", activity: 0, fees: "0", saving: "0" },
      f = JSON.parse(tr.breakdown);
    b.pnl = money(D(b.pnl).plus(tr.realized).minus(tr.charges));
    b.activity++;
    b.fees = money(D(b.fees).plus(tr.charges));
    b.saving = money(
      D(b.saving)
        .plus(seen.has(tr.order_id) ? 0 : 20)
        .minus(f.brokerage),
    );
    seen.add(tr.order_id);
    buckets[day] = b;
  }
  const savings = Object.fromEntries(
    [1, 7, 30, 365].map((n) => [
      n,
      money(
        Object.entries(buckets)
          .filter(([d]) => d >= dayOf(Date.now() - (n - 1) * 86400000))
          .reduce((s, [, v]) => s.plus(v.saving), D(0)),
      ),
    ]),
  );
  return {
    account: a,
    realized: money(realized),
    today: money(ds.find((r) => r.day === today)?.realized || 0),
    unrealized: money(unreal),
    gross: money(gross),
    fees: money(fee),
    net: money(gross.minus(fee)),
    orders: orders.length,
    open: p.filter((x) => x.qty > 0).length,
    recent: trades.slice(0, 6),
    daily: buckets,
    savings,
    winners: p.filter((x) => x.closed && D(x.net).gt(0)).length,
    losers: p.filter((x) => x.closed && D(x.net).lt(0)).length,
  };
}
export function calculator(buy: string, sell: string, qty: number, fees: Fees) {
  const b = D(buy).times(qty),
    s = D(sell).times(qty);
  return [...new Set(["0", "10", "20", fees.brokerage])].map((brokerage) => {
    const f = { ...fees, brokerage },
      cost = D(charge(b, "BUY", f, true).total).plus(charge(s, "SELL", f, true).total);
    let be = D(buy);
    for (let n = 0; n < 5; n++)
      be = b
        .plus(charge(b, "BUY", f, true).total)
        .plus(charge(be.times(qty), "SELL", f, true).total)
        .div(qty);
    return {
      brokerage,
      buy: money(b),
      sell: money(s),
      gross: money(s.minus(b)),
      fees: money(cost),
      net: money(s.minus(b).minus(cost)),
      break_even: be.toDecimalPlaces(2, 2).toFixed(2),
    };
  });
}
