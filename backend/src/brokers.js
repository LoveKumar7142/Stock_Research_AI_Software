import { readFileSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { parse as csv } from "csv-parse/sync";
import { z } from "zod";
import { HttpError, requireThat, fetchJSON, fetchBytes } from "./http.js";

const directory = JSON.parse(
  readFileSync(
    new URL("./data/broker-directory.json", import.meta.url),
    "utf8",
  ),
);
const {
  brands,
  portals,
  stock_sites: stockSites,
} = JSON.parse(
  readFileSync(
    new URL("./data/broker-constants.json", import.meta.url),
    "utf8",
  ),
);
const automatic = new Set(["groww", "zerodha", ...Object.keys(stockSites)]);
export const providers = Object.fromEntries(
  directory.members.map((member) => {
    const [id, name] = brands[member] || [
      "nse-" + createHash("sha256").update(member).digest("hex").slice(0, 16),
      member,
    ];
    return [
      id,
      {
        id,
        name,
        member,
        automatic: automatic.has(id),
        balance_supported: ["groww", "upstox"].includes(id),
        portal: portals[id] || "",
      },
    ];
  }),
);
export const Account = z.strictObject({
  name: z.string().trim().min(1).max(160),
  provider: z.string().trim().max(64),
  template: z.string().trim().max(2000).default(""),
  portal: z.string().trim().max(2000).default(""),
});
export const BrokerDraft = z.strictObject({
  profile_id: z.union([z.enum(["groww", "new"]), z.number().int().positive()]),
  name: z.string().trim().max(60).default(""),
  template: z.string().trim().max(2000).default(""),
  stock_url: z.string().trim().max(2000).default(""),
});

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
export class Brokers {
  constructor(market, accountTokens) {
    this.market = market;
    this.db = market.store;
    this.accountTokens = accountTokens;
    this.cache = new Map();
  }
  catalog() {
    return {
      source: directory.source,
      as_of: directory.as_of,
      items: Object.values(providers).sort((a, b) =>
        a.name.localeCompare(b.name, "en"),
      ),
    };
  }
  account(id) {
    const row = this.db.get("SELECT * FROM broker_profiles WHERE id=?", id);
    requireThat(
      row,
      404,
      "This broker account was removed. Refresh your setup.",
    );
    return row;
  }
  profiles(stock = null) {
    const current = this.db.get(
      "SELECT profile_id FROM broker_preference WHERE id=1",
    ).profile_id;
    const rows = this.db.all(
      `SELECT p.*,coalesce(s.url,'') AS stock_url FROM broker_profiles p
      LEFT JOIN broker_stock_links s ON s.profile_id=p.id AND s.isin=? ORDER BY p.name COLLATE NOCASE,p.id`,
      stock?.isin || "",
    );
    return {
      default_id: current,
      profiles: rows.map((row) => ({
        ...row,
        portal: row.portal || portals[row.provider] || "",
        automatic: automatic.has(row.provider),
        balance_supported: ["groww", "upstox"].includes(row.provider),
        session_configured: this.accountTokens.has(row.id),
        ...(stock
          ? {
              url:
                stockPage(row.stock_url, stock) ||
                stockPage(row.template, stock, true),
            }
          : {}),
      })),
    };
  }
  save(body, accountId = null) {
    requireThat(
      body.provider === "custom" || providers[body.provider],
      422,
      "Select a broker from the directory or choose Custom broker.",
    );
    stockPage(body.template, { symbol: "SYMBOL", isin: "ISIN" }, true);
    stockPage(body.portal);
    try {
      return this.db.transaction(() => {
        if (accountId === null) {
          accountId = randomBytes(6).readUIntBE(0, 6) + 1;
          this.db.run(
            "INSERT INTO broker_profiles(id,name,template,provider,portal) VALUES(?,?,?,?,?)",
            accountId,
            body.name,
            body.template,
            body.provider,
            body.portal,
          );
          this.db.run(
            "UPDATE broker_preference SET profile_id=? WHERE id=1 AND profile_id IS NULL",
            accountId,
          );
        } else {
          requireThat(
            this.account(accountId).provider === body.provider,
            422,
            "Add a separate account for a different broker.",
          );
          this.db.run(
            "UPDATE broker_profiles SET name=?,template=?,portal=? WHERE id=?",
            body.name,
            body.template,
            body.portal,
            accountId,
          );
        }
        return this.profiles();
      });
    } catch (error) {
      if (error.code?.startsWith("ERR_SQLITE") && /UNIQUE/.test(error.message))
        throw new HttpError(
          409,
          "This account name already exists. Use a distinct label for another account.",
        );
      throw error;
    }
  }
  select(id) {
    this.account(id);
    this.db.run("UPDATE broker_preference SET profile_id=? WHERE id=1", id);
    return this.profiles();
  }
  remove(id) {
    const result = this.db.transaction(() => {
      this.account(id);
      const setup = this.db.get("SELECT plan FROM automation_setup WHERE id=1");
      if (setup.plan && JSON.parse(setup.plan).funds_account_id === id)
        this.db
          .run(`UPDATE automation_setup SET monitoring=0,revision=revision+1,report=NULL,checked=NULL,check_key=NULL,
        issue='Balance account removed. Select a new balance source.' WHERE id=1`);
      this.db.run(
        `UPDATE broker_preference SET profile_id=(SELECT id FROM broker_profiles WHERE id<>? ORDER BY name COLLATE NOCASE LIMIT 1) WHERE profile_id=?`,
        id,
        id,
      );
      this.db.run("DELETE FROM broker_stock_links WHERE profile_id=?", id);
      this.db.run("DELETE FROM broker_profiles WHERE id=?", id);
      return this.profiles();
    });
    this.accountTokens.delete(id);
    return result;
  }
  saveLink(isin, id, url) {
    return this.db.transaction(() => {
      const stock = this.market.stock(isin);
      this.account(id);
      if (stockPage(url, stock))
        this.db.run(
          "INSERT INTO broker_stock_links VALUES(?,?,?) ON CONFLICT(profile_id,isin) DO UPDATE SET url=excluded.url",
          id,
          isin,
          url,
        );
      else
        this.db.run(
          "DELETE FROM broker_stock_links WHERE profile_id=? AND isin=?",
          id,
          isin,
        );
      return this.profiles(stock);
    });
  }
  async cached(key, load, ttl = 3600000) {
    const cached = this.cache.get(key);
    if (cached && cached.until > Date.now()) return cached.value;
    const value = await load();
    if (this.cache.size >= 512)
      this.cache.delete(this.cache.keys().next().value);
    this.cache.set(key, { value, until: Date.now() + ttl });
    return value;
  }
  async groww(stock) {
    return this.cached("groww:" + stock.isin + ":" + stock.symbol, async () => {
      let rows;
      try {
        rows = (
          await fetchJSON(
            "https://groww.in/v1/api/search/v3/query/global/st_query?query=" +
              encodeURIComponent(stock.isin),
            { timeout: 6000 },
          )
        ).data.content;
        requireThat(Array.isArray(rows), 503, "Invalid Groww response.");
      } catch {
        throw new HttpError(
          503,
          "Groww lookup is unavailable. Retry or choose another broker.",
        );
      }
      const slugs = new Set(
        rows
          .filter(
            (r) =>
              r?.entity_type === "Stocks" &&
              r.isin === stock.isin &&
              r.nse_scrip_code === stock.symbol &&
              typeof r.search_id === "string" &&
              /^[a-z0-9-]{1,250}$/.test(r.search_id),
          )
          .map((r) => r.search_id),
      );
      requireThat(
        slugs.size === 1,
        404,
        "Groww returned no unique NSE stock page for this share.",
      );
      return "https://groww.in/stocks/" + [...slugs][0];
    });
  }
  async destination(isin, accountId) {
    const row = this.account(accountId),
      stock = this.market.stock(isin);
    const exact = this.db.get(
      "SELECT url FROM broker_stock_links WHERE profile_id=? AND isin=?",
      accountId,
      isin,
    );
    let url = exact
      ? stockPage(exact.url, stock)
      : stockPage(row.template, stock, true);
    try {
      if (!url && row.provider === "groww") url = await this.groww(stock);
      else if (!url && row.provider === "zerodha") {
        const symbols = await this.cached(
          "kite",
          async () => {
            const { bytes } = await fetchBytes(
              "https://api.kite.trade/instruments/NSE",
              { timeout: 10000 },
            );
            const result = new Map();
            for (const r of csv(bytes, {
              columns: true,
              bom: true,
              skip_empty_lines: true,
            }))
              if (
                r.exchange === "NSE" &&
                r.segment === "NSE" &&
                r.instrument_type === "EQ" &&
                /^\d+$/.test(r.instrument_token)
              ) {
                if (!result.has(r.tradingsymbol))
                  result.set(r.tradingsymbol, new Set());
                result.get(r.tradingsymbol).add(r.instrument_token);
              }
            return result;
          },
          86400000,
        );
        const tokens = symbols.get(stock.symbol);
        if (tokens?.size === 1)
          url =
            "https://kite.zerodha.com/chart/web/tvc/NSE/" +
            encodeURIComponent(stock.symbol) +
            "/" +
            [...tokens][0];
      } else if (!url && stockSites[row.provider])
        url = await this.publicPage(row.provider, stock);
    } catch (error) {
      if (error instanceof HttpError && row.provider === "groww") throw error;
      throw new HttpError(
        503,
        "Broker lookup is unavailable. Retry or save the exact stock link.",
      );
    }
    return { url: url || null };
  }
  async publicPage(provider, stock) {
    return this.cached(
      "page:" + provider + ":" + stock.isin + ":" + stock.symbol,
      async () => {
        let name = stock.name;
        if (!["upstox", "5paisa"].includes(provider)) {
          try {
            const names = await this.cached(
              "company-names",
              async () => {
                const { bytes } = await fetchBytes(
                  "https://archives.nseindia.com/content/equities/EQUITY_L.csv",
                  { timeout: 4000 },
                );
                return csv(bytes, {
                  columns: (header) => header.map((k) => k.trim()),
                  trim: true,
                  bom: true,
                  skip_empty_lines: true,
                });
              },
              86400000,
            );
            name =
              names.find(
                (r) =>
                  r["ISIN NUMBER"] === stock.isin && r.SYMBOL === stock.symbol,
              )?.["NAME OF COMPANY"] || name;
          } catch {
            /* Local instrument names can still produce verifiable matches. */
          }
        }
        const slug = name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "")
          .replace(/-limited$/, "-ltd");
        const ticker = encodeURIComponent(stock.symbol.toLowerCase());
        const make = (value) =>
          stockSites[provider]
            .replace("{slug}", value)
            .replace("{base}", value.replace(/-ltd$/, ""))
            .replace("{symbol}", ticker);
        const urls = [make(slug)];
        if (provider === "dhan" && !slug.startsWith(ticker + "-"))
          urls.push(make(ticker + "-" + slug));
        for (const url of urls) {
          let bytes;
          try {
            ({ bytes } = await fetchBytes(url, {
              timeout: 7000,
              limit: 8 * 1024 * 1024,
            }));
          } catch (error) {
            if (/HTTP (30[12378]|404)\./.test(error.message)) continue;
            throw error;
          }
          if (
            matchesPage(
              provider,
              bytes.toString("utf8"),
              stock.isin,
              stock.symbol,
            )
          )
            return url;
        }
        return null;
      },
    );
  }
  settings(stock) {
    const result = this.profiles(stock),
      groww = result.profiles.find(
        (p) => p.provider === "groww" && p.name === "Groww",
      );
    return {
      active:
        result.default_id === groww?.id || result.default_id === null
          ? "groww"
          : result.default_id,
      profiles: result.profiles
        .filter((p) => p.id !== groww?.id)
        .map(({ id, name, template, stock_url, url }) => ({
          id,
          name,
          template,
          stock_url,
          url,
        })),
    };
  }
  legacySave(stock, draft) {
    return this.db.transaction(() => {
      let id = draft.profile_id;
      if (id === "groww") {
        id = this.db.get(
          "SELECT id FROM broker_profiles WHERE provider='groww' ORDER BY id LIMIT 1",
        )?.id;
        if (!id)
          id = Number(
            this.db.run(
              "INSERT INTO broker_profiles(name,template,provider) VALUES('Groww','','groww')",
            ).lastInsertRowid,
          );
      } else {
        requireThat(
          draft.name && draft.name.toLowerCase() !== "groww",
          422,
          "Give the custom broker a distinct name.",
        );
        const templateURL = stockPage(draft.template, stock, true);
        const url = stockPage(draft.stock_url, stock) || templateURL;
        requireThat(
          id !== "new" || url,
          422,
          "Enter a reusable template or the exact link for this share.",
        );
        if (id === "new")
          id = Number(
            this.db.run(
              "INSERT INTO broker_profiles(name,template) VALUES(?,?)",
              draft.name,
              draft.template,
            ).lastInsertRowid,
          );
        else {
          this.account(id);
          this.db.run(
            "UPDATE broker_profiles SET name=?,template=? WHERE id=?",
            draft.name,
            draft.template,
            id,
          );
        }
        if (draft.stock_url)
          this.db.run(
            "INSERT INTO broker_stock_links VALUES(?,?,?) ON CONFLICT(profile_id,isin) DO UPDATE SET url=excluded.url",
            id,
            stock.isin,
            draft.stock_url,
          );
        else
          this.db.run(
            "DELETE FROM broker_stock_links WHERE profile_id=? AND isin=?",
            id,
            stock.isin,
          );
      }
      this.db.run("UPDATE broker_preference SET profile_id=? WHERE id=1", id);
      return this.settings(stock);
    });
  }
}
