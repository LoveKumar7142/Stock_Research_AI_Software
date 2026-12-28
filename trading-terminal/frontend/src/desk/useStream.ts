import { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import { qc } from "./api";
import type { Instrument, Session } from "./models";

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
