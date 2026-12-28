import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { unzipSync } from "fflate";
import { parse as csv } from "csv-parse/sync";
import Decimal from "decimal.js";
import { HttpError, requireThat } from "../infrastructure/errors.js";
import { fetchBytes } from "../integrations/http-client.js";
import { isoNow, istDay } from "../infrastructure/time.js";

export const LIMIT = 32 * 1024 * 1024;
export const SERIES = ["EQ", "BE", "BZ", "SM", "ST"];
export const ISIN = /^INE[A-Z0-9]{9}$/;
export const MASTER_URL =
  "https://assets.upstox.com/market-quote/instruments/exchange/NSE.json.gz";
const FIELDS = [
  "TradDt",
  "ISIN",
  "SctySrs",
  "TckrSymb",
  "FinInstrmNm",
  "OpnPric",
  "HghPric",
  "LwPric",
  "ClsPric",
  "PrvsClsgPric",
  "TtlTradgVol",
  "Src",
  "Sgmt",
];
const bad = (detail) => new HttpError(422, detail);
export function price(value) {
  try {
    const n = new Decimal(value || "0");
    if (!n.isFinite() || n.lt(0) || n.gt(10000000)) throw new Error();
    return n.times(100).toDecimalPlaces(0, Decimal.ROUND_HALF_EVEN).toNumber();
  } catch {
    throw bad("Invalid price in daily file.");
  }
}
export function parseReport(input, expected = null) {
  let blob = Buffer.from(input);
  requireThat(blob.length <= LIMIT, 413, "Daily report exceeds 32 MiB.");
  if (blob[0] === 0x50 && blob[1] === 0x4b) {
    try {
      let count = 0;
      const files = unzipSync(blob, {
        filter(file) {
          if (!file.name.toLowerCase().endsWith(".csv")) return false;
          if (++count !== 1 || file.originalSize > LIMIT) throw new Error();
          return true;
        },
      });
      requireThat(
        count === 1,
        422,
        "Choose one NSE UDiFF cash-market CSV or its original ZIP.",
      );
      blob = Buffer.from(Object.values(files)[0]);
    } catch {
      throw bad(
        "Choose a valid ZIP containing a single NSE UDiFF cash-market CSV (up to 32 MiB).",
      );
    }
  }
  requireThat(blob.length <= LIMIT, 413, "Daily CSV exceeds 32 MiB.");
  let rows;
  try {
    rows = csv(blob, {
      columns: true,
      bom: true,
      trim: true,
      skip_empty_lines: true,
      max_record_size: 262144,
    });
  } catch {
    throw bad("Invalid fields in the NSE daily report.");
  }
  requireThat(
    rows.length && FIELDS.every((k) => Object.hasOwn(rows[0], k)),
    422,
    "Expected an NSE CM UDiFF final bhavcopy with OHLCV and ISIN columns.",
  );
  let day = null;
  const selected = new Map();
  for (const row of rows) {
    const isin = row.ISIN,
      series = row.SctySrs;
    if (!SERIES.includes(series) || !ISIN.test(isin)) continue;
    requireThat(
      row.Src === "NSE" && row.Sgmt === "CM",
      422,
      "File must contain NSE cash-market data.",
    );
    const date = row.TradDt;
    requireThat(
      /^\d{4}-\d{2}-\d{2}$/.test(date) &&
        Number.isFinite(Date.parse(date)) &&
        new Date(date).toISOString().slice(0, 10) === date &&
        date <= istDay() &&
        (!day || day === date) &&
        (!expected || date === expected),
      422,
      "The trading date is inconsistent with the requested session.",
    );
    day = date;
    const [o, h, l, c, p] = [
      "OpnPric",
      "HghPric",
      "LwPric",
      "ClsPric",
      "PrvsClsgPric",
    ].map((k) => price(row[k]));
    requireThat(
      /^\d+$/.test(row.TtlTradgVol || "0"),
      422,
      "Invalid trade volume.",
    );
    const volume = Number(row.TtlTradgVol || 0);
    requireThat(
      Number.isSafeInteger(volume),
      422,
      "Trade volume exceeds supported precision.",
    );
    if (!volume || !o || !h || !l || !c) continue;
    requireThat(
      h >= Math.max(o, c) && l <= Math.min(o, c) && l <= h,
      422,
      "Inconsistent OHLCV values in daily file.",
    );
    if (
      selected.has(isin) &&
      SERIES.indexOf(selected.get(isin).series) <= SERIES.indexOf(series)
    )
      continue;
    selected.set(isin, {
      isin,
      symbol: row.TckrSymb,
      name: row.FinInstrmNm,
      series,
      open: o,
      high: h,
      low: l,
      close: c,
      previous: p,
      volume,
    });
  }
  requireThat(
    day && selected.size,
    422,
    "The report contains no supported NSE equity trades.",
  );
  return {
    day,
    rows: [...selected.values()],
    digest: createHash("sha256").update(blob).digest("hex"),
  };
}
export function ingest(
  store,
  blob,
  source = "Owner-imported NSE report",
  expected = null,
) {
  const { day, rows, digest } = parseReport(blob, expected);
  store.transaction(() => {
    if (
      store.get("SELECT digest FROM sessions WHERE day=?", day)?.digest ===
      digest
    )
      return;
    store.run(
      "INSERT OR REPLACE INTO sessions VALUES(?,?,?)",
      day,
      digest,
      source,
    );
    store.run("DELETE FROM candles WHERE day=?", day);
    const candle = store.db.prepare(
      "INSERT INTO candles VALUES(?,?,?,?,?,?,?,?)",
    );
    for (const r of rows)
      candle.run(
        r.isin,
        day,
        r.open,
        r.high,
        r.low,
        r.close,
        r.previous,
        r.volume,
      );
    if (
      !store.get("SELECT master_at FROM meta").master_at &&
      store.get("SELECT MAX(day) AS day FROM sessions").day === day
    ) {
      store.run("UPDATE instruments SET active=0");
      const instrument = store.db
        .prepare(`INSERT INTO instruments VALUES(?,?,?,?,1) ON CONFLICT(isin) DO UPDATE SET
        symbol=excluded.symbol,name=excluded.name,series=excluded.series,active=1`);
      for (const r of rows) instrument.run(r.isin, r.symbol, r.name, r.series);
    }
    store.run("UPDATE meta SET revision=revision+1");
  });
  return { day, instruments: rows.length };
}
export async function fetchMaster(store, stopped = () => false) {
  try {
    const { bytes, response } = await fetchBytes(MASTER_URL, {
      timeout: 25000,
    });
    const rows = JSON.parse(
      gunzipSync(bytes, { maxOutputLength: 96 * 1024 * 1024 }),
    );
    const selected = new Map();
    for (const row of rows) {
      const isin = row.isin,
        series = row.instrument_type;
      if (
        row.segment !== "NSE_EQ" ||
        !SERIES.includes(series) ||
        !ISIN.test(isin)
      )
        continue;
      const symbol = row.trading_symbol?.trim(),
        name = row.name?.trim();
      if (
        symbol &&
        name &&
        (!selected.has(isin) ||
          SERIES.indexOf(series) < SERIES.indexOf(selected.get(isin).series))
      )
        selected.set(isin, { isin, symbol, name, series });
    }
    requireThat(selected.size, 502, "Empty equity directory.");
    if (stopped()) return;
    store.transaction(() => {
      store.run("UPDATE instruments SET active=0");
      const query = store.db
        .prepare(`INSERT INTO instruments VALUES(?,?,?,?,1) ON CONFLICT(isin) DO UPDATE SET
        symbol=excluded.symbol,name=excluded.name,series=excluded.series,active=1`);
      for (const r of selected.values())
        query.run(r.isin, r.symbol, r.name, r.series);
      store.run(
        "UPDATE meta SET master_at=?,master_modified=?,revision=revision+1",
        isoNow(),
        response.headers.get("last-modified"),
      );
    });
    return selected.size;
  } catch {
    throw new HttpError(
      503,
      "The Upstox instrument directory could not be refreshed. Cached listings are still available.",
    );
  }
}
export async function fetchHistory(
  store,
  progress,
  stopped = () => false,
  sessions = 55,
) {
  const existing = new Set(
    store.all("SELECT day FROM sessions").map((r) => r.day),
  );
  const end = Date.parse(istDay() + "T12:00:00Z");
  let imported = 0;
  for (let back = 0; back < sessions * 2 + 15 && !stopped(); back++) {
    const day = new Date(end - back * 86400000).toISOString().slice(0, 10);
    if (!existing.has(day)) {
      const url = `https://archives.nseindia.com/content/cm/BhavCopy_NSE_CM_0_0_0_${day.replaceAll("-", "")}_F_0000.csv.zip`;
      let result;
      try {
        result = await fetchBytes(url);
      } catch (error) {
        if (/HTTP (404|410)\./.test(error.message)) continue;
        throw new HttpError(
          503,
          "NSE archive unavailable. Retry later or import the official daily CSV/ZIP in Data sources.",
        );
      }
      if (stopped()) return;
      ingest(store, result.bytes, "NSE archive", day);
    }
    progress(++imported);
    if (imported >= sessions) break;
  }
  if (!imported && !stopped())
    throw new HttpError(
      503,
      "No exchange reports were available for this date range.",
    );
  return imported;
}
