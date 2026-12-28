import { articles, reviewNews } from "../market/news.js";
import { upstoxData } from "./upstox.js";
import { watchlist } from "./upstox-feed.js";
import { features } from "../replay/market.js";
import { HttpError, requireThat } from "../infrastructure/errors.js";
import { istDay } from "../infrastructure/time.js";
import { round } from "../infrastructure/numbers.js";

export function readCandles(raw, now) {
  const result = new Map();
  for (const row of raw) {
    requireThat(
      typeof row[0] === "string" && /(?:Z|[+-]\d{2}:\d{2})$/.test(row[0]),
      503,
      "Candle timestamp is missing its timezone.",
    );
    const start = new Date(row[0]),
      end = +start + 5 * 60000;
    requireThat(Number.isFinite(end), 503, "Invalid candle timestamp.");
    if (end > +now || istDay(start) !== istDay(now)) continue;
    const close = Number(row[4]),
      volume = Number(row[5]);
    requireThat(
      Number.isFinite(close) &&
        close > 0 &&
        close <= 10000000 &&
        Number.isSafeInteger(volume) &&
        volume >= 0,
      503,
      "Invalid candle price or volume.",
    );
    result.set(end, [round(close * 100), volume]);
  }
  return [...result].sort((a, b) => a[0] - b[0]);
}
export async function providerSnapshot(profile) {
  requireThat(
    process.env.UPSTOX_MARKET_TOKEN,
    503,
    "Set UPSTOX_MARKET_TOKEN in backend/.env to use read-only research.",
  );
  requireThat(
    profile.horizon === "Intraday",
    503,
    "Select Intraday for Upstox five-minute snapshots.",
  );
  try {
    const universe = watchlist(),
      ranked = [],
      excluded = [],
      now = new Date();
    for (const row of universe) {
      if (!["All sectors", row.sector].includes(profile.sector)) continue;
      const data = await upstoxData(
        "/v3/historical-candle/intraday/" +
          encodeURIComponent(row.instrument_key) +
          "/minutes/5",
      );
      const bars = readCandles(data.candles, now),
        last = bars.slice(-21);
      if (
        bars.length < 21 ||
        last.slice(1).some((b, i) => b[0] - last[i][0] !== 5 * 60000)
      ) {
        excluded.push(row.symbol + " · insufficient continuous completed bars");
        continue;
      }
      if (+now - bars.at(-1)[0] > 10 * 60000) {
        excluded.push(row.symbol + " · stale last candle");
        continue;
      }
      const closes = bars.map((b) => b[1][0]),
        volumes = bars.map((b) => b[1][1]);
      if (
        closes.at(-1) < profile.min_price * 100 ||
        closes.at(-1) > Math.min(profile.capital, profile.max_price) * 100 ||
        volumes.reduce((a, b) => a + b, 0) < profile.min_volume
      )
        continue;
      const [score, momentum, relative_volume] = features(closes, volumes);
      ranked.push({
        ...row,
        price: closes.at(-1),
        bar_end: new Date(bars.at(-1)[0]).toISOString(),
        score,
        momentum,
        relative_volume,
      });
    }
    const picks = ranked
      .sort((a, b) => b.score - a.score || a.symbol.localeCompare(b.symbol))
      .slice(0, 5);
    let news = {},
      news_issue = null;
    if (picks.length) {
      try {
        news = await upstoxData("/v2/news", {
          category: "instrument_keys",
          instrument_keys: picks.map((p) => p.instrument_key).join(","),
          page_size: 100,
        });
      } catch {
        news_issue =
          "Company news could not be retrieved. Check token and entitlement.";
      }
      for (const pick of picks) {
        pick.articles = articles(news[pick.instrument_key] || []);
        pick.review = reviewNews(pick.articles);
      }
    }
    return {
      as_of: now.toISOString(),
      profile,
      universe: universe.length,
      matched: ranked.length,
      candidates: picks,
      excluded,
      news_issue,
    };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(
      503,
      "Check the watchlist file and Upstox response format.",
    );
  }
}
