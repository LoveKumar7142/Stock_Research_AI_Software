import { useState } from "react";
import {
  ArrowUpRight,
  Database,
  FastForward,
  Pause,
  Play,
  Radio,
  Shield,
  StopCircle,
} from "lucide-react";
import { at, day, money } from "../format";
import { type Action, type Desk, type Risk } from "./contracts";
import { Empty, Notice } from "../ui";
import { Badge, Heading, tone } from "./ResearchWidgets";

export function Portfolio({
  s,
  action,
  busy,
}: {
  s: Desk;
  action: Action;
  busy: boolean;
}) {
  const p = s.portfolio;
  return (
    <>
      <Heading
        title="Paper portfolio"
        detail="Positions, protection and simulated fills in your local account."
      >
        <button
          className="secondary"
          disabled={busy || s.cursor === s.last_cursor}
          onClick={() =>
            action("/replay/advance", {}, "POST", "Replay advanced one bar.")
          }
        >
          <FastForward size={15} /> Next bar
        </button>
      </Heading>
      <div className="card keyValues">
        <div>
          <small>Account equity</small>
          <b>{money(p.equity)}</b>
        </div>
        <div>
          <small>Available cash</small>
          <b>{money(p.cash)}</b>
        </div>
        <div>
          <small>Position value</small>
          <b>{money(p.invested)}</b>
        </div>
        <div>
          <small>Session P&amp;L</small>
          <b>{money(p.day_pnl)}</b>
        </div>
      </div>
      <section className="card panel">
        <h2>Open positions</h2>
        {p.positions.length ? (
          <div className="tableWrap">
            <table>
              <thead>
                <tr>
                  {[
                    "Ticker",
                    "Qty",
                    "Entry",
                    "Mark",
                    "Stop / target",
                    "Open P&L",
                    "",
                  ].map((v) => (
                    <th key={v}>{v}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {p.positions.map((x) => (
                  <tr key={x.symbol}>
                    <td>
                      <b>{x.symbol}</b>
                      <small>{x.book}</small>
                    </td>
                    <td>{x.qty}</td>
                    <td>{money(x.entry)}</td>
                    <td>{money(x.mark)}</td>
                    <td>
                      {money(x.stop)} / {money(x.target)}
                    </td>
                    <td>{money(x.pnl)}</td>
                    <td>
                      <button
                        className="secondary"
                        disabled={busy}
                        onClick={() =>
                          action(
                            "/controls/liquidate",
                            { symbol: x.symbol },
                            "POST",
                            "Paper position closed.",
                          )
                        }
                      >
                        Close paper position
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>
            No open positions. Queue an eligible candidate in Research, then
            advance one bar.
          </Empty>
        )}
      </section>
      <section className="card panel">
        <h2>Paper orders</h2>
        {s.orders.length ? (
          <div className="tableWrap">
            <table>
              <thead>
                <tr>
                  {[
                    "Order",
                    "Symbol",
                    "Side",
                    "Status",
                    "Fill",
                    "Cost",
                    "Reason",
                  ].map((v) => (
                    <th key={v}>{v}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {s.orders.map((o) => (
                  <tr key={o.id}>
                    <td>
                      #{o.id}
                      <small>
                        {at(o.as_of)} IST · scan #{o.run_id}
                      </small>
                    </td>
                    <td>{o.symbol}</td>
                    <td>{o.side}</td>
                    <td>
                      <Badge tone={tone(o.status)}>{o.status}</Badge>
                    </td>
                    <td>{o.qty ? o.qty + " × " + money(o.price) : "—"}</td>
                    <td>{o.qty ? money(o.fee) : "—"}</td>
                    <td>{o.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>Your first simulated order will appear here.</Empty>
        )}
      </section>
    </>
  );
}

export function Automation({
  s,
  action,
  busy,
}: {
  s: Desk;
  action: Action;
  busy: boolean;
}) {
  const [draft, set] = useState<Risk>(s.risk),
    [revision, setRevision] = useState(s.revision);
  const auto = s.automation;
  const fields: [keyof Omit<Risk, "trailing">, string, number, number][] = [
    ["risk_rupees", "Risk per paper trade (₹)", 1, 100000],
    ["daily_loss", "Daily paper loss limit (₹)", 1, 100000],
    ["max_positions", "Maximum positions", 1, 12],
    ["stop_pct", "Stop distance (%)", 0.1, 30],
    ["target_pct", "Target distance (%)", 0.1, 100],
  ];
  return (
    <>
      <Heading
        title="Automation & risk"
        detail="Control the replay clock, entry permission and exit rules."
      />
      <section className="card panel">
        <div className="rowBetween">
          <h2>Paper automation</h2>
          <Badge tone={auto.enabled ? "green" : "amber"}>
            {auto.enabled ? "Running" : "Paused"}
          </Badge>
        </div>
        <p>
          Each {auto.seconds} seconds, advance a five-minute replay bar, process
          exits, run the screen and queue up to one eligible entry.
        </p>
        <div className="actions">
          <button
            className="primary"
            disabled={busy || s.cursor === s.last_cursor}
            onClick={() =>
              action(
                "/automation",
                { enabled: !auto.enabled },
                "POST",
                "Replay setting updated.",
              )
            }
          >
            {auto.enabled ? <Pause size={16} /> : <Play size={16} />}{" "}
            {auto.enabled ? "Pause replay" : "Start automatic replay"}
          </button>
          <button
            className="secondary"
            disabled={busy || s.cursor === s.last_cursor}
            onClick={() =>
              action("/replay/advance", {}, "POST", "Advanced one replay bar.")
            }
          >
            <FastForward size={15} /> Advance one bar
          </button>
          <button
            className={auto.halted ? "secondary" : "danger"}
            disabled={busy}
            onClick={() =>
              action(
                "/controls/halt",
                { enabled: !auto.halted },
                "POST",
                "Paper entry gate updated.",
              )
            }
          >
            <StopCircle size={16} />
            {auto.halted ? "Resume entries" : "Halt new entries"}
          </button>
        </div>
        <small>
          {auto.halted
            ? "New entries are halted."
            : "Paper entries are enabled."}{" "}
          Halting cancels queued entries. Existing exits run on each advancing
          bar.
        </small>
      </section>
      <form
        className="card formCard"
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await action(
              "/risk-config",
              draft,
              "PUT",
              "Risk settings saved.",
              revision,
            )
          )
            setRevision(revision + 1);
        }}
      >
        <div className="kicker">
          <Shield size={14} /> PAPER ACCOUNT
        </div>
        <h2>Risk limits</h2>
        <div className="fieldGrid">
          {fields.map(([key, label, min, max]) => (
            <label key={key}>
              {label}
              <input
                type="number"
                min={min}
                max={max}
                step={min === 0.1 ? 0.1 : 1}
                value={draft[key]}
                required
                onChange={(e) =>
                  set({ ...draft, [key]: e.target.valueAsNumber || 0 })
                }
              />
            </label>
          ))}
          <label className="check">
            <input
              type="checkbox"
              checked={draft.trailing}
              onChange={(e) => set({ ...draft, trailing: e.target.checked })}
            />{" "}
            Trail stop after completed bars
          </label>
        </div>
        <p className="hint">
          Changes cancel queued entries. Open positions keep the stop and target
          agreed at entry.
        </p>
        {s.revision !== revision && (
          <button
            className="secondary"
            type="button"
            onClick={() => {
              set(s.risk);
              setRevision(s.revision);
            }}
          >
            Reload current limits
          </button>
        )}{" "}
        <button className="primary" disabled={busy}>
          Save paper limits
        </button>
      </form>
    </>
  );
}

export function Activity({ s }: { s: Desk }) {
  const [filter, set] = useState("All events");
  const rows = s.activity.filter(
    (a) => filter === "All events" || a.kind === filter,
  );
  return (
    <>
      <Heading
        title="Activity"
        detail="A timestamped trail of scans, settings, orders and fills."
      />
      <section className="card panel">
        <div className="rowBetween">
          <h2>Event log</h2>
          <label className="inline">
            Event type
            <select value={filter} onChange={(e) => set(e.target.value)}>
              {["All events", ...new Set(s.activity.map((a) => a.kind))].map(
                (v) => (
                  <option key={v}>{v}</option>
                ),
              )}
            </select>
          </label>
        </div>
        {rows.map((a) => (
          <div className="event" key={a.id}>
            <div className="eventDot" />
            <div>
              <small>
                {day(a.as_of)} · {at(a.as_of)} IST · {a.kind}
              </small>
              <p>{a.detail}</p>
            </div>
          </div>
        ))}
      </section>
    </>
  );
}

export function Performance({ s }: { s: Desk }) {
  const p = s.performance;
  return (
    <>
      <Heading
        title="Performance"
        detail="Realized paper results include modeled fees and slippage."
      />
      <section className="card panel">
        <h2>Paper ledger</h2>
        <div className="keyValues">
          <div>
            <small>Closed trades</small>
            <b>{p.closed}</b>
          </div>
          <div>
            <small>Net realized P&amp;L</small>
            <b>{money(p.realized)}</b>
          </div>
          <div>
            <small>Profitable trades</small>
            <b>
              {p.wins} / {p.closed}
            </b>
          </div>
          <div>
            <small>Open + realized P&amp;L</small>
            <b>{money(s.portfolio.total_pnl)}</b>
          </div>
        </div>
      </section>
      <section className="card panel">
        <h2>Model evidence</h2>
        <dl>
          <dt>Ranking baseline</dt>
          <dd>{s.report.model}</dd>
          <dt>Data provenance</dt>
          <dd>Seeded fictional replay</dd>
          <dt>Untouched real-market evaluation</dt>
          <dd>Pending</dd>
          <dt>Live qualification</dt>
          <dd>Pending</dd>
        </dl>
        <p>
          Replay results check how the application behaves. Estimating a trading
          edge requires point-in-time market history and an independent,
          after-cost evaluation.
        </p>
      </section>
    </>
  );
}

export function Sources({
  s,
  action,
  busy,
}: {
  s: Desk;
  action: Action;
  busy: boolean;
}) {
  const r = s.provider.report;
  return (
    <>
      <Heading
        title="Data sources"
        detail="Inspect the origin and timestamp of each research dataset."
      />
      <div className="twocol">
        <section className="card panel">
          <div className="kicker">
            <Database size={14} /> LOCAL DATA
          </div>
          <h2>Fictional replay</h2>
          <Badge tone="green">Available</Badge>
          <p>
            Twelve fictional cash equities, five-minute replay bars and dated
            example disclosures. The paper ledger uses this source.
          </p>
          <small>{s.report.dataset}</small>
        </section>
        <section className="card panel">
          <div className="kicker">
            <Radio size={14} /> BROKER RESEARCH
          </div>
          <h2>Upstox snapshot</h2>
          <Badge tone={s.provider.configured ? "blue" : "amber"}>
            {s.provider.configured ? "Token configured" : "Token required"}
          </Badge>
          <p>
            Reads completed five-minute bars for the backend watchlist and
            fetches recent articles for the top five matches.
          </p>
          <button
            className="secondary"
            disabled={
              busy || !s.provider.configured || s.profile.horizon !== "Intraday"
            }
            onClick={() =>
              action(
                "/integrations/upstox/snapshot",
                {},
                "POST",
                "Upstox snapshot saved.",
              )
            }
          >
            Fetch research snapshot <ArrowUpRight size={15} />
          </button>
          <small>
            {!s.provider.configured
              ? "Set UPSTOX_MARKET_TOKEN in the backend environment, then restart the API."
              : s.profile.horizon !== "Intraday"
                ? "Choose Intraday in Stock Finder."
                : "Uses your active price, sector, volume and allocation filters."}
          </small>
        </section>
      </div>
      <section className="card panel">
        <div className="rowBetween">
          <h2>Upstox market feed</h2>
          <Badge
            tone={
              s.provider.stream.status === "Connected" ? "green" : "neutral"
            }
          >
            {s.provider.stream.status}
          </Badge>
        </div>
        {s.provider.stream.quotes.length ? (
          <div className="tableWrap">
            <table>
              <thead>
                <tr>
                  <th>Instrument</th>
                  <th>Last trade</th>
                  <th>Trade time (IST)</th>
                  <th>Age at refresh</th>
                </tr>
              </thead>
              <tbody>
                {s.provider.stream.quotes.map((q) => (
                  <tr key={q.symbol}>
                    <td>{q.symbol}</td>
                    <td>{money(q.price)}</td>
                    <td>{at(new Date(q.event_ms).toISOString())}</td>
                    <td>
                      {q.age}s · {q.fresh ? "Fresh" : "Stale"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>
            Run the backend market-feed process with your Upstox market-data
            token to view streaming last-trade prices here.
          </p>
        )}
      </section>
      <section className="card panel">
        <h2>Latest Upstox research</h2>
        {!r ? (
          <Empty>No broker snapshot captured yet.</Empty>
        ) : (
          <>
            <p>
              Requested {day(r.as_of)} at {at(r.as_of)} IST · {r.matched}{" "}
              matches in {r.universe} watchlist instruments
            </p>
            {r.news_issue && <Notice>{r.news_issue}</Notice>}
            {r.candidates.length === 0 && (
              <Empty>No current bars matched the screen.</Empty>
            )}
            {r.candidates.map((p) => (
              <article className="story" key={p.symbol}>
                <div className="rowBetween">
                  <h3>
                    {p.symbol} · {p.sector}
                  </h3>
                  <b>{money(p.price)}</b>
                </div>
                <small>
                  Bar closed {at(p.bar_end)} IST · score {p.score.toFixed(2)} ·
                  relative volume {p.relative_volume}×
                </small>
                {p.review && (
                  <p>
                    <strong>{p.review.verdict}</strong> · {p.review.publishers}{" "}
                    linked publisher domain(s).
                    {p.review.flags.length > 0 &&
                      " Flagged headlines: " + p.review.flags.join(" · ")}
                  </p>
                )}
                {p.articles.map((n) => (
                  <p key={n.url}>
                    <a href={n.url} target="_blank" rel="noopener noreferrer">
                      {n.title} ↗
                    </a>
                    {n.summary && <small>{n.summary}</small>}
                    <small>
                      {day(n.published)} {at(n.published)} IST
                    </small>
                  </p>
                ))}
                {!p.articles.length && <p>No linked articles returned.</p>}
              </article>
            ))}
            {r.excluded.map((e) => (
              <p className="hint" key={e}>
                {e}
              </p>
            ))}
          </>
        )}
      </section>
    </>
  );
}
