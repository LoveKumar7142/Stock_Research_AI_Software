import { z } from "zod";
import { routeAccess } from "./policy.js";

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
    const access = routeAccess(method.toUpperCase(), endpoint);
    const publicPath = access === "public";
    const mcp = access === "mcp";
    const guestMarket = access === "guest-read" || access === "guest-scan";
    operation.security = guestMarket
      ? [{}, { SessionCookie: [] }]
      : publicPath
        ? []
        : mcp
          ? [{ PersonalMCP: [] }]
          : [{ SessionCookie: [] }];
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
      if (!publicPath && !mcp)
        parameters.push({
          name: "X-CSRF-Token",
          in: "header",
          required: !guestMarket,
          schema: { type: "string" },
          description: "Session CSRF value from /api/v1/market/auth/session.",
        });
      if (mcp)
        parameters.splice(
          parameters.findIndex((p) => p.name === "X-Desk-Request"),
          1,
        );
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
