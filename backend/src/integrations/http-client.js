import { HttpError } from "../infrastructure/errors.js";

export async function fetchBytes(
  url,
  { timeout = 12000, limit = 32 * 1024 * 1024, ...options } = {},
) {
  const response = await fetch(url, {
    ...options,
    redirect: "manual",
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new HttpError(502, `Remote source returned HTTP ${response.status}.`);
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of response.body) {
    total += chunk.length;
    if (total > limit) {
      throw new HttpError(502, "Remote response exceeds the supported size.");
    }
    chunks.push(Buffer.from(chunk));
  }
  return { response, bytes: Buffer.concat(chunks) };
}
export async function fetchJSON(url, options) {
  const { bytes } = await fetchBytes(url, options);
  return JSON.parse(bytes.toString("utf8"));
}
