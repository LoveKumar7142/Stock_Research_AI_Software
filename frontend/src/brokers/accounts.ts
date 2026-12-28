import { useEffect, useState } from "react";
import { useMarket } from "../market/api";

export type BrokerProfile = {
  id: number;
  provider: string;
  name: string;
  template: string;
  portal: string;
  automatic: boolean;
  balance_supported: boolean;
  session_configured: boolean;
  stock_url: string;
  url?: string | null;
};
type Accounts = { default_id: number | null; profiles: BrokerProfile[] };
type Provider = {
  id: string;
  name: string;
  member: string;
  portal: string;
  automatic: boolean;
  balance_supported: boolean;
};
export type Directory = { items: Provider[]; source: string; as_of: string };
const changed = "desk-brokers-changed";
export function brokersChanged() {
  window.dispatchEvent(new Event(changed));
  try {
    localStorage.setItem(changed, String(Date.now()));
  } catch {
    /* Local-only refresh is sufficient here. */
  }
}
export function useBrokers(path = "/brokers") {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const refresh = () => setVersion((n) => n + 1);
    const sync = (e: StorageEvent) => {
      if (e.key === changed) refresh();
    };
    window.addEventListener(changed, refresh);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(changed, refresh);
      window.removeEventListener("storage", sync);
    };
  }, []);
  return useMarket<Accounts>(path, version);
}
