import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { createApp } from "../src/app.js";
import { ingest } from "../src/market/exchange.js";

export function report(day, slot, stocks = 7) {
  const rows = [
    "TradDt,ISIN,SctySrs,TckrSymb,FinInstrmNm,OpnPric,HghPric,LwPric,ClsPric,PrvsClsgPric,TtlTradgVol,Src,Sgmt",
  ];
  for (let i = 0; i < stocks; i++) {
    const price = 100 + (i + 1) * slot;
    rows.push(
      [
        day,
        "INE" + String(i).padStart(9, "0"),
        "EQ",
        "TEST" + i,
        "Test Company " + i,
        price,
        price + 2,
        price - 2,
        price,
        price - i - 1,
        10000 + i * 100 + slot * 10,
        "NSE",
        "CM",
      ].join(","),
    );
  }
  return Buffer.from(rows.join("\n"));
}
export function seed(market, count) {
  for (let n = 0; n < count; n++)
    ingest(
      market.store,
      report(new Date(Date.UTC(2024, 0, n + 1)).toISOString().slice(0, 10), n),
      "Test fixture",
    );
}
export async function setup(t, options = {}) {
  const context = await createApp({
    marketPath: ":memory:",
    replayPath: ":memory:",
    background: false,
    auth: false,
    ...options,
  });
  const server = createServer(context.app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = "http://127.0.0.1:" + server.address().port;
  t.after(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await context.close();
  });
  async function request(method, endpoint, body, headers = {}) {
    const paper = !endpoint.startsWith("/market/");
    const response = await fetch(origin + "/api/v1" + endpoint, {
      method,
      headers: {
        "X-Desk-Request": paper ? "paper" : "market",
        "Idempotency-Key": randomUUID(),
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    return {
      status: response.status,
      body: await response.json(),
      headers: response.headers,
    };
  }
  return { ...context, origin, request };
}
