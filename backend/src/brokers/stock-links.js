import { HttpError, requireThat } from "../infrastructure/errors.js";

export function stockPage(value, stock = {}, template = false) {
  if (!value) return null;
  try {
    const url = new URL(value),
      authority = value.slice(8).split(/[/?#]/)[0];
    if (
      !value.startsWith("https://") ||
      !url.hostname ||
      url.username ||
      url.password ||
      !/^[A-Za-z0-9.-]+(?::[0-9]+)?$/.test(authority) ||
      url.port === "0" ||
      /[\s\\\x00-\x1f\x7f]/.test(value)
    )
      throw new Error();
  } catch {
    throw new HttpError(
      422,
      "Enter an HTTPS stock-page URL with a fixed hostname and no login details.",
    );
  }
  if (template && !/\{(?:symbol|isin)\}/.test(value))
    throw new HttpError(
      422,
      "The template needs {symbol} or {isin} in its path, query or fragment.",
    );
  const values = { symbol: stock.symbol, isin: stock.isin, exchange: "NSE" };
  const url = template
    ? value.replace(/\{(symbol|isin|exchange)\}/g, (_, key) =>
        encodeURIComponent(values[key]),
      )
    : value;
  requireThat(
    !/[{}]/.test(url),
    422,
    "Use only {symbol}, {isin} or {exchange} in templates. Share links must be exact URLs.",
  );
  return url;
}
const unescape = (text) =>
  text.replace(/&(?:amp|quot|apos|lt|gt|#\d+|#x[0-9a-f]+);/gi, (value) => {
    const named = {
      "&amp;": "&",
      "&quot;": '"',
      "&apos;": "'",
      "&lt;": "<",
      "&gt;": ">",
    };
    return (
      named[value] ??
      String.fromCodePoint(
        value[2].toLowerCase() === "x"
          ? parseInt(value.slice(3, -1), 16)
          : parseInt(value.slice(2, -1), 10),
      )
    );
  });
export function matchesPage(provider, page, isin, symbol) {
  if (provider === "dhan") {
    const block = page.match(
      /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/,
    );
    if (!block) return false;
    return JSON.parse(block[1]).props.pageProps.stock_data.some(
      (item) => item.CSM_ISIN_CODE === isin && item.SYMBOL === symbol,
    );
  }
  if (provider === "angel") {
    const plain = page.replaceAll('\\"', '"'),
      anchor = '"NSESymbol":"' + symbol + '"',
      offset = plain.indexOf(anchor);
    return (
      offset >= 0 &&
      plain
        .slice(offset + anchor.length, offset + anchor.length + 1800)
        .split("}", 1)[0]
        .includes('"isin":"' + isin + '"')
    );
  }
  if (provider === "icici")
    return (
      page.includes(`<p>${isin}</p>`) &&
      unescape(page).includes(`<span>NSE</span> ${symbol}</div>`)
    );
  if (provider === "5paisa") return page.includes(`>${isin}</td>`);
  for (const block of page.matchAll(
    /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    try {
      const data = JSON.parse(block[1]);
      for (const entry of Array.isArray(data) ? data : [data])
        if (
          entry?.identifier?.value === isin &&
          Array.isArray(entry.tickerSymbol) &&
          entry.tickerSymbol.includes("NSE: " + symbol)
        )
          return true;
    } catch {
      /* Other structured-data blocks may describe the website, not a share. */
    }
  }
  return false;
}
