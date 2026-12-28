import test from "node:test";
import assert from "node:assert/strict";
import {
  createPublicIndexLookup,
  wantsNiftyQuote,
} from "../src/market/index-quotes.js";

test("Nifty quote lookup recognizes the guest typo and requires a verified upstream snapshot", async (t) => {
  assert.equal(wantsNiftyQuote("what is nigty stock current price"), true);
  assert.equal(wantsNiftyQuote("bank nifty price"), false);
  assert.equal(wantsNiftyQuote("what is the price of nifty 100"), false);
  assert.equal(wantsNiftyQuote("predict the nifty 50 target price"), false);
  const names = ["DESK_PUBLIC_INDEX_QUOTES", "UPSTOX_MARKET_TOKEN"];
  const originals = names.map((name) => process.env[name]);
  t.after(() =>
    names.forEach((name, i) => {
      if (originals[i] === undefined) delete process.env[name];
      else process.env[name] = originals[i];
    }),
  );
  process.env.DESK_PUBLIC_INDEX_QUOTES = "0";
  process.env.UPSTOX_MARKET_TOKEN = "fake-token";
  let requests = 0;
  const lookup = createPublicIndexLookup(async (url) => {
    requests++;
    assert.equal(
      new URL(url).searchParams.get("instrument_key"),
      "NSE_INDEX|Nifty 50",
    );
    return Response.json({
      status: "success",
      data: {
        "NSE_INDEX:Nifty 50": {
          last_price: 25123.45,
          timestamp: "2026-12-24T15:31:00+05:30",
          last_trade_time: "0",
        },
      },
    });
  });
  assert.match(await lookup(), /quotes aren’t enabled/);
  assert.equal(requests, 0);
  process.env.DESK_PUBLIC_INDEX_QUOTES = "1";
  const [first, second] = await Promise.all([lookup(), lookup()]);
  assert.equal(first, second);
  assert.match(first, /25,123\.45 points/);
  assert.match(first, /Source: Upstox/);
  assert.match(first, /earlier session/);
  assert.equal(requests, 1);
  const invalid = createPublicIndexLookup(async () =>
    Response.json({ status: "success", data: {} }),
  );
  assert.match(await invalid(), /temporarily unavailable/);
});
