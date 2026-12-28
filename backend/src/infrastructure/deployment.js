export const localHosts = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function deploymentConfig(env = process.env) {
  if (env.DESK_DEPLOYMENT !== "public") {
    if (env.DESK_DEPLOYMENT && env.DESK_DEPLOYMENT !== "local")
      throw new Error("DESK_DEPLOYMENT must be local or public.");
    return { origin: null };
  }
  let url;
  try {
    url = new URL(env.DESK_PUBLIC_URL);
  } catch {
    throw new Error("Set DESK_PUBLIC_URL to the public HTTPS origin.");
  }
  if (
    url.protocol !== "https:" ||
    url.origin !== env.DESK_PUBLIC_URL ||
    localHosts.has(url.hostname) ||
    url.username ||
    url.password
  )
    throw new Error(
      "DESK_PUBLIC_URL must be an HTTPS origin without a trailing slash or path.",
    );
  if (env.DESK_COOKIE_SECURE !== "1")
    throw new Error("Public deployment requires DESK_COOKIE_SECURE=1.");
  if ((env.DESK_BOOTSTRAP_TOKEN?.trim().length ?? 0) < 24)
    throw new Error(
      "Public deployment requires a random DESK_BOOTSTRAP_TOKEN of at least 24 characters.",
    );
  return { origin: url.origin };
}
