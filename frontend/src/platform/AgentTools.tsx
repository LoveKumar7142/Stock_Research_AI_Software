import { useState } from "react";
import { Bot } from "lucide-react";
import { sendMarket, useMarket } from "../market/api";
import { Notice } from "../ui";
import { Heading, date } from "./shared";

type Proposal = { id: string; tool: string; arguments: unknown };
const defaultArguments: Record<string, unknown> = {
  search_stocks: { query: "RELIANCE" },
  get_watchlist: {},
  run_screen: { algorithm: "best", scope: "watchlist" },
  search_documents: { query: "company risks" },
  update_watchlist: { isin: "INE002A01018", enabled: true },
  schedule_report: {
    name: "Watchlist research",
    scope: "watchlist",
    trigger: "market_import",
    include_ai: false,
  },
};
export function AgentTools({ onChange }: { onChange: () => void }) {
  const [version, setVersion] = useState(0),
    catalog = useMarket<{
      items: {
        name: string;
        description: string;
        scope: string;
        inputSchema: unknown;
      }[];
    }>("/tools"),
    proposals = useMarket<{ items: Proposal[] }>("/actions", version),
    tokens = useMarket<{
      items: {
        id: string;
        name: string;
        scopes: string[];
        expires_at: number;
      }[];
    }>("/access-tokens", version);
  const [question, setQuestion] = useState(
      "Find strong momentum stocks in my watchlist and explain the evidence.",
    ),
    [answer, setAnswer] = useState(""),
    [trace, setTrace] = useState<unknown>(null),
    [tool, setTool] = useState("search_stocks"),
    [arguments_, setArguments] = useState(
      JSON.stringify(defaultArguments.search_stocks, null, 2),
    );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [result, setResult] = useState<unknown>(null),
    [tokenName, setTokenName] = useState("Research client"),
    [token, setToken] = useState(""),
    [allowPropose, setAllowPropose] = useState(false);
  async function perform(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await work();
      setVersion((v) => v + 1);
      onChange();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Heading eyebrow="MCP-POWERED ACTIONS" title="AI tools">
        An assistant that uses your authorized tools. Proposed changes wait for
        your approval.
      </Heading>
      {error && <Notice>{error}</Notice>}
      <section className="card panel">
        <h2>
          <Bot size={20} /> Research assistant
        </h2>
        <form
          className="platformForm"
          onSubmit={(e) => {
            e.preventDefault();
            void perform(async () => {
              const r = await sendMarket<{ answer: string; tools: unknown }>(
                "/agent",
                { question },
              );
              setAnswer(r.answer);
              setTrace(r.tools);
            });
          }}
        >
          <label>
            Ask your assistant
            <textarea
              rows={3}
              required
              maxLength={2000}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
            />
          </label>
          <button className="primary" disabled={busy}>
            {busy ? "Working…" : "Ask assistant"}
          </button>
        </form>
        {answer && (
          <article className="conversationMessage assistant">
            <p className="platformText">{answer}</p>
            <details>
              <summary>Inspect MCP tool calls</summary>
              <pre>{JSON.stringify(trace, null, 2)}</pre>
            </details>
          </article>
        )}
      </section>
      <section className="card panel">
        <h2>Pending approvals</h2>
        <p>
          Review the exact action. Approval applies it once; rejection leaves it
          unapplied. Proposals expire after 30 minutes.
        </p>
        {!proposals.data?.items.length && (
          <p className="platformMuted">No pending changes.</p>
        )}
        {proposals.data?.items.map((p) => (
          <article className="proposalCard" key={p.id}>
            <b>{p.tool}</b>
            <pre>{JSON.stringify(p.arguments, null, 2)}</pre>
            <div className="platformActions">
              <button
                className="primary"
                disabled={busy}
                onClick={() =>
                  void perform(async () => {
                    await sendMarket("/actions/" + p.id, { approve: true });
                  })
                }
              >
                Approve action
              </button>
              <button
                className="secondary"
                disabled={busy}
                onClick={() =>
                  void perform(async () => {
                    await sendMarket("/actions/" + p.id, { approve: false });
                  })
                }
              >
                Reject
              </button>
            </div>
          </article>
        ))}
      </section>
      <div className="platformColumns">
        <section className="card panel">
          <h2>Tool explorer</h2>
          <p>
            Run a read tool without an AI call, or create a change proposal.
          </p>
          <form
            className="platformForm"
            onSubmit={(e) => {
              e.preventDefault();
              void perform(async () => {
                const args = JSON.parse(arguments_);
                setResult(
                  await sendMarket("/tools/run", {
                    name: tool,
                    arguments: args,
                  }),
                );
              });
            }}
          >
            <label>
              Tool
              <select
                aria-label="Tool"
                value={tool}
                onChange={(e) => {
                  setTool(e.target.value);
                  setArguments(
                    JSON.stringify(
                      defaultArguments[e.target.value] || {},
                      null,
                      2,
                    ),
                  );
                  setResult(null);
                }}
              >
                {catalog.data?.items.map((t) => (
                  <option key={t.name} value={t.name}>
                    {t.name} · {t.scope}
                  </option>
                ))}
              </select>
            </label>
            <p>
              {catalog.data?.items.find((t) => t.name === tool)?.description}
            </p>
            <label>
              Arguments (JSON)
              <textarea
                aria-label="Arguments (JSON)"
                rows={7}
                spellCheck={false}
                value={arguments_}
                onChange={(e) => setArguments(e.target.value)}
              />
            </label>
            <button className="secondary" disabled={busy}>
              Run tool
            </button>
          </form>
          {result !== null && (
            <details open>
              <summary>Tool result</summary>
              <pre>{JSON.stringify(result, null, 2)}</pre>
            </details>
          )}
        </section>
        <section className="card panel">
          <h2>Connect an MCP client</h2>
          <p>
            Use a personal Bearer token with this stateless Streamable HTTP
            endpoint:
          </p>
          <code className="platformCode">
            {location.origin}/api/v1/market/mcp
          </code>
          <p>
            Tokens are scoped to your account. Proposed writes still require
            approval here.
          </p>
          <form
            className="platformForm"
            onSubmit={(e) => {
              e.preventDefault();
              void perform(async () => {
                const r = await sendMarket<{ token: string }>(
                  "/access-tokens",
                  {
                    name: tokenName,
                    days: 30,
                    scopes: allowPropose
                      ? ["read", "propose", "schedule"]
                      : ["read"],
                  },
                );
                setToken(r.token);
              });
            }}
          >
            <label>
              Token label
              <input
                required
                value={tokenName}
                maxLength={80}
                onChange={(e) => setTokenName(e.target.value)}
              />
            </label>
            <label className="documentSelect">
              <input
                type="checkbox"
                checked={allowPropose}
                onChange={(e) => setAllowPropose(e.target.checked)}
              />{" "}
              Allow change and schedule proposals
            </label>
            <button className="secondary" disabled={busy}>
              Create MCP token
            </button>
          </form>
          {token && (
            <div className="platformSuccess">
              <p>Copy now. The token is shown once and expires in 30 days.</p>
              <input
                aria-label="New MCP token"
                type="password"
                readOnly
                value={token}
              />
              <button onClick={() => void navigator.clipboard.writeText(token)}>
                Copy token
              </button>
            </div>
          )}
          {tokens.data?.items.map((t) => (
            <div className="tokenRow" key={t.id}>
              <span>
                <b>{t.name}</b>
                <small>
                  {t.scopes.join(", ")} · expires {date(t.expires_at)}
                </small>
              </span>
              <button
                disabled={busy}
                onClick={() =>
                  void perform(async () => {
                    await sendMarket("/access-tokens/" + t.id, {}, "DELETE");
                    setToken("");
                  })
                }
              >
                Revoke
              </button>
            </div>
          ))}
        </section>
      </div>
    </>
  );
}
