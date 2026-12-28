import { useQuery, QueryClient } from "@tanstack/react-query";
import type { Row, Session } from "./models";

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
