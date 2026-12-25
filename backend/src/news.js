import { HttpError, requireThat, fetchJSON } from "./http.js";
import { isoNow } from "./config.js";

export function articles(rows, now = new Date()) {
  const kept = [],
    seen = new Set();
  for (const row of rows) {
    const url = row?.article_link;
    try {
      const parsed = new URL(url);
      if (
        parsed.protocol !== "https:" ||
        !parsed.hostname ||
        parsed.username ||
        parsed.password ||
        seen.has(url)
      )
        continue;
    } catch {
      continue;
    }
    const published = new Date(row.published_time),
      title = String(row.heading || "").trim();
    if (
      !Number.isFinite(+published) ||
      published > now ||
      now - published > 7 * 86400000 ||
      !title
    )
      continue;
    kept.push({
      title,
      summary: String(row.summary || "").slice(0, 1200),
      url,
      published: published.toISOString(),
      first_seen: now.toISOString(),
    });
    seen.add(url);
  }
  return kept;
}
export function reviewNews(items) {
  const flags = items
    .filter((a) =>
      /\b(default|insolvency|suspension|investigation|recall|fraud)\b/i.test(
        a.title + " " + a.summary,
      ),
    )
    .map((a) => a.title);
  return {
    verdict: flags.length
      ? "Review adverse language"
      : items.length
        ? "Read linked evidence"
        : "Wait for evidence",
    flags,
    publishers: new Set(items.map((a) => new URL(a.url).hostname)).size,
  };
}
export async function upstoxData(path, params = {}) {
  requireThat(
    process.env.UPSTOX_MARKET_TOKEN,
    503,
    "Configure UPSTOX_MARKET_TOKEN on the backend to retrieve company news.",
  );
  const url = new URL(path, "https://api.upstox.com");
  for (const [key, value] of Object.entries(params))
    url.searchParams.set(key, value);
  const response = await fetchJSON(url, {
    timeout: 10000,
    headers: { Authorization: "Bearer " + process.env.UPSTOX_MARKET_TOKEN },
  });
  requireThat(
    response.status === "success" && response.data,
    502,
    "Upstox reported an unsuccessful request.",
  );
  return response.data;
}
export async function stockNews(market, isin) {
  market.stock(isin);
  requireThat(
    process.env.UPSTOX_MARKET_TOKEN,
    503,
    "Configure UPSTOX_MARKET_TOKEN on the backend to retrieve company news.",
  );
  try {
    const key = "NSE_EQ|" + isin;
    const news = await upstoxData("/v2/news", {
      category: "instrument_keys",
      instrument_keys: key,
      page_size: 100,
    });
    const items = articles(news[key] || []);
    return { articles: items, review: reviewNews(items), as_of: isoNow() };
  } catch {
    throw new HttpError(
      502,
      "Company news could not be retrieved. Check the broker entitlement and try again.",
    );
  }
}
