import { randomUUID } from "node:crypto";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { Plan } from "../brokers/automation-schemas.js";
import { JobInput } from "../reports/schemas.js";
import { HttpError, requireThat } from "../infrastructure/errors.js";
import { tools } from "./definitions.js";
import { ToolAgent } from "./agent.js";

export class Tools {
  constructor(db, auth, workspaces, rag, jobs) {
    this.db = db;
    this.auth = auth;
    this.workspaces = workspaces;
    this.rag = rag;
    this.jobs = jobs;
    this.assistant = new ToolAgent({
      auth,
      workspaces,
      createServer: (user, scopes) => this.server(user, scopes),
    });
  }
  catalog() {
    return Object.entries(tools).map(([name, t]) => ({
      name,
      description: t.description,
      scope: t.scope,
      inputSchema: z.toJSONSchema(t.schema, { unrepresentable: "any" }),
    }));
  }
  async execute(
    user,
    name,
    arguments_,
    scopes = ["read", "propose", "schedule"],
  ) {
    requireThat(
      this.db.get("SELECT active FROM users WHERE id=?", user.id)?.active,
      401,
      "Sign in to an active account.",
    );
    const tool = tools[name];
    requireThat(tool, 404, "Tool not found.");
    requireThat(
      scopes.includes(tool.scope),
      403,
      "This token does not allow this tool.",
    );
    const body = tool.schema.parse(arguments_),
      workspace = this.workspaces.get(user);
    let result;
    if (name === "search_stocks")
      result = workspace.market.stocks({ q: body.query, size: body.size });
    else if (name === "get_watchlist")
      result = workspace.market.stocks({ view: "watchlist", size: 100 });
    else if (name === "run_screen") result = workspace.market.scan(body);
    else if (name === "search_documents")
      result = await this.rag.search(user, body);
    else if (name === "preview_plan")
      result = await workspace.automation.evaluate(body.plan);
    else {
      if (name === "update_watchlist") workspace.market.stock(body.isin);
      if (name === "create_plan") {
        result = await workspace.automation.evaluate(body.plan);
        body.revision = workspace.automation.snapshot().revision;
      }
      if (name === "schedule_report")
        for (const id of body.document_ids) this.rag.document(user, id);
      const id = randomUUID();
      requireThat(
        this.db.get(
          "SELECT COUNT(*) AS n FROM action_proposals WHERE user_id=? AND status='pending' AND expires_at>?",
          user.id,
          Date.now(),
        ).n < 50,
        429,
        "Review your pending actions before creating more proposals.",
      );
      this.db.run(
        "INSERT INTO action_proposals(id,user_id,tool,arguments,created_at,expires_at) VALUES(?,?,?,?,?,?)",
        id,
        user.id,
        name,
        JSON.stringify(body),
        Date.now(),
        Date.now() + 30 * 60000,
      );
      result = {
        requires_confirmation: true,
        proposal_id: id,
        tool: name,
        arguments: body,
        ...(result ? { preview: result } : {}),
      };
    }
    this.auth.audit(user.id, "tool.executed", {
      tool: name,
      scope: tool.scope,
    });
    return result;
  }
  proposals(user) {
    return this.db
      .all(
        "SELECT id,tool,arguments,status,created_at,expires_at FROM action_proposals WHERE user_id=? AND status='pending' AND expires_at>? ORDER BY created_at DESC LIMIT 30",
        user.id,
        Date.now(),
      )
      .map((r) => ({ ...r, arguments: JSON.parse(r.arguments) }));
  }
  confirm(user, id, approve) {
    const row = this.db.get(
      "SELECT * FROM action_proposals WHERE id=? AND user_id=?",
      id,
      user.id,
    );
    requireThat(row, 404, "Action proposal not found.");
    if (row.status === "completed") return JSON.parse(row.result);
    requireThat(
      row.status === "pending" && row.expires_at > Date.now(),
      409,
      "Action is expired or already handled.",
    );
    const body = JSON.parse(row.arguments),
      workspace = this.workspaces.get(user);
    return this.db.transaction(() => {
      requireThat(
        this.db.run(
          "UPDATE action_proposals SET status=? WHERE id=? AND user_id=? AND status='pending'",
          approve ? "applying" : "rejected",
          id,
          user.id,
        ).changes,
        409,
        "Action is already handled.",
      );
      if (!approve) return { rejected: true };
      let result;
      if (row.tool === "update_watchlist")
        result = workspace.market.watch(body.isin, body.enabled);
      else if (row.tool === "create_plan")
        result = workspace.automation.save({
          revision: body.revision,
          plan: Plan.parse(body.plan),
        });
      else if (row.tool === "schedule_report")
        result = this.jobs.create(user, JobInput.parse(body));
      else throw new HttpError(422, "Unsupported action.");
      this.db.run(
        "UPDATE action_proposals SET status='completed',result=? WHERE id=? AND user_id=?",
        JSON.stringify(result),
        id,
        user.id,
      );
      this.auth.audit(user.id, "tool.confirmed", { id, tool: row.tool });
      return result;
    });
  }
  server(user, scopes) {
    const server = new McpServer({
      name: "stock-intelligence",
      version: "0.4.0",
    });
    for (const [name, tool] of Object.entries(tools))
      if (scopes.includes(tool.scope))
        server.registerTool(
          name,
          {
            description: tool.description,
            inputSchema: tool.schema,
            annotations: {
              readOnlyHint: tool.scope === "read",
              destructiveHint: false,
              openWorldHint: false,
            },
          },
          async (args) => {
            try {
              const result = await this.execute(user, name, args, scopes);
              return {
                content: [{ type: "text", text: JSON.stringify(result) }],
              };
            } catch (error) {
              return {
                isError: true,
                content: [
                  {
                    type: "text",
                    text:
                      error instanceof HttpError
                        ? error.detail
                        : "Tool input is invalid or the operation failed.",
                  },
                ],
              };
            }
          },
        );
    server.registerResource(
      "workspace",
      "stock-intelligence://workspace",
      { mimeType: "application/json" },
      async (uri) => ({
        contents: [
          {
            uri: uri.href,
            mimeType: "application/json",
            text: JSON.stringify({
              user: { id: user.id, name: user.name },
              tools: this.catalog().filter((t) => scopes.includes(t.scope)),
            }),
          },
        ],
      }),
    );
    return server;
  }
  async http(req, res) {
    const identity = this.auth.access(req),
      server = this.server(identity.user, identity.scopes);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.once("close", () => {
      transport.close();
      server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch {
      if (!res.headersSent)
        res.status(400).json({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32600, message: "Invalid MCP request." },
        });
    }
  }
  agent(user, question) {
    return this.assistant.run(user, question);
  }
}
