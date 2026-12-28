import { requireThat } from "../infrastructure/errors.js";
import { fetchJSON } from "./http-client.js";

export async function upstoxData(path, params = {}) {
  requireThat(
    process.env.UPSTOX_MARKET_TOKEN,
    503,
    "Configure UPSTOX_MARKET_TOKEN on the backend to retrieve company news.",
  );
  const url = new URL(path, "https://api.upstox.com");
  for (const [key, value] of Object.entries(params))
    url.searchParams.set(key, value);
  const response = await fetchJSON(url, {
    timeout: 10000,
    headers: { Authorization: "Bearer " + process.env.UPSTOX_MARKET_TOKEN },
  });
  requireThat(
    response.status === "success" && response.data,
    502,
    "Upstox reported an unsuccessful request.",
  );
  return response.data;
}
