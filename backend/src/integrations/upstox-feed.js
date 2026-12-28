import "../infrastructure/environment.js";
import { readFileSync, writeFileSync, renameSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import protobuf from "protobufjs";
import WebSocket from "ws";
import { parse as csv } from "csv-parse/sync";
import { ROOT } from "../infrastructure/environment.js";
import { round } from "../infrastructure/numbers.js";
import { marketDatabase } from "../market/repository.js";
import { HttpError, requireThat } from "../infrastructure/errors.js";
import { upstoxData } from "./upstox.js";

const Wire = protobuf.Root.fromJSON({
  nested: {
    LTPC: {
      fields: {
        ltp: { type: "double", id: 1 },
        ltt: { type: "int64", id: 2 },
        cp: { type: "double", id: 4 },
      },
    },
    Feed: { fields: { ltpc: { type: "LTPC", id: 1 } } },
    Response: {
      fields: {
        feeds: { keyType: "string", type: "Feed", id: 2 },
        currentTs: { type: "int64", id: 3 },
      },
    },
  },
}).lookupType("Response");
export { Wire };
const cachePath = () =>
  (process.env.DESK_DB || path.join(ROOT, "var", "paper.sqlite3")).replace(
    /\.[^./\\]+$/,
    "",
  ) + ".upstox-feed.json";
export function decode(message, keys, prices, received = Date.now()) {
  const response = Wire.toObject(Wire.decode(message), { longs: Number });
  for (const [key, feed] of Object.entries(response.feeds || {})) {
    const quote = feed.ltpc;
    if (
      !keys.has(key) ||
      !quote ||
      !Number.isFinite(quote.ltp) ||
      quote.ltp <= 0 ||
      !Number.isSafeInteger(quote.ltt) ||
      quote.ltt <= 0 ||
      quote.ltt > received + 5000
    )
      continue;
    if (prices.get(key)?.event_ms > quote.ltt) continue;
    prices.set(key, {
      symbol: keys.get(key),
      price: round(quote.ltp * 100),
      event_ms: quote.ltt,
      received_ms: received,
    });
  }
}
export function publish(status, prices) {
  const target = cachePath(),
    temporary = target + "." + process.pid + ".tmp";
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(
    temporary,
    JSON.stringify({
      status,
      updated: Date.now() / 1000,
      quotes: [...prices.values()],
    }),
  );
  renameSync(temporary, target);
}
export function readStatus() {
  try {
    const state = JSON.parse(readFileSync(cachePath(), "utf8")),
      now = Date.now() / 1000;
    if (!Array.isArray(state.quotes) || !Number.isFinite(state.updated))
      throw new Error();
    if (state.status === "Connected" && now - state.updated > 15)
      state.status = "Stale connection";
    for (const q of state.quotes) {
      q.age = Math.max(0, round(now - q.event_ms / 1000));
      q.fresh =
        state.status === "Connected" &&
        q.age <= 5 &&
        now - q.received_ms / 1000 <= 5;
    }
    return state;
  } catch {
    return { status: "Offline", quotes: [] };
  }
}
export function watchlist(limit = 30) {
  let rows;
  if (process.env.UPSTOX_WATCHLIST)
    rows = csv(readFileSync(process.env.UPSTOX_WATCHLIST), {
      columns: true,
      bom: true,
      skip_empty_lines: true,
    });
  else {
    const db = marketDatabase();
    try {
      rows = db.all(
        "SELECT symbol,'NSE_EQ|' || isin AS instrument_key,'Unclassified' AS sector FROM watchlist JOIN instruments USING(isin) WHERE active=1 ORDER BY symbol",
      );
    } finally {
      db.close();
    }
  }
  requireThat(
    rows.length >= 1 && rows.length <= limit,
    503,
    `Choose 1–${limit} cash equities in the watchlist for this request.`,
  );
  const seen = new Set();
  for (const row of rows) {
    requireThat(
      /^NSE_EQ\|[A-Z0-9]{12}$/.test(row.instrument_key) &&
        !seen.has(row.instrument_key) &&
        row.symbol &&
        row.sector,
      503,
      "Check watchlist symbols, sectors and unique NSE instrument keys.",
    );
    seen.add(row.instrument_key);
  }
  return rows;
}
export async function runFeed() {
  requireThat(
    process.env.UPSTOX_MARKET_TOKEN,
    503,
    "Set UPSTOX_MARKET_TOKEN in backend/.env.",
  );
  const keys = new Map(
    watchlist(5000).map((r) => [r.instrument_key, r.symbol]),
  );
  let stopped = false,
    socket = null,
    delay = 1000;
  const stop = () => {
    stopped = true;
    socket?.close();
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    while (!stopped) {
      publish("Connecting", new Map());
      try {
        const auth = await upstoxData("/v3/feed/market-data-feed/authorize"),
          uri = new URL(auth.authorized_redirect_uri);
        requireThat(
          uri.protocol === "wss:" && uri.hostname.endsWith(".upstox.com"),
          503,
          "Invalid market feed location.",
        );
        if (stopped) break;
        await new Promise((resolve, reject) => {
          socket = new WebSocket(uri, {
            handshakeTimeout: 10000,
            maxPayload: 2 ** 20,
          });
          const prices = new Map();
          let heartbeat;
          socket.on("open", () => {
            socket.send(
              Buffer.from(
                JSON.stringify({
                  guid: randomUUID(),
                  method: "sub",
                  data: { mode: "ltpc", instrumentKeys: [...keys.keys()] },
                }),
              ),
            );
            let alive = true;
            socket.on("pong", () => {
              alive = true;
            });
            let ticks = 0;
            heartbeat = setInterval(() => {
              if (++ticks % 15 === 0) {
                if (!alive) return socket.terminate();
                alive = false;
                socket.ping();
              }
              publish("Connected", prices);
            }, 1000);
          });
          socket.on("message", (data, binary) => {
            if (!binary) return;
            try {
              decode(data, keys, prices);
              delay = 1000;
            } catch {
              socket.close();
            }
          });
          socket.once("error", reject);
          socket.once("close", resolve);
          socket.once("close", () => clearInterval(heartbeat));
        });
      } catch (error) {
        if (/HTTP (401|403)/.test(error.message))
          throw new HttpError(
            503,
            "Upstox rejected market-data authorization. Check token and entitlement.",
          );
      }
      if (!stopped) {
        publish("Reconnecting", new Map());
        await new Promise((resolve) => setTimeout(resolve, delay));
        delay = Math.min(60000, delay * 2);
      }
    }
  } finally {
    socket?.terminate();
    publish("Offline", new Map());
    process.removeListener("SIGINT", stop);
    process.removeListener("SIGTERM", stop);
  }
}
if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  runFeed().catch((error) => {
    console.error(
      error instanceof HttpError
        ? error.detail
        : "Market feed failed. Check backend/.env and connectivity.",
    );
    process.exitCode = 1;
  });
