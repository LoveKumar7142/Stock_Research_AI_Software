import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { setup } from "./helpers.js";
import * as m from "../src/replay/market.js";
import {
  Profile,
  Risk,
  Replay,
  exitTrigger,
  START_CASH,
} from "../src/replay/service.js";
import { Wire, decode } from "../src/integrations/upstox-feed.js";
import { articles, reviewNews } from "../src/market/news.js";
import { readCandles } from "../src/integrations/upstox-snapshot.js";

const comparable = (value) => JSON.parse(JSON.stringify(value));
test("frozen replay, research report and outlook preserve original Python results", () => {
  const reference = JSON.parse(
    readFileSync(new URL("../src/data/parity.json", import.meta.url), "utf8"),
  );
  assert.deepEqual(m.outlook(m.FIRST), reference.outlook);
  assert.deepEqual(
    m.buildReport(Profile.parse({}), Risk.parse({}), m.FIRST),
    reference.report,
  );
});
test("concurrent command retries are idempotent, conflicting reuse fails, next-bar fills and closes reconcile", async (t) => {
  const { replay, request } = await setup(t, { enableReplay: true }),
    report = replay.scan(),
    pick = report.candidates.find((p) => p.status === "Eligible"),
    key = randomUUID();
  const body = { run_id: report.id, symbol: pick.symbol };
  const results = await Promise.all([
    request("POST", "/orders/paper", body, { "Idempotency-Key": key }),
    request("POST", "/orders/paper", body, { "Idempotency-Key": key }),
  ]);
  assert.deepEqual(
    results.map((r) => r.status),
    [200, 200],
  );
  assert.deepEqual(results[0].body, results[1].body);
  assert.equal((await request("POST", "/orders/paper", body)).status, 409);
  assert.equal(
    (await request("POST", "/replay/advance", {}, { "Idempotency-Key": key }))
      .status,
    409,
  );
  assert.equal((await request("POST", "/replay/advance", {})).status, 200);
  const desk = (await request("GET", "/desk")).body,
    position = desk.portfolio.positions[0];
  assert.equal(desk.orders.length, 1);
  assert.equal(desk.orders[0].status, "Filled");
  assert(position.qty > 0);
  assert(position.qty * position.entry <= report.profile.capital * 100);
  assert.equal(
    (await request("POST", "/controls/liquidate", { symbol: position.symbol }))
      .status,
    200,
  );
  const closed = replay.snapshot();
  assert.equal(closed.portfolio.cash, START_CASH + closed.orders[0].realized);
  assert.equal(closed.portfolio.positions.length, 0);
});
test("replay revisions, evidence cutoff, loss protection, automation and overnight book remain enforced", async (t) => {
  const { replay, request } = await setup(t, { enableReplay: true });
  const report = replay.scan(),
    pick = report.candidates.find((p) => p.status === "Eligible");
  assert(
    report.candidates.every(
      (c) =>
        c.history.length === m.FIRST + 1 &&
        c.evidence.every((e) => e.first_seen <= report.as_of),
    ),
  );
  await request("POST", "/orders/paper", {
    run_id: report.id,
    symbol: pick.symbol,
  });
  await request("POST", "/controls/halt", { enabled: true });
  assert.equal(replay.snapshot().orders[0].status, "Cancelled");
  assert.equal(
    (
      await request("POST", "/orders/paper", {
        run_id: report.id,
        symbol: pick.symbol,
      })
    ).status,
    409,
  );
  await request("POST", "/controls/halt", { enabled: false });
  await request("POST", "/replay/advance", {});
  assert.equal(
    (
      await request("POST", "/orders/paper", {
        run_id: report.id,
        symbol: pick.symbol,
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await request(
        "PUT",
        "/profiles/active",
        { ...report.profile, max_price: 1, min_price: 1 },
        { "If-Match": "0" },
      )
    ).status,
    409,
  );
  const empty = await request(
    "PUT",
    "/profiles/active",
    { ...report.profile, max_price: 1, min_price: 1 },
    { "If-Match": "1" },
  );
  assert.deepEqual(empty.body.candidates, []);
  assert.deepEqual(exitTrigger({ open: 100, high: 130, low: 70 }, 90, 120), [
    90,
    "Stop loss",
  ]);
  assert.deepEqual(exitTrigger({ open: 122, high: 130, low: 70 }, 90, 120), [
    122,
    "Gap through target",
  ]);
});
test("intraday automatic entries never carry overnight; long-term positions preserve their configured book", async (t) => {
  const { replay, request } = await setup(t, { enableReplay: true });
  await request("POST", "/automation", { enabled: true });
  replay.db.transaction(() => {
    while (replay.account().cursor < m.SESSION_BARS - 1) replay.advance();
  });
  assert(
    replay.db.get("SELECT COUNT(*) AS n FROM orders WHERE side='Sell'").n > 0,
  );
  assert.equal(replay.db.get("SELECT COUNT(*) AS n FROM positions").n, 0);
  assert.equal(
    replay.db.get("SELECT COUNT(*) AS n FROM orders WHERE status='Queued'").n,
    0,
  );
  replay.db.transaction(() => replay.advance());
  assert.equal(replay.account().day_equity, replay.account().cash);
  const second = new Replay(":memory:");
  t.after(() => second.db.close());
  second.db.transaction(() => {
    second.configure("risk", Risk.parse({ stop_pct: 30, target_pct: 100 }));
    const report = second.configure(
        "profile",
        Profile.parse({ horizon: "Long term" }),
      ),
      pick = report.candidates.find((c) => c.status === "Eligible");
    assert(pick.filing.available <= report.as_of.slice(0, 10));
    second.queue(report.id, pick.symbol);
    while (second.account().cursor < m.SESSION_BARS) second.advance();
    const position = second.db.get("SELECT * FROM positions");
    assert.equal(position.book, "Long term");
    assert.equal(
      second.account().day_equity,
      second.account().cash +
        position.qty * m.barAt(position.symbol, m.SESSION_BARS - 1).close,
    );
  });
});
test("replay restart reuses persisted immutable reports and commands", (t) => {
  const folder = mkdtempSync(path.join(tmpdir(), "desk-restart-")),
    filename = path.join(folder, "paper.sqlite3");
  t.after(() => {
    assert.equal(path.dirname(folder), path.resolve(tmpdir()));
    rmSync(folder, { recursive: true, force: true });
  });
  let replay = new Replay(filename);
  const report = comparable(replay.scan());
  replay.db.transaction(() => replay.advance());
  replay.db.close();
  replay = new Replay(filename);
  assert.equal(replay.account().cursor, m.FIRST + 1);
  assert.deepEqual(
    JSON.parse(
      replay.db.get("SELECT payload FROM runs WHERE id=?", report.id).payload,
    ),
    Object.fromEntries(Object.entries(report).filter(([key]) => key !== "id")),
  );
  replay.db.close();
});
test("read-only provider keeps only completed bars, safe dated news and ordered LTPC ticks", () => {
  const now = new Date("2026-12-08T12:00:00+05:30"),
    key = "NSE_EQ|INE040A01034";
  const rows = Array.from({ length: 25 }, (_, i) => [
    new Date(+now - i * 5 * 60000).toISOString(),
    105,
    105,
    104,
    105 - i * 0.02,
    10000,
    0,
  ]);
  const candles = readCandles(rows, now);
  assert.equal(candles.length, 24);
  assert(candles.every(([end]) => end <= +now));
  const item = {
    heading: "Company update",
    summary: "Summary",
    published_time: +now - 1000,
    article_link: "https://example.com/report",
  };
  const news = articles(
    [item, item, { ...item, article_link: "javascript:void(0)" }],
    now,
  );
  assert.equal(news.length, 1);
  assert.equal(reviewNews(news).publishers, 1);
  const prices = new Map(),
    keys = new Map([[key, "TEST"]]);
  const encode = (ltp, ltt) =>
    Wire.encode(
      Wire.create({ feeds: { [key]: { ltpc: { ltp, ltt } } } }),
    ).finish();
  decode(encode(123.45, +now), keys, prices, +now);
  assert.equal(prices.get(key).price, 12345);
  decode(encode(10, +now - 1000), keys, prices, +now);
  assert.equal(prices.get(key).price, 12345);
  decode(encode(NaN, +now + 1), keys, prices, +now);
  assert.equal(prices.get(key).price, 12345);
});
