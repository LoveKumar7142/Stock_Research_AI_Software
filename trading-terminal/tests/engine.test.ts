import { beforeAll, afterAll, beforeEach, describe, it, expect } from "vitest";
import { initDb, closeDb, transaction, uuid, type Tx } from "../backend/src/infrastructure/database";
import { candles, seed, updateMarket } from "../backend/src/market/simulation";
import {
  account,
  createAccount,
  place,
  modify,
  match,
  cancel,
  ownOrder,
  command,
  positions,
  ticket,
  type Ticket,
} from "../backend/src/trading/engine";
import { D, charge, defaultFees } from "../backend/src/trading/money";
import { dashboard, calculator } from "../backend/src/trading/reports";
import { PaperBrokerAdapter, KotakNeoBrokerAdapter, selectBroker } from "../backend/src/trading/brokers";
let owner = "",
  option = "";
const broker = new PaperBrokerAdapter();
const body = (p: Partial<Ticket> = {}): Ticket => ({
  instrument: option,
  side: "BUY",
  product: "Carry",
  type: "Market",
  lots: 1,
  limit: null,
  trigger: null,
  ...p,
});
const submit = (p: Partial<Ticket> = {}) => transaction((t) => place(t, owner, body(p)));
const step = () => transaction((t) => match(t));
async function price(t: Tx, v: string) {
  await t.run("UPDATE market_quotes SET price=?,bid=?,ask=?,ts=? WHERE instrument=?", [
    v,
    v,
    v,
    Date.now(),
    option,
  ]);
}
beforeAll(async () => {
  process.env.TERMINAL_DB = ":memory:";
  delete process.env.MYSQL_URL;
  await initDb();
  await transaction((t) => seed(t));
  option = await transaction(
    async (t) => (await t.one("SELECT id FROM instruments WHERE kind='OPT' ORDER BY id LIMIT 1"))!.id,
  );
});
afterAll(closeDb);
beforeEach(async () => {
  owner = uuid();
  await transaction(async (t) => {
    await t.run("INSERT INTO users VALUES(?,?,?,?)", [owner, owner, "fixture", Date.now()]);
    await createAccount(t, owner);
    await price(t, "100.00");
  });
});
describe("long-only paper matching", () => {
  it("aggregates recorded candles without introducing synthetic prices or future bars", async () => {
    const start = Date.UTC(2026, 0, 4, 8, 0);
    await transaction(async (t) => {
      for (const [offset, values] of [
        [0, [60, 64, 57, 62, 8]],
        [60000, [62, 66, 59, 61, 13]],
        [120000, [80, 90, 70, 85, 100]],
      ] as const)
        await t.run("INSERT INTO market_candles VALUES(?,?,?,?,?,?,?)", [
          option,
          start + offset,
          ...values,
        ]);
      const history = await candles(t, option, 5, start + 90000);
      expect(history.at(-1)).toEqual({
        time: start / 1000,
        open: 60,
        high: 66,
        low: 57,
        close: 61,
        volume: 21,
      });
    });
  });
  it("rolls the simulated reference close and volume at midnight in India", async () => {
    const midnight = Date.UTC(2026, 5, 5, 18, 30);
    await transaction(async (t) => {
      await t.run("UPDATE market_quotes SET ts=?,prev=75,price=100,volume=200 WHERE instrument=?", [
        midnight - 1,
        option,
      ]);
      const first = (await updateMarket(t, midnight)).find((q) => q.id === option)!;
      expect(Number(first.prev)).toBe(100);
      expect(first.volume).toBeLessThanOrEqual(12);
      const next = (await updateMarket(t, midnight + 5000)).find((q) => q.id === option)!;
      expect(Number(next.prev)).toBe(100);
      expect(next.volume).toBeGreaterThan(first.volume);
    });
  });
  it("fills multiple lots in tranches and charges brokerage once", async () => {
    const o = await submit({ lots: 3 });
    expect(o.status).toBe("Open");
    await step();
    const a = await transaction((t) => ownOrder(t, owner, o.id));
    expect(a.status).toBe("Partial");
    expect(a.filled).toBe(8);
    await step();
    await step();
    const r = await transaction((t) => ownOrder(t, owner, o.id));
    expect(r.status).toBe("Completed");
    expect(r.filled).toBe(24);
    expect(D(r.avg_price).eq("100.05")).toBe(true);
    const trades = await transaction((t) => broker.tradeHistory(t, owner));
    expect(trades.filter((r) => Number(JSON.parse(r.breakdown).brokerage) > 0)).toHaveLength(1);
    const acct = await transaction((t) => account(t, owner));
    expect(D(acct.reserved).eq(0)).toBe(true);
  });
  it("supports partial exits and closing, prevents overselling and reconciles P&L", async () => {
    await submit({ lots: 2 });
    await step();
    await step();
    await transaction((t) => price(t, "110"));
    expect((await submit({ side: "SELL" })).status).toBe("Open");
    expect((await submit({ side: "SELL", lots: 2 })).status).toBe("Rejected");
    await step();
    let p = (await transaction((t) => positions(t, owner)))[0];
    expect(p.qty).toBe(8);
    expect(D(p.realized).eq("79.20")).toBe(true);
    await submit({ side: "SELL" });
    await step();
    p = (await transaction((t) => positions(t, owner)))[0];
    expect(p.qty).toBe(0);
    expect(p.closed).toBeTruthy();
    const d = await transaction((t) => dashboard(t, owner, broker));
    expect(D(d.account.cash).minus(d.account.opening).eq(d.net)).toBe(true);
    expect((await submit({ side: "SELL" })).status).toBe("Rejected");
  });
  it("uses the order's own reserved funds for the first fill's flat brokerage", async () => {
    const q = await transaction((t) => broker.margin(t, owner, body({ lots: 2 })));
    await transaction((t) => t.run("UPDATE paper_accounts SET cash=? WHERE id=?", [q.margin, owner]));
    const order = await submit({ lots: 2 });
    expect(order.status).toBe("Open");
    await step();
    expect((await transaction((t) => ownOrder(t, owner, order.id))).status).toBe("Partial");
    await step();
    expect((await transaction((t) => ownOrder(t, owner, order.id))).status).toBe("Completed");
    const a = await transaction((t) => account(t, owner));
    expect(D(a.available).gte(0) && D(a.reserved).eq(0)).toBe(true);
  });
  it("rejects invalid sizes, tick prices, risk and stale marks", async () => {
    expect(ticket.safeParse(body({ lots: 1.5 })).success).toBe(false);
    expect((await submit({ type: "Limit", limit: "99.03" })).reason).toMatch(/tick/);
    expect((await submit({ lots: 26 })).reason).toMatch(/risk/);
    await transaction((t) => t.run("UPDATE market_quotes SET ts=0 WHERE instrument=?", [option]));
    expect((await submit()).reason).toMatch(/stale/);
  });
  it("enforces cash, deviation, daily loss and emergency stop while permitting exits", async () => {
    await transaction((t) => t.run("UPDATE paper_accounts SET cash='15' WHERE id=?", [owner]));
    expect((await submit()).reason).toMatch(/funds/);
    await transaction((t) => t.run("UPDATE paper_accounts SET cash='100000' WHERE id=?", [owner]));
    expect((await submit({ type: "Limit", limit: "20" })).reason).toMatch(/deviation/);
    await submit();
    await step();
    await transaction(async (t) => {
      await t.run("UPDATE risk_settings SET loss_limit='1' WHERE id=?", [owner]);
    });
    expect((await submit()).reason).toMatch(/loss/);
    await transaction((t) => t.run("UPDATE risk_settings SET halted=1 WHERE id=?", [owner]));
    expect((await submit()).reason).toMatch(/Emergency/);
    expect((await submit({ side: "SELL" })).status).toBe("Open");
  });
  it("matches limit and triggered stop orders only when conditions permit", async () => {
    const o = await submit({ type: "Limit", limit: "98.00" });
    await step();
    expect((await transaction((t) => ownOrder(t, owner, o.id))).filled).toBe(0);
    await transaction((t) => price(t, "97.90"));
    await step();
    expect((await transaction((t) => ownOrder(t, owner, o.id))).status).toBe("Completed");
    const s = await submit({ type: "SL", side: "SELL", trigger: "95", limit: "94" });
    await transaction((t) => price(t, "93"));
    await step();
    expect((await transaction((t) => ownOrder(t, owner, s.id))).status).toBe("Triggered");
    await transaction((t) => price(t, "94.50"));
    await step();
    expect((await transaction((t) => ownOrder(t, owner, s.id))).status).toBe("Completed");
    const sm = await submit({ type: "SL-M", trigger: "97" });
    await transaction((t) => price(t, "98"));
    await step();
    expect((await transaction((t) => ownOrder(t, owner, sm.id))).status).toBe("Completed");
  });
  it("modifies and cancels the remaining lot and rolls back an invalid modification", async () => {
    const o = await submit({ lots: 2 });
    await step();
    const old = await transaction((t) => account(t, owner));
    await expect(transaction((t) => modify(t, owner, o.id, body({ lots: 100000 })))).rejects.toThrow();
    expect((await transaction((t) => account(t, owner))).reserved).toBe(old.reserved);
    await transaction((t) => modify(t, owner, o.id, body({ lots: 3, type: "Limit", limit: "95" })));
    await transaction((t) => cancel(t, owner, o.id));
    expect(D((await transaction((t) => account(t, owner))).reserved).eq(0)).toBe(true);
    expect((await transaction((t) => ownOrder(t, owner, o.id))).filled).toBe(8);
  });
  it("serializes duplicate commands and refuses reusing a key with a different ticket", async () => {
    const key = uuid(),
      once = () => transaction((t) => command(t, owner, key, body(), () => place(t, owner, body())));
    const [a, b] = await Promise.all([once(), once()]);
    expect(a.id).toBe(b.id);
    await expect(
      transaction((t) =>
        command(t, owner, key, body({ lots: 2 }), () => place(t, owner, body({ lots: 2 }))),
      ),
    ).rejects.toThrow(/already used/);
  });
  it("calculates dated fee examples with decimal rounding and break-even", () => {
    const f = charge("10000", "BUY", defaultFees, true);
    expect(f.brokerage).toBe("10.00");
    expect(f.gst).toBe("2.34");
    expect(f.stamp).toBe("0.30");
    expect(f.stt).toBe("0.00");
    const c = calculator("100", "110", 10, defaultFees);
    expect(c.map((x) => x.brokerage)).toEqual(["0", "10", "20"]);
    expect(c[0].gross).toBe("100.00");
    expect(D(c[0].net).gt(c[2].net)).toBe(true);
  });
  it("leaves all live adapter operations unsupported", () => {
    expect(() => new KotakNeoBrokerAdapter().placeOrder()).toThrow(/not configured/);
    process.env.LIVE_TRADING_ENABLED = "true";
    try {
      expect(() => selectBroker()).toThrow(/Only paper/);
    } finally {
      delete process.env.LIVE_TRADING_ENABLED;
    }
  });
});
