import { z } from "zod";

export class HttpError extends Error {
  constructor(status, detail) {
    super(detail);
    this.status = status;
    this.detail = detail;
  }
}
export function requireThat(ok, status, detail) {
  if (!ok) throw new HttpError(status, detail);
}
export const parse = (schema, body) => schema.parse(body);
export const id = (value) =>
  z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER).parse(value);

export function routes(app) {
  const paths = {};
  const add = (method, endpoint, fn, schema, options = {}) => {
    const openPath = endpoint.replace(/:([a-zA-Z_]+)/g, "{$1}");
    const parameters = [...endpoint.matchAll(/:([a-zA-Z_]+)/g)].map(
      (match) => ({
        name: match[1],
        in: "path",
        required: true,
        schema: { type: "string" },
      }),
    );
    const operation = {
      summary: options.summary || endpoint.split("/").slice(3).join(" "),
      parameters,
      responses: {
        200: { description: "Successful response" },
        422: { description: "Invalid request" },
      },
    };
    if (!["get", "head", "options"].includes(method)) {
      const market = endpoint.startsWith("/api/v1/market/");
      parameters.push({
        name: "X-Desk-Request",
        in: "header",
        required: true,
        schema: {
          type: "string",
          const: market ? "market" : "paper",
          default: market ? "market" : "paper",
        },
      });
      if (!market && endpoint !== "/api/v1/integrations/upstox/snapshot")
        parameters.push({
          name: "Idempotency-Key",
          in: "header",
          required: true,
          schema: { type: "string", format: "uuid" },
        });
      if (["/api/v1/profiles/active", "/api/v1/risk-config"].includes(endpoint))
        parameters.push({
          name: "If-Match",
          in: "header",
          required: true,
          schema: { type: "string" },
        });
    }
    if (schema) {
      operation.requestBody = {
        required: true,
        content: {
          "application/json": {
            schema: z.toJSONSchema(schema, { unrepresentable: "any" }),
          },
        },
      };
    }
    (paths[openPath] ??= {})[method] = operation;
    app[method](endpoint, async (req, res) => {
      const body = schema ? parse(schema, req.body) : req.body;
      const result = await fn(req, body, res);
      if (!res.headersSent)
        res.status(options.status || 200).json(result ?? null);
    });
  };
  return { add, paths };
}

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
