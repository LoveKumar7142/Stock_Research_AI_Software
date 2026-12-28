import { z } from "zod";
import { requireThat } from "../infrastructure/errors.js";
import { Scan } from "../market/service.js";
import { RULES, FAMILIES } from "../market/indicators.js";
import { ingest } from "../market/exchange.js";
import { stockNews } from "../market/news.js";
import { readStatus } from "../integrations/upstox-feed.js";

export function registerMarket(add, { db, market, globalMarket, platform }) {
  const prefix = "/api/v1/market";
  const guest = (req) => platform && !req.user;
  add("get", prefix + "/status", (req) => {
    const result = market.status();
    return guest(req) ? { ...result, watching: 0, broker: false } : result;
  });
  add("get", prefix + "/algorithms", () => ({
    items: RULES,
    groups: FAMILIES,
  }));
  add("get", prefix + "/stocks", (req) => {
    const result = market.stocks(req.query);
    if (guest(req)) for (const stock of result.items) stock.watched = false;
    return result;
  });
  add("get", prefix + "/stocks/:isin", (req) => {
    const result = market.detail(req.params.isin);
    if (guest(req)) result.stock.watched = false;
    return result;
  });
  add(
    "put",
    prefix + "/watchlist/:isin",
    (req, b) => market.watch(req.params.isin, b.enabled),
    z.strictObject({ enabled: z.boolean() }),
  );
  add(
    "post",
    prefix + "/scan",
    (req, b) => {
      const result = market.scan(b);
      if (guest(req))
        for (const item of result.results) item.stock.watched = false;
      return result;
    },
    Scan,
  );
  add("post", prefix + "/import", (req) => {
    if (platform) platform.auth.admin(req.user);
    requireThat(
      Buffer.isBuffer(req.body),
      422,
      "Upload the original CSV or ZIP file.",
    );
    return ingest(db, req.body);
  });
  add(
    "post",
    prefix + "/sync",
    (req) => {
      if (platform) platform.auth.admin(req.user);
      return globalMarket.sync();
    },
    null,
    { status: 202 },
  );
  add("get", prefix + "/feed", () => {
    const state = readStatus();
    if (!platform) return state;
    const symbols = new Set(
      market
        .stocks({ view: "watchlist", size: 100 })
        .items.map((s) => s.symbol),
    );
    return {
      ...state,
      quotes: state.quotes.filter((q) => symbols.has(q.symbol)),
    };
  });
  add("get", prefix + "/stocks/:isin/news", (req) =>
    stockNews(market, req.params.isin),
  );
}
