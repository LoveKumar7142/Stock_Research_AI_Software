import { D, tick } from "../trading/money.js";
import { transaction, setting, putSetting, type Tx, type Row } from "../infrastructure/database.js";
import { dayOf } from "../infrastructure/time.js";
import { insist } from "../infrastructure/errors.js";
const indices = [
  ["NIFTY", "NIFTY 50", "NSE", 25000, 100],
  ["BANKNIFTY", "BANK NIFTY", "NSE", 55000, 200],
  ["FINNIFTY", "FINNIFTY", "NSE", 27000, 100],
  ["SENSEX", "SENSEX", "BSE", 81000, 500],
] as const;
const seedLot = 8; // Synthetic contract specification, independent of exchange lot sizes.
export const instrumentSQL =
  "SELECT i.*,e.expiry,q.price,q.prev,q.bid,q.ask,q.oi,q.volume,q.ts FROM instruments i LEFT JOIN instrument_expiries e ON e.id=i.expiry_id JOIN market_quotes q ON q.instrument=i.id";
function salt(s: string) {
  let h = 17;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % 8192;
}
function sample(anchor: number, phase: number, n: number) {
  return (
    anchor *
    (1 +
      0.006 * Math.sin(n / 73 + phase) +
      0.002 * Math.cos(n / 13 + phase) +
      0.012 * Math.sin(n / 2800 + phase))
  );
}
export function simPrice(i: Row, ts: number) {
  return tick(sample(Number(i.anchor), salt(i.id), ts / 5000), i.tick);
}
export async function seed(t: Tx, now = Date.now()) {
  const known = new Set((await t.rows("SELECT id FROM instruments")).map((r) => r.id));
  const add = async (
    id: string,
    symbol: string,
    venue: string,
    kind: string,
    u: string,
    expiry: string | null,
    strike: number | null,
    opt: string | null,
    lot: number,
    anchor: number,
  ) => {
    if (known.has(id)) return;
    await t.run("INSERT INTO instruments VALUES(?,?,?,?,?,?,?,?,?,?,?)", [
      id,
      symbol,
      venue,
      kind,
      u,
      expiry,
      strike,
      opt,
      lot,
      "0.05",
      anchor,
    ]);
    const price = simPrice({ id, anchor, tick: "0.05" }, now);
    await t.run("INSERT INTO market_quotes VALUES(?,?,?,?,?,?,?,?)", [
      id,
      price,
      anchor,
      tick(D(price).minus(".05"), ".05"),
      tick(D(price).plus(".05"), ".05"),
      10000 + salt(id),
      1000 + salt(id),
      now,
    ]);
  };
  for (const [id, name, venue, anchor, spacing] of indices) {
    await add(id, name, venue, "INDEX", id, null, null, null, 1, anchor);
    for (let m = 1; m <= 2; m++) {
      const date = new Date(now);
      const expiry = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + m, 22))
        .toISOString()
        .slice(0, 10);
      const eid = id + "-" + expiry;
      if (!(await t.one("SELECT id FROM instrument_expiries WHERE id=?", [eid])))
        await t.run("INSERT INTO instrument_expiries VALUES(?,?,?)", [eid, id, expiry]);
      await add(
        eid + "-FUT",
        id + " " + expiry + " FUT",
        venue,
        "FUT",
        id,
        eid,
        null,
        null,
        seedLot,
        anchor + spacing,
      );
      for (let k = -4; k <= 4; k++) {
        const strike = anchor + k * spacing;
        for (const opt of ["CE", "PE"]) {
          const contract = eid + "-" + strike + "-" + opt;
          await add(
            contract,
            id + " " + strike + " " + opt,
            venue,
            "OPT",
            id,
            eid,
            strike,
            opt,
            seedLot,
            Math.max(30, spacing * 1.2 + (opt === "CE" ? -k : k) * spacing * 0.48),
          );
        }
      }
    }
  }
  await add("NSE-ORBIT", "ORBIT INDUSTRIES", "NSE", "EQ", "ORBIT", null, null, null, 1, 512);
  await add("BSE-CEDAR", "CEDAR BANK", "BSE", "EQ", "CEDAR", null, null, null, 1, 285);
}
export async function updateMarket(t: Tx, now: number) {
  const instruments = await t.rows(
    "SELECT i.*,q.ts,q.price,q.prev,q.volume FROM instruments i JOIN market_quotes q ON q.instrument=i.id",
  );
  const deterministic = process.env.SIM_DETERMINISTIC === "true",
    stepNo = Number(await setting(t, "sim_step", "0"));
  const clock = deterministic
    ? Number(process.env.SIM_EPOCH_MS || "1760000000000") + stepNo * 5000
    : now;
  if (deterministic) await putSetting(t, "sim_step", String(stepNo + 1));
  const spread = Number(await setting(t, "spread", "2")),
    updates = [];
  for (const i of instruments) {
    const p = simPrice(i, clock),
      step = D(i.tick),
      width = step.times(spread);
    const bid = tick(D(p).minus(width), step),
      ask = tick(D(p).plus(width), step),
      v = 1 + ((Math.floor(clock / 5000) + salt(i.id)) % 12);
    const newDay = dayOf(Number(i.ts)) !== dayOf(now);
    const prev = newDay ? i.price : i.prev;
    const volume = (newDay ? 0 : Number(i.volume)) + v,
      oi = 10000 + salt(i.id) + Math.floor(55 * Math.sin(clock / 20000 + salt(i.id)));
    await t.run(
      "UPDATE market_quotes SET price=?,prev=?,bid=?,ask=?,volume=?,oi=?,ts=? WHERE instrument=?",
      [p, prev, bid, ask, volume, oi, now, i.id],
    );
    const ts = Math.floor(now / 60000) * 60000,
      bar = await t.one("SELECT * FROM market_candles WHERE instrument=? AND ts=?", [i.id, ts]);
    if (bar)
      await t.run("UPDATE market_candles SET h=?,l=?,c=?,volume=? WHERE instrument=? AND ts=?", [
        D(bar.h).gt(p) ? bar.h : p,
        D(bar.l).lt(p) ? bar.l : p,
        p,
        Number(bar.volume) + v,
        i.id,
        ts,
      ]);
    else await t.run("INSERT INTO market_candles VALUES(?,?,?,?,?,?,?)", [i.id, ts, p, p, p, p, v]);
    updates.push({ id: i.id, kind: i.kind, price: p, prev, bid, ask, volume, oi, ts: now });
  }
  await putSetting(t, "engine", String(now));
  return updates;
}
export async function candles(t: Tx, id: string, minutes: number, now = Date.now()) {
  const i = await t.one("SELECT * FROM instruments WHERE id=?", [id]);
  insist(i, "Unknown instrument", 404);
  const stride = minutes * 60000,
    end = Math.floor(now / stride) * stride,
    start = end - 119 * stride;
  const actual = await t.rows(
    "SELECT * FROM market_candles WHERE instrument=? AND ts BETWEEN ? AND ? ORDER BY ts",
    [id, start, now],
  );
  const by = new Map<number, Row[]>();
  for (const r of actual) {
    const k = Math.floor(Number(r.ts) / stride) * stride;
    const bucket = by.get(k) || [];
    bucket.push(r);
    by.set(k, bucket);
  }
  const result = [];
  for (let ts = start; ts <= end; ts += stride) {
    const bars = by.get(ts) || [];
    if (bars.length) {
      result.push({
        time: ts / 1000,
        open: Number(bars[0].o),
        high: Math.max(...bars.map((b) => Number(b.h))),
        low: Math.min(...bars.map((b) => Number(b.l))),
        close: Number(bars.at(-1)!.c),
        volume: bars.reduce((sum, b) => sum + Number(b.volume), 0),
      });
      continue;
    }
    const values = [0, 0.25, 0.5, 0.75, 1].map((f) =>
      Number(simPrice(i, ts + Math.min(stride * f, Math.max(0, now - ts)))),
    );
    result.push({
      time: ts / 1000,
      open: values[0],
      high: Math.max(...values),
      low: Math.min(...values),
      close: values[4],
      volume: minutes * (20 + Math.round(Math.abs(Math.sin(ts / 60000 + salt(id))) * 80)),
    });
  }
  return result;
}
export async function listed(t: Tx) {
  return t.rows(
    instrumentSQL + " WHERE e.expiry IS NULL OR e.expiry>=? ORDER BY i.kind,i.underlying,i.strike,i.opt",
    [dayOf(Date.now())],
  );
}
export const seedMarket = () => transaction((t) => seed(t));
