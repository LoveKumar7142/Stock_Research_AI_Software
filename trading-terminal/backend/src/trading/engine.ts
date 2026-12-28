import { createHash } from "node:crypto";
import { z } from "zod";
import { Decimal } from "decimal.js";
import { D, money, fixed, tick, charge, defaultFees, type Fees } from "./money.js";
import { audit, uuid, setting, type Row, type Tx } from "../infrastructure/database.js";
import { dayOf } from "../infrastructure/time.js";
import { insist, Fault } from "../infrastructure/errors.js";
import { instrumentSQL } from "../market/simulation.js";
export const price = z
  .string()
  .regex(/^\d{1,10}(\.\d{1,4})?$/)
  .refine((v) => D(v).gt(0), "Price must be positive");
export const ticket = z
  .object({
    instrument: z.string().min(1).max(80),
    side: z.enum(["BUY", "SELL"]),
    product: z.enum(["Carry", "Intraday"]),
    type: z.enum(["Market", "Limit", "SL", "SL-M"]),
    lots: z.number().int().min(1).max(100000),
    limit: price.nullable().default(null),
    trigger: price.nullable().default(null),
  })
  .strict();
export type Ticket = z.infer<typeof ticket>;
export const active = "('Open','Triggered','Partial')";
export async function feeRule(t: Tx, owner: string, ts = Date.now()) {
  const row = await t.one(
    "SELECT * FROM brokerage_rules WHERE owner=? AND effective<=? ORDER BY effective DESC,id DESC LIMIT 1",
    [owner, ts],
  );
  insist(row, "No effective paper fee rule");
  return { id: String(row.id), rates: JSON.parse(row.rules) as Fees };
}
export async function account(t: Tx, owner: string): Promise<Row> {
  const a = await t.one("SELECT * FROM paper_accounts WHERE id=?", [owner]);
  insist(a, "Account missing", 404);
  return { ...a, available: money(D(a.cash).minus(a.reserved)) };
}
export async function changeReserve(t: Tx, owner: string, delta: Decimal.Value) {
  const a = await account(t, owner);
  await t.run("UPDATE paper_accounts SET reserved=? WHERE id=?", [
    money(D(a.reserved).plus(delta)),
    owner,
  ]);
}
export async function positions(t: Tx, owner: string): Promise<Row[]> {
  const rows = await t.rows(
    "SELECT p.*,i.symbol,i.lot,i.kind,i.tick,q.price FROM positions p JOIN instruments i ON i.id=p.instrument JOIN market_quotes q ON q.instrument=i.id WHERE p.owner=? ORDER BY p.opened DESC",
    [owner],
  );
  return rows.map((p) => {
    const unreal = p.qty ? D(p.price).times(p.qty).minus(p.cost) : D(0),
      avg = p.qty ? D(p.cost).div(p.qty) : D(p.buy_total).div(p.buy_qty);
    return {
      ...p,
      buy_avg: fixed(avg),
      sell_avg: p.sell_qty ? fixed(D(p.sell_total).div(p.sell_qty)) : null,
      unrealized: money(unreal),
      net: money(unreal.plus(p.realized).minus(p.charges)),
      return_pct: D(p.buy_total).gt(0)
        ? fixed(unreal.plus(p.realized).minus(p.charges).times(100).div(p.buy_total))
        : "0",
    };
  });
}
async function event(t: Tx, id: string, status: string, note: string) {
  await t.run("INSERT INTO order_events VALUES(?,?,?,?,?)", [uuid(), id, status, note, Date.now()]);
  await t.run("UPDATE orders SET status=?,reason=?,updated=? WHERE id=?", [
    status,
    note,
    Date.now(),
    id,
  ]);
}
export async function quote(t: Tx, owner: string, b: Ticket, exclude = "") {
  const i = await t.one(instrumentSQL + " WHERE i.id=?", [b.instrument]);
  insist(i, "Instrument not found", 404);
  const a = await account(t, owner),
    risk = (await t.one("SELECT * FROM risk_settings WHERE id=?", [owner]))!;
  const qty = b.lots * Number(i.lot),
    lim = ["Limit", "SL"].includes(b.type),
    stop = b.type.startsWith("SL");
  const side = b.side,
    slip = Number(await setting(t, "slippage", "1"));
  const touch =
    side === "BUY" ? D(i.ask).plus(D(i.tick).times(slip)) : D(i.bid).minus(D(i.tick).times(slip));
  const marketPrice = tick(touch, i.tick);
  const px =
    lim && b.limit
      ? b.limit
      : stop && b.trigger
        ? fixed(Decimal.max(marketPrice, b.trigger))
        : marketPrice;
  const turnover = D(px).times(qty),
    r = await feeRule(t, owner),
    fee = charge(turnover, side, r.rates, true);
  // Reserve a rounding allowance for subsequent partial fills.
  const required =
    side === "BUY" ? money(turnover.plus(fee.total).plus(D(".07").times(b.lots - 1))) : "0.00";
  let reason = "";
  if (i.kind === "INDEX") reason = "Choose a tradeable instrument";
  else if (i.expiry && i.expiry < dayOf(Date.now())) reason = "Contract expired";
  else if (Date.now() - Number(i.ts) > 30000) reason = "Simulated quote is stale";
  else if ((lim && !b.limit) || (stop && !b.trigger) || (!lim && b.limit) || (!stop && b.trigger))
    reason = "Price fields do not match the order type";
  else if ([b.limit, b.trigger].some((x) => x && !D(x).mod(i.tick).isZero()))
    reason = "Price must follow the instrument tick size";
  else if (stop && b.trigger && (side === "BUY" ? D(b.trigger).lte(i.price) : D(b.trigger).gte(i.price)))
    reason = "Stop trigger must be beyond the current price in the order direction";
  else if (
    b.type === "SL" &&
    b.limit &&
    b.trigger &&
    (side === "BUY" ? D(b.limit).lt(b.trigger) : D(b.limit).gt(b.trigger))
  )
    reason = "Stop limit conflicts with trigger";
  else if (
    [b.limit, b.trigger].some(
      (x) => x && D(x).minus(i.price).abs().times(100).div(i.price).gt(risk.deviation),
    )
  )
    reason = "Price exceeds deviation limit";
  else if (side === "BUY" && risk.halted) reason = "Emergency stop is active";
  else if (side === "BUY" && (b.lots > risk.max_lots || turnover.gt(risk.max_value)))
    reason = "Order exceeds risk limit";
  else if (side === "BUY" && D(a.available).lt(required)) reason = "Insufficient available funds";
  if (!reason && side === "BUY") {
    const daily = await t.one("SELECT * FROM daily_pnl WHERE owner=? AND day=?", [
      owner,
      dayOf(Date.now()),
    ]);
    const unreal = (await positions(t, owner)).reduce((s, p) => s.plus(p.unrealized), D(0));
    if (
      unreal
        .plus(daily?.realized || 0)
        .minus(daily?.charges || 0)
        .lte(D(risk.loss_limit).neg())
    )
      reason = "Daily loss limit reached";
  }
  if (!reason && side === "SELL") {
    const p = await t.one(
      "SELECT qty FROM positions WHERE owner=? AND instrument=? AND product=? AND closed IS NULL",
      [owner, b.instrument, b.product],
    );
    const pending = await t.one(
      "SELECT COALESCE(SUM(qty-filled),0) AS n FROM orders WHERE owner=? AND instrument=? AND product=? AND side='SELL' AND status IN " +
        active +
        " AND id<>?",
      [owner, b.instrument, b.product, exclude],
    );
    if (qty > Number(p?.qty || 0) - Number(pending?.n || 0))
      reason = "Sell exceeds unreserved long position";
  }
  return {
    instrument: i,
    qty,
    price: px,
    premium: money(turnover),
    margin: required,
    charges: fee,
    available: a.available,
    reason,
  };
}
export async function place(t: Tx, owner: string, b: Ticket) {
  const q = await quote(t, owner, b),
    id = uuid(),
    now = Date.now(),
    status = q.reason ? "Rejected" : "Open";
  await t.run("INSERT INTO orders VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", [
    id,
    owner,
    b.instrument,
    b.side,
    b.product,
    b.type,
    b.lots,
    q.qty,
    0,
    "0",
    b.limit,
    b.trigger,
    0,
    q.reason ? "0" : q.margin,
    status,
    q.reason,
    now,
    now,
  ]);
  if (!q.reason) await changeReserve(t, owner, q.margin);
  await event(t, id, status, q.reason || "Paper order accepted");
  await audit(t, owner, "order.create", id);
  return { id, status, reason: q.reason };
}
export async function ownOrder(t: Tx, owner: string, id: string) {
  const o = await t.one("SELECT * FROM orders WHERE id=? AND owner=?", [id, owner]);
  insist(o, "Order not found", 404);
  return o;
}
export async function cancel(t: Tx, owner: string, id: string, reason = "Cancelled by owner") {
  const o = await ownOrder(t, owner, id);
  insist(["Open", "Triggered", "Partial"].includes(o.status), "Order is terminal", 409);
  await changeReserve(t, owner, D(o.reserved).neg());
  await t.run("UPDATE orders SET reserved='0' WHERE id=?", [id]);
  await event(t, id, "Cancelled", reason);
  await audit(t, owner, "order.cancel", id);
  return { id, status: "Cancelled" };
}
export async function modify(t: Tx, owner: string, id: string, b: Ticket) {
  const o = await ownOrder(t, owner, id);
  insist(
    ["Open", "Partial"].includes(o.status) && !o.triggered,
    "This order can no longer be modified",
    409,
  );
  insist(
    o.instrument === b.instrument && o.side === b.side && o.product === b.product,
    "Instrument, side and product are fixed",
  );
  const i = await t.one("SELECT lot FROM instruments WHERE id=?", [b.instrument]);
  const filledLots = o.filled / i!.lot;
  insist(b.lots > filledLots, "Lots must exceed already filled lots");
  await changeReserve(t, owner, D(o.reserved).neg());
  const q = await quote(t, owner, { ...b, lots: b.lots - filledLots }, id);
  insist(!q.reason, q.reason);
  if (b.side === "BUY") {
    const risk = (await t.one("SELECT * FROM risk_settings WHERE id=?", [owner]))!;
    insist(
      b.lots <= risk.max_lots && D(o.avg_price).times(o.filled).plus(q.premium).lte(risk.max_value),
      "Modified total exceeds risk limit",
    );
  }
  await changeReserve(t, owner, q.margin);
  await t.run(
    "UPDATE orders SET lots=?,qty=?,type_name=?,limit_price=?,trigger_price=?,reserved=? WHERE id=?",
    [b.lots, b.lots * i!.lot, b.type, b.limit, b.trigger, q.margin, id],
  );
  await event(t, id, o.status, "Modified by owner");
  await audit(t, owner, "order.modify", id);
  return { id, status: o.status };
}
async function fill(t: Tx, o: Row, i: Row, priceNow: string, qty: number) {
  const a = await account(t, o.owner),
    rule = await feeRule(t, o.owner),
    turn = D(priceNow).times(qty),
    fees = charge(turn, o.side, rule.rates, o.filled === 0);
  const left = o.qty - o.filled - qty;
  const delta = o.side === "BUY" ? turn.plus(fees.total).neg() : turn.minus(fees.total);
  let release = D(o.reserved);
  if (left && o.side === "BUY") {
    const proportional = release
      .times(qty)
      .div(o.qty - o.filled)
      .toDecimalPlaces(2);
    // The first fill pays the full flat brokerage. It can use its own order's reservation.
    release = Decimal.min(release, Decimal.max(proportional, delta.neg()));
  }
  let p = await t.one(
    "SELECT * FROM positions WHERE owner=? AND instrument=? AND product=? AND closed IS NULL",
    [o.owner, i.id, o.product],
  );
  if (
    (o.side === "BUY" && D(a.available).plus(release).plus(delta).lt(0)) ||
    (o.side === "SELL" && (!p || p.qty < qty))
  ) {
    await cancel(t, o.owner, o.id, "Remaining quantity exceeds funds or position at execution");
    return false;
  }
  const now = Date.now(),
    tid = uuid();
  if (!p) {
    const pid = uuid();
    await t.run("INSERT INTO positions VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)", [
      pid,
      o.owner,
      i.id,
      o.product,
      0,
      0,
      0,
      "0",
      "0",
      "0",
      "0",
      "0",
      now,
      null,
    ]);
    p = (await t.one("SELECT * FROM positions WHERE id=?", [pid]))!;
  }
  const buy = o.side === "BUY",
    n = p.qty + (buy ? qty : -qty);
  const basis = buy
    ? D(0)
    : qty === p.qty
      ? D(p.cost)
      : D(p.cost).times(qty).div(p.qty).toDecimalPlaces(4);
  const pnl = buy ? D(0) : turn.minus(basis),
    cost = buy ? D(p.cost).plus(turn) : D(p.cost).minus(basis);
  await t.run(
    "UPDATE positions SET qty=?,buy_qty=?,sell_qty=?,cost=?,buy_total=?,sell_total=?,realized=?,charges=?,closed=? WHERE id=?",
    [
      n,
      p.buy_qty + (buy ? qty : 0),
      p.sell_qty + (buy ? 0 : qty),
      fixed(cost),
      fixed(D(p.buy_total).plus(buy ? turn : 0)),
      fixed(D(p.sell_total).plus(buy ? 0 : turn)),
      fixed(D(p.realized).plus(pnl)),
      money(D(p.charges).plus(fees.total)),
      n ? null : now,
      p.id,
    ],
  );
  if (i.kind === "EQ" && o.product === "Carry") {
    await t.run("DELETE FROM holdings WHERE position_id=?", [p.id]);
    if (n) await t.run("INSERT INTO holdings VALUES(?,?)", [p.id, n]);
  }
  await t.run("INSERT INTO trades VALUES(?,?,?,?,?,?,?,?,?,?,?)", [
    tid,
    o.owner,
    o.id,
    p.id,
    i.id,
    o.side,
    qty,
    priceNow,
    fixed(pnl),
    fees.total,
    now,
  ]);
  await t.run("INSERT INTO trading_charges VALUES(?,?,?)", [tid, rule.id, JSON.stringify(fees)]);
  await t.run("INSERT INTO fund_transactions VALUES(?,?,?,?,?,?)", [
    uuid(),
    o.owner,
    tid,
    money(delta),
    "Paper fill",
    now,
  ]);
  const day = dayOf(now),
    d = await t.one("SELECT * FROM daily_pnl WHERE owner=? AND day=?", [o.owner, day]);
  if (d)
    await t.run("UPDATE daily_pnl SET realized=?,charges=? WHERE owner=? AND day=?", [
      fixed(D(d.realized).plus(pnl)),
      money(D(d.charges).plus(fees.total)),
      o.owner,
      day,
    ]);
  else await t.run("INSERT INTO daily_pnl VALUES(?,?,?,?)", [o.owner, day, fixed(pnl), fees.total]);
  await t.run("UPDATE paper_accounts SET cash=?,reserved=? WHERE id=?", [
    money(D(a.cash).plus(delta)),
    money(D(a.reserved).minus(release)),
    o.owner,
  ]);
  const total = o.filled + qty;
  await t.run("UPDATE orders SET filled=?,avg_price=?,reserved=? WHERE id=?", [
    total,
    fixed(D(o.avg_price).times(o.filled).plus(turn).div(total)),
    money(D(o.reserved).minus(release)),
    o.id,
  ]);
  await event(t, o.id, left ? "Partial" : "Completed", qty + " units filled at " + priceNow);
  return true;
}
export async function match(t: Tx) {
  const orders = await t.rows("SELECT * FROM orders WHERE status IN " + active + " ORDER BY created,id");
  const touched = new Set<string>();
  const slip = Number(await setting(t, "slippage", "1")),
    capacity = Number(await setting(t, "fill_lots", "1"));
  for (const o of orders) {
    const i = (await t.one(instrumentSQL + " WHERE i.id=?", [o.instrument]))!,
      buy = o.side === "BUY";
    if (i.expiry && i.expiry < dayOf(Date.now())) {
      await cancel(t, o.owner, o.id, "Contract expired");
      touched.add(o.owner);
      continue;
    }
    if (Date.now() - Number(i.ts) > 30000) continue;
    if (o.type_name.startsWith("SL") && !o.triggered) {
      if (buy ? D(i.price).lt(o.trigger_price) : D(i.price).gt(o.trigger_price)) continue;
      await t.run("UPDATE orders SET triggered=1 WHERE id=?", [o.id]);
      await event(t, o.id, "Triggered", "Stop price reached");
      touched.add(o.owner);
    }
    const touch = buy ? D(i.ask) : D(i.bid),
      lim = o.type_name === "Limit" || o.type_name === "SL";
    if (lim && (buy ? touch.gt(o.limit_price) : touch.lt(o.limit_price))) continue;
    let px = D(tick(touch.plus(D(i.tick).times(buy ? slip : -slip)), i.tick));
    if (lim) px = buy ? Decimal.min(px, o.limit_price) : Decimal.max(px, o.limit_price);
    await fill(t, o, i, fixed(px), Math.min(o.qty - o.filled, i.lot * capacity));
    touched.add(o.owner);
  }
  return [...touched];
}
export async function command<T>(
  t: Tx,
  owner: string,
  key: string,
  body: unknown,
  act: () => Promise<T>,
) {
  insist(/^[\w-]{16,80}$/.test(key), "An idempotency key is required", 400);
  const hash = createHash("sha256").update(JSON.stringify(body)).digest("hex");
  const old = await t.one("SELECT * FROM idempotency_keys WHERE owner=? AND command_key=?", [
    owner,
    key,
  ]);
  if (old) {
    if (old.fingerprint !== hash) throw new Fault(409, "Idempotency key was already used");
    return JSON.parse(old.result) as T;
  }
  const result = await act();
  await t.run("INSERT INTO idempotency_keys VALUES(?,?,?,?)", [
    owner,
    key,
    hash,
    JSON.stringify(result),
  ]);
  return result;
}
export async function createAccount(t: Tx, id: string) {
  const now = Date.now();
  await t.run("INSERT INTO paper_accounts VALUES(?,?,?,?)", [id, "100000", "100000", "0"]);
  await t.run("INSERT INTO risk_settings VALUES(?,?,?,?,?,?)", [id, 25, "100000", "5000", "25", 0]);
  await t.run("INSERT INTO brokerage_rules VALUES(?,?,?,?)", [
    uuid(),
    id,
    now,
    JSON.stringify(defaultFees),
  ]);
  await t.run("INSERT INTO fund_transactions VALUES(?,?,?,?,?,?)", [
    uuid(),
    id,
    null,
    "100000",
    "Opening paper balance",
    now,
  ]);
  const list = uuid();
  await t.run("INSERT INTO watchlists VALUES(?,?,?)", [list, id, "My watchlist"]);
  for (const [n, s] of ["NIFTY", "BANKNIFTY", "NSE-ORBIT"].entries())
    await t.run("INSERT INTO watchlist_items VALUES(?,?,?)", [list, s, n]);
}
