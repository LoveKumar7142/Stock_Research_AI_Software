import { z } from "zod";

export function registerMCP(add, { tools, auth, db }) {
  const p = "/api/v1/market";
  add("get", p + "/tools", () => ({ items: tools.catalog() }));
  add(
    "post",
    p + "/tools/run",
    (req, b) => tools.execute(req.user, b.name, b.arguments),
    z.strictObject({
      name: z.string().max(50),
      arguments: z.record(z.string(), z.unknown()),
    }),
  );
  add(
    "post",
    p + "/agent",
    (req, b) => tools.agent(req.user, b.question),
    z.strictObject({ question: z.string().trim().min(1).max(2000) }),
  );
  add("get", p + "/actions", (req) => ({
    items: tools.proposals(req.user),
  }));
  add(
    "post",
    p + "/actions/:action_id",
    (req, b) =>
      tools.confirm(
        req.user,
        z.string().uuid().parse(req.params.action_id),
        b.approve,
      ),
    z.strictObject({ approve: z.boolean() }),
  );
  add("get", p + "/access-tokens", (req) => ({
    items: db
      .all(
        "SELECT id,name,scopes,created_at,expires_at,last_used FROM access_tokens WHERE user_id=? ORDER BY created_at DESC",
        req.user.id,
      )
      .map((t) => ({ ...t, scopes: JSON.parse(t.scopes) })),
  }));
  add(
    "post",
    p + "/access-tokens",
    (req, b) => auth.token(req.user, b),
    z.strictObject({
      name: z.string().trim().min(1).max(80),
      days: z.number().int().min(1).max(90).default(30),
      scopes: z
        .array(z.enum(["read", "propose", "schedule"]))
        .min(1)
        .max(3)
        .default(["read"]),
    }),
  );
  add("delete", p + "/access-tokens/:token_id", (req) => {
    db.run(
      "DELETE FROM access_tokens WHERE id=? AND user_id=?",
      z.string().uuid().parse(req.params.token_id),
      req.user.id,
    );
    return { revoked: true };
  });
  add("post", p + "/mcp", (req, _, res) => tools.http(req, res));
  add("get", p + "/mcp", (_, __, res) =>
    res.status(405).json({
      detail: "Use stateless MCP POST with a personal Bearer token.",
    }),
  );
}
