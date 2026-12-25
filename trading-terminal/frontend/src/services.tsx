import { createContext, useContext, useState, useEffect, useRef, type ReactNode } from "react";
import { useQuery, QueryClient } from "@tanstack/react-query";
import { configureStore, createSlice } from "@reduxjs/toolkit";
import { io } from "socket.io-client";
export type Row = Record<string, any>;
export type Instrument = {
  id: string;
  symbol: string;
  venue: string;
  kind: string;
  underlying: string;
  expiry: string | null;
  strike: string | null;
  opt: string | null;
  lot: number;
  tick: string;
  price: string;
  bid: string;
  ask: string;
  prev: string;
  oi: number;
  volume: number;
  ts: number;
};
export type Session = { owner: string; login: string; csrf: string; expires: number };
export const qc = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: 2000, refetchOnWindowFocus: true } },
});
let csrf = "";
export function sessionToken(s: Session | null) {
  csrf = s?.csrf || "";
}
export async function request<T = Row>(
  path: string,
  method = "GET",
  data?: unknown,
  key?: string,
): Promise<T> {
  const r = await fetch("/api/" + path, {
    method,
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      "X-Terminal-Client": "1",
      "X-CSRF-Token": csrf,
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  const v = await r.json().catch(() => ({ error: "Terminal API unavailable" }));
  if (!r.ok) {
    if (r.status === 401 && csrf) window.dispatchEvent(new Event("session-expired"));
    throw Error(v.error || "Request failed");
  }
  return v;
}
export function useData<T = Row>(path: string, enabled = true) {
  return useQuery<T>({ queryKey: [path], queryFn: () => request<T>(path), enabled });
}
export const format = (n: unknown) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(n || 0));
export const when = (n: unknown) =>
  new Date(Number(n)).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
export const pct = (i: Instrument) =>
  Number(i.prev) ? (100 * (Number(i.price) - Number(i.prev))) / Number(i.prev) : 0;
export const sign = (n: number) => (n >= 0 ? "+" : "") + n.toFixed(2);
const ui = createSlice({
  name: "ui",
  initialState: { dark: localStorage.getItem("delta-theme") === "dark", collapsed: false },
  reducers: {
    theme: (s) => {
      s.dark = !s.dark;
      localStorage.setItem("delta-theme", s.dark ? "dark" : "light");
    },
    sidebar: (s) => {
      s.collapsed = !s.collapsed;
    },
  },
});
export const store = configureStore({ reducer: ui.reducer });
export const { theme, sidebar } = ui.actions;
export type TicketInit = {
  i: Instrument;
  side: "BUY" | "SELL";
  product?: string;
  order?: Row;
  lots?: number;
};
type Desk = {
  session: Session;
  logout: () => void;
  instruments: Instrument[];
  online: boolean;
  ticket: (t: TicketInit) => void;
  details: (i: Instrument) => void;
  toast: (s: string) => void;
};
export const Context = createContext<Desk>(null!);
export const useDesk = () => useContext(Context);
export function useStream(session: Session, ids: string[]) {
  const [online, setOnline] = useState(false);
  const key = ids.join("|"),
    ref = useRef<ReturnType<typeof io> | null>(null),
    latest = useRef(ids);
  latest.current = ids;
  useEffect(() => {
    const socket = io({ auth: { csrf: session.csrf }, withCredentials: true });
    ref.current = socket;
    const offline = () => {
      setOnline(false);
      socket.disconnect();
    };
    const reconnect = () => {
      socket.connect();
    };
    window.addEventListener("offline", offline);
    window.addEventListener("online", reconnect);
    let last = 0;
    const refresh = () => {
      for (const k of [
        "orders",
        "trades",
        "positions",
        "holdings",
        "dashboard",
        "settings",
        "watchlists",
      ])
        void qc.invalidateQueries({ queryKey: [k] });
    };
    socket.on("connect", () => {
      last = Date.now();
      setOnline(true);
      socket.emit("subscribe", latest.current);
      refresh();
    });
    socket.on("disconnect", () => setOnline(false));
    socket.on("connect_error", () => setOnline(false));
    socket.on("heartbeat", () => {
      last = Date.now();
      setOnline(true);
    });
    const apply = (rows: Instrument[]) => {
      const map = new Map(rows.map((r) => [r.id, r]));
      qc.setQueryData<Instrument[]>(["instruments"], (old) =>
        old?.map((x) => (map.has(x.id) ? { ...x, ...map.get(x.id) } : x)),
      );
    };
    socket.on("market", (rows) => {
      last = Date.now();
      apply(rows);
      void qc.invalidateQueries({
        predicate: (q) =>
          String(q.queryKey[0]).startsWith("candles/") ||
          String(q.queryKey[0]).startsWith("depth/") ||
          ["dashboard", "positions", "holdings"].includes(String(q.queryKey[0])),
      });
    });
    socket.on("indices", apply);
    socket.on("order", refresh);
    const timer = setInterval(() => {
      if (Date.now() - last > 15000) setOnline(false);
    }, 3500);
    return () => {
      clearInterval(timer);
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", reconnect);
      socket.disconnect();
      ref.current = null;
    };
  }, [session.csrf]);
  useEffect(() => {
    ref.current?.emit("subscribe", latest.current);
  }, [key]);
  return online;
}
export function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className="modal"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button className="icon" aria-label="Close dialog" onClick={onClose}>
          ×
        </button>
      </header>
      {children}
    </dialog>
  );
}
export function Load({ error }: { error?: Error | null }) {
  return error ? (
    <p role="alert" className="error">
      {error.message}
    </p>
  ) : (
    <div aria-label="Loading" className="skeleton" />
  );
}
