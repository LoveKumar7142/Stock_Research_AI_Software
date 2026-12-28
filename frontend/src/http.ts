let sessionCSRF = "";
export const setSessionCSRF = (value: string) => {
  sessionCSRF = value;
};
export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (
    sessionCSRF &&
    init?.method &&
    !["GET", "HEAD", "OPTIONS"].includes(init.method.toUpperCase())
  )
    headers.set("X-CSRF-Token", sessionCSRF);
  const response = await fetch("/api/v1" + path, {
    ...init,
    headers,
    credentials: "same-origin",
  });
  if (response.status === 401)
    window.dispatchEvent(new Event("desk:unauthorized"));
  if (!response.ok) {
    const value = await response.json().catch(() => null);
    const detail = value?.detail;
    throw new Error(
      typeof detail === "string"
        ? detail
        : Array.isArray(detail)
          ? detail.map((e) => e.msg).join(" · ")
          : "Request failed (" + response.status + ").",
    );
  }
  return response.json() as Promise<T>;
}
