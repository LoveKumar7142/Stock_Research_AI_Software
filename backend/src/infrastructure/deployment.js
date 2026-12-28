export const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function deploymentConfig(env = process.env) {
  const mode = env.DESK_DEPLOYMENT || "local";
  if (mode === "local") return { mode, origin: null, listenHost: "127.0.0.1" };
  if (!["public", "render"].includes(mode))
    throw new Error("DESK_DEPLOYMENT must be local, public, or render.");
  if (mode === "render" && env.RENDER !== "true") {
    throw new Error("DESK_DEPLOYMENT=render requires a Render Web Service.");
  }
  const origin =
    mode === "render" ? env.RENDER_EXTERNAL_URL : env.DESK_PUBLIC_URL;
  let url;
  try {
    url = new URL(origin);
  } catch {
    throw new Error(
      mode === "render"
        ? "Render did not provide RENDER_EXTERNAL_URL."
        : "Set DESK_PUBLIC_URL to the public HTTPS origin.",
    );
  }
  if (
    url.protocol !== "https:" ||
    url.origin !== origin ||
    (mode === "render" &&
      (!url.hostname.endsWith(".onrender.com") || url.port)) ||
    localHosts.has(url.hostname) ||
    url.username ||
    url.password
  )
    throw new Error(
      "DESK deployment origin must be an HTTPS origin without a trailing slash or path.",
    );
  if (env.DESK_COOKIE_SECURE !== "1")
    throw new Error("Public deployment requires DESK_COOKIE_SECURE=1.");
  if ((env.DESK_BOOTSTRAP_TOKEN?.trim().length ?? 0) < 24)
    throw new Error(
      "Public deployment requires a random DESK_BOOTSTRAP_TOKEN of at least 24 characters.",
    );
  return {
    mode,
    origin: url.origin,
    listenHost: mode === "render" ? "0.0.0.0" : "127.0.0.1",
  };
}
