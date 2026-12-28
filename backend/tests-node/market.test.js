import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { zipSync, strToU8 } from "fflate";
import { DatabaseSync } from "node:sqlite";
import { setup, seed, report } from "./helpers.js";
import { RULES, measure, percentiles } from "../src/market/indicators.js";
import { ingest, price } from "../src/market/exchange.js";
import { marketDatabase } from "../src/market/repository.js";
import { continuous } from "../src/market/service.js";
import { stockPage, matchesPage } from "../src/brokers/stock-links.js";

test("all twenty calculations match the original Python reference", () => {
  const reference = JSON.parse(
    readFileSync(new URL("../src/data/parity.json", import.meta.url), "utf8"),
  );
  const values = measure(reference.bars);
  assert.equal(Object.keys(values).length, 20);
  for (const [key, expected] of Object.entries(reference.indicators))
    assert(
      Math.abs(values[key] - expected) < 1e-8,
      `${key}: ${values[key]} vs ${expected}`,
    );
  for (const sample of reference.indicator_cases) {
    const actual = measure(sample.bars);
    assert.deepEqual(
      Object.keys(actual).sort(),
      Object.keys(sample.indicators).sort(),
    );
    for (const [key, expected] of Object.entries(sample.indicators))
      assert(
        Math.abs(actual[key] - expected) < 1e-8,
        `${sample.name} ${key}: ${actual[key]} vs ${expected}`,
      );
  }
  assert.deepEqual(percentiles({ a: 5, b: 5, c: 8 }), { a: 25, b: 25, c: 100 });
  assert.deepEqual(percentiles({ a: 0 }), { a: 50 });
  assert.equal(price("1.005"), 100);
  assert.equal(price("1.015"), 102);
});

test("full and single-stock ranking, watchlists, search, bounds and missing history", async (t) => {
  const { market, request } = await setup(t);
  assert.equal(market.scan().results.length, 0);
  seed(market, 51);
  for (const rule of RULES) {
    const result = market.scan({ algorithm: rule.key });
    assert.equal(result.eligible, 7, rule.key);
    assert.equal(result.results.length, 5);
    const top = result.results[0];
    assert.equal(
      market.scan({ algorithm: rule.key, isin: top.stock.isin }).results[0]
        .score,
      top.score,
    );
  }
  assert.equal(market.scan().results[0].components.length, 20);
  assert.equal(market.scan({ minimum: 10000 }).eligible, 0);
  const search = await request("GET", "/market/stocks?q=company%206&size=2");
  assert.equal(search.body.total, 1);
  const isin = search.body.items[0].isin;
  assert.equal(
    (await request("PUT", "/market/watchlist/" + isin, { enabled: true }))
      .status,
    200,
  );
  assert.equal(market.stocks({ view: "watchlist" }).total, 1);
  assert.equal(
    market.scan({ algorithm: "gap", scope: "watchlist" }).results[0].stock.isin,
    isin,
  );
  assert.equal(
    (await request("POST", "/market/scan", { algorithm: "invented" })).status,
    422,
  );
  assert.equal(
    (await request("POST", "/market/scan", { minimum: 5, maximum: 2 })).status,
    422,
  );
});

test("CSV/ZIP import is atomic, idempotent, correctable and rejects invalid input", async (t) => {
  const { market } = await setup(t),
    db = market.store,
    blob = report("2024-05-02", 1);
  ingest(db, zipSync({ "udiff.csv": blob }));
  const revision = market.status().revision;
  ingest(db, blob);
  assert.equal(market.status().revision, revision);
  assert.throws(() =>
    ingest(db, Buffer.from(blob.toString().replaceAll(",NSE,CM", ",BSE,CM"))),
  );
  assert.equal(market.status().revision, revision);
  ingest(db, report("2024-05-02", 2));
  assert.equal(market.stock("INE000000000").close, 10200);
  assert.throws(() =>
    ingest(db, zipSync({ "one.csv": blob, "two.csv": blob })),
  );
  assert.throws(() => ingest(db, strToU8("bad,csv\na,b")));
  assert.throws(() =>
    ingest(
      db,
      Buffer.from(blob.toString().replaceAll("2024-05-02", "2024-02-30")),
    ),
  );
  assert.equal(
    continuous(
      [
        { day: "2024-01-01", close: 10000, previous: 10000 },
        { day: "2024-01-02", close: 5010, previous: 5000 },
      ],
      ["2024-01-02", "2024-01-01"],
    ).length,
    1,
  );
});

test("existing SQLite database migration retains broker preferences and stock links", (t) => {
  const folder = mkdtempSync(path.join(tmpdir(), "desk-migration-")),
    filename = path.join(folder, "markets.sqlite3");
  t.after(() => {
    assert.equal(path.dirname(folder), path.resolve(tmpdir()));
    rmSync(folder, { recursive: true, force: true });
  });
  const db = new DatabaseSync(filename);
  db.exec(
    readFileSync(new URL("../src/data/market.sql", import.meta.url), "utf8"),
  );
  db.exec(
    "INSERT INTO instruments VALUES('INE000000005','TEST5','Test Five','EQ',1); INSERT INTO broker_profiles VALUES(17,'Existing','https://broker.example/{symbol}'); UPDATE broker_preference SET profile_id=17 WHERE id=1; INSERT INTO broker_stock_links VALUES(17,'INE000000005','https://broker.example/five');",
  );
  db.close();
  const migrated = marketDatabase(filename);
  assert.equal(
    migrated.get("SELECT profile_id FROM broker_preference").profile_id,
    17,
  );
  assert.equal(
    migrated.get("SELECT url FROM broker_stock_links").url,
    "https://broker.example/five",
  );
  assert.equal(
    migrated.get("SELECT provider FROM broker_profiles WHERE id=17").provider,
    "custom",
  );
  migrated.close();
});

test("multi-broker account isolation, default persistence, exact links, deletion and validation", async (t) => {
  const { request, market } = await setup(t);
  seed(market, 1);
  const first = await request("POST", "/market/brokers", {
    name: "First account",
    provider: "groww",
  });
  assert.equal(first.status, 200);
  const firstId = first.body.default_id;
  const second = await request("POST", "/market/brokers", {
    name: "Second account",
    provider: "custom",
    template: "https://broker.example/{exchange}/{symbol}",
  });
  const secondId = second.body.profiles.find(
    (p) => p.name === "Second account",
  ).id;
  assert.notEqual(firstId, secondId);
  assert.equal(
    (
      await request("POST", "/market/brokers", {
        name: "First account",
        provider: "groww",
      })
    ).status,
    409,
  );
  await request("PUT", "/market/brokers/default", { id: secondId });
  const destination = await request(
    "GET",
    `/market/stocks/INE000000005/brokers/${secondId}/destination`,
  );
  assert.equal(destination.body.url, "https://broker.example/NSE/TEST5");
  await request("PUT", `/market/stocks/INE000000005/brokers/${secondId}/link`, {
    url: "https://broker.example/exact",
  });
  assert.equal(
    (
      await request(
        "GET",
        `/market/stocks/INE000000005/brokers/${secondId}/destination`,
      )
    ).body.url,
    "https://broker.example/exact",
  );
  assert.equal(
    (
      await request("PUT", "/market/brokers/" + secondId, {
        name: "Changed",
        provider: "groww",
      })
    ).status,
    422,
  );
  await request("DELETE", "/market/brokers/" + secondId);
  assert.equal(
    (await request("GET", "/market/brokers")).body.default_id,
    firstId,
  );
  assert.equal(
    (
      await request(
        "GET",
        `/market/stocks/INE000000005/brokers/${secondId}/destination`,
      )
    ).status,
    404,
  );
  for (const url of [
    "http://broker.example/",
    "https://user:password@broker.example/",
    "https://{symbol}.example/",
  ])
    assert.throws(() =>
      stockPage(url, { symbol: "TEST", isin: "INE000000005" }, true),
    );
  assert.equal(
    stockPage("https://broker.example/{symbol}", { symbol: "M&M" }, true),
    "https://broker.example/M%26M",
  );
  const page =
    '<script type="application/ld+json">{"identifier":{"value":"INE000000005"},"tickerSymbol":["NSE: TEST5"]}</script>';
  assert(matchesPage("upstox", page, "INE000000005", "TEST5"));
  assert(!matchesPage("upstox", page, "INE000000006", "TEST5"));
  const legacy = await request(
    "PUT",
    "/market/stocks/INE000000005/broker-settings",
    {
      profile_id: "new",
      name: "Legacy custom",
      template: "https://legacy.example/{isin}",
      stock_url: "",
    },
  );
  assert.equal(legacy.status, 200);
  assert.equal(
    legacy.body.profiles.find((p) => p.name === "Legacy custom").url,
    "https://legacy.example/INE000000005",
  );
  const invalidPreview = await request(
    "POST",
    "/market/stocks/INE000000005/broker-preview",
    {
      profile_id: "new",
      name: "Bad template",
      template: "http://unsafe.example/{symbol}",
      stock_url: "https://broker.example/exact",
    },
  );
  assert.equal(invalidPreview.status, 422);
});
