const name = "Nifty 50";
const indexKey = "NSE_INDEX|Nifty 50";
const formatPrice = new Intl.NumberFormat("en-IN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const formatTime = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});

export function wantsNiftyQuote(question) {
  return (
    /\b(?:nifty|nigty)\b/i.test(question) &&
    /\b(?:price|quote|level|ltp|bhaav|bhav|dam|daam)\b/i.test(question) &&
    !/\b(?:bank|fin|smallcap|midcap|sensex|option|options|future|futures|prediction|target|historical|yesterday|close|history|faq)\b|\bnifty\s+(?!50\b)\d+/i.test(
      question,
    )
  );
}

export function createPublicIndexLookup(fetcher = fetch) {
  let cached;
  let pending;
  return async () => {
    const token = process.env.UPSTOX_MARKET_TOKEN;
    if (process.env.DESK_PUBLIC_INDEX_QUOTES !== "1" || !token) {
      return "Nifty 50 is an index. Verified quotes aren’t enabled in this app. Check Nifty 50 on the NSE India website for the latest index level.";
    }
    if (cached?.expires > Date.now()) return cached.answer;
    if (!pending) {
      pending = (async () => {
        let answer =
          "The Nifty 50 quote feed is temporarily unavailable. Check the index on the NSE India website.";
        let ttl = 10000;
        try {
          const response = await fetcher(
            "https://api.upstox.com/v3/market-quote/quotes?instrument_key=" +
              encodeURIComponent(indexKey),
            {
              headers: {
                Authorization: "Bearer " + token,
                Accept: "application/json",
              },
              signal: AbortSignal.timeout(5000),
              redirect: "error",
            },
          );
          if (response.ok) {
            const body = await response.json();
            const quote = body.data?.["NSE_INDEX:Nifty 50"];
            const observed = Date.parse(quote?.timestamp);
            if (
              body.status === "success" &&
              Number.isFinite(quote?.last_price) &&
              quote.last_price > 0 &&
              Number.isFinite(observed) &&
              observed <= Date.now() + 60000
            ) {
              const updated = Number(quote.last_trade_time);
              const marketTime =
                Number.isSafeInteger(updated) &&
                updated > 0 &&
                updated <= observed
                  ? "\nLast update reported by the provider: " +
                    formatTime.format(updated) +
                    " IST."
                  : "";
              answer =
                name +
                " latest available level: " +
                formatPrice.format(quote.last_price) +
                " points.\nSource: Upstox. Snapshot: " +
                formatTime.format(observed) +
                " IST." +
                marketTime +
                "\nThe latest available level may be from an earlier session.";
              ttl = 30000;
            }
          } else await response.body?.cancel();
        } catch {
          // A quote is never fabricated when credentials or upstream data fail.
        }
        cached = { answer, expires: Date.now() + ttl };
        return answer;
      })().finally(() => {
        pending = undefined;
      });
    }
    return pending;
  };
}
