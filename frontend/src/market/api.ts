import { useEffect, useState } from "react";
import { api } from "../http";
import { money } from "../format";

export type Stock = {
  isin: string;
  symbol: string;
  name: string;
  series: string;
  day: string | null;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  previous: number | null;
  volume: number | null;
  change: number | null;
  watched: boolean;
};
export type Candle = {
  day: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};
export type Rule = {
  key: string;
  name: string;
  family: string;
  bars: number;
  unit: string;
  description: string;
  lower: boolean;
};
export type Catalog = { items: Rule[]; groups: string[] };
export type MarketStatus = {
  instruments: number;
  watching: number;
  days: number;
  first_day: string | null;
  as_of: string | null;
  master_at: string | null;
  master_modified: string | null;
  revision: number;
  replay: boolean;
  broker: boolean;
  source: string;
  quoted: number;
  advancing: number;
  declining: number;
  unchanged: number;
  job: {
    running: boolean;
    phase: string;
    sessions: number;
    issue: string | null;
  };
};
export type StockList = {
  total: number;
  items: Stock[];
  page: number;
  size: number;
};
export type Detail = { stock: Stock; history: Candle[] };
export type ScanResult = {
  algorithm: string;
  as_of: string | null;
  universe: number;
  eligible: number;
  comparable: number;
  quoted: number;
  required: number;
  available: number | null;
  results: {
    stock: Stock;
    score: number;
    sessions: number;
    components: {
      key: string;
      name: string;
      value: number;
      score: number;
      unit: string;
    }[];
  }[];
};

export const readMarket = <T>(path: string, signal?: AbortSignal) =>
  api<T>("/market" + path, { signal });
export const sendMarket = <T>(
  path: string,
  value: unknown,
  method = "POST",
  signal?: AbortSignal,
) =>
  api<T>("/market" + path, {
    method,
    signal,
    headers: { "Content-Type": "application/json", "X-Desk-Request": "market" },
    body: JSON.stringify(value),
  });
export const sharePrice = (n: number | null) => (n === null ? "—" : money(n));
export const count = (n: number) => n.toLocaleString("en-IN");
export const sessionDate = (v: string | null) =>
  v
    ? new Intl.DateTimeFormat("en-GB", {
        year: "numeric",
        month: "short",
        day: "2-digit",
        timeZone: "Asia/Kolkata",
      }).format(new Date(v.length === 10 ? v + "T12:00:00+05:30" : v))
    : "Awaiting data";
export const signed = (v: number | null) =>
  v === null ? "—" : (v > 0 ? "+" : "") + v.toFixed(2) + "%";

export function useMarket<T>(
  path: string,
  version = 0,
  keepDataOnRefresh = false,
) {
  const [state, set] = useState({
    data: null as T | null,
    error: "",
    key: "",
    path: "",
  });
  const key = path + "@" + version;
  useEffect(() => {
    const controller = new AbortController();
    readMarket<T>(path, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) set({ data, error: "", key, path });
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          set((previous) => ({
            data:
              keepDataOnRefresh && previous.path === path
                ? previous.data
                : null,
            error: e.message,
            key,
            path,
          }));
      });
    return () => controller.abort();
  }, [path, key, keepDataOnRefresh]);
  if (state.key === key) return state;
  return {
    data: keepDataOnRefresh && state.path === path ? state.data : null,
    error: "",
    key,
  };
}

export type News = {
  title: string;
  summary: string;
  url: string;
  published: string;
  first_seen: string;
};
export type MarketFeed = {
  status: string;
  quotes: {
    symbol: string;
    price: number;
    age: number;
    fresh: boolean;
    event_ms: number;
  }[];
};
