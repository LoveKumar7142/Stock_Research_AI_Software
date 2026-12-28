import { useEffect, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  Check,
  CircleAlert,
  Clock3,
  Filter,
  RotateCw,
} from "lucide-react";
import { api } from "../http";
import { at, day, money, pct } from "../format";
import { type Action, type Desk, type Profile, type Report } from "./contracts";
import { Chart, Empty, Notice } from "../ui";
import { Badge, Heading, tone } from "./ResearchWidgets";

export function Finder({
  s,
  action,
  busy,
  onSaved,
}: {
  s: Desk;
  action: Action;
  busy: boolean;
  onSaved: () => void;
}) {
  const [draft, set] = useState<Profile>(s.profile),
    [revision, setRevision] = useState(s.revision);
  const [warn, setWarn] = useState("");
  const numberField = (
    key: "min_price" | "max_price" | "capital" | "min_volume",
    label: string,
    min: number,
  ) => (
    <label>
      {label}
      <input
        type="number"
        min={min}
        step="1"
        required
        value={draft[key]}
        onChange={(e) => set({ ...draft, [key]: e.target.valueAsNumber || 0 })}
      />
    </label>
  );
  return (
    <>
      <Heading
        title="Stock Finder"
        detail="Define the universe for your next research run."
      />
      <form
        className="card formCard"
        onSubmit={async (e) => {
          e.preventDefault();
          if (draft.min_price > draft.max_price) {
            setWarn("Minimum price exceeds maximum price.");
            return;
          }
          if (
            await action(
              "/profiles/active",
              draft,
              "PUT",
              "Screen saved and research refreshed.",
              revision,
            )
          )
            onSaved();
        }}
      >
        <div className="kicker">
          <Filter size={14} /> SEARCH PROFILE
        </div>
        <h2>Screen settings</h2>
        <div className="fieldGrid">
          {numberField("min_price", "Minimum share price (₹)", 1)}
          {numberField("max_price", "Maximum share price (₹)", 1)}
          {numberField("capital", "Paper allocation (₹)", 1)}
          {numberField("min_volume", "Minimum session volume", 0)}
          <label>
            Sector
            <select
              value={draft.sector}
              onChange={(e) => set({ ...draft, sector: e.target.value })}
            >
              {["All sectors", ...s.sectors].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <label>
            Holding horizon
            <select
              value={draft.horizon}
              onChange={(e) =>
                set({ ...draft, horizon: e.target.value as Profile["horizon"] })
              }
            >
              <option>Intraday</option>
              <option>Long term</option>
            </select>
          </label>
        </div>
        {draft.horizon === "Long term" && (
          <Notice>
            The long-term paper book uses completed daily bars and dated
            fictional financials. It can hold across sessions.
          </Notice>
        )}
        {warn && <p role="alert">{warn}</p>}
        {revision !== s.revision && (
          <button
            type="button"
            className="secondary"
            onClick={() => {
              set(s.profile);
              setRevision(s.revision);
            }}
          >
            Load latest settings
          </button>
        )}
        <button className="primary" disabled={busy}>
          Save and run screen <ArrowRight size={16} />
        </button>
      </form>
    </>
  );
}

type RunItem = { id: number; as_of: string; horizon: string };
export function Research({
  s,
  symbol,
  action,
  busy,
}: {
  s: Desk;
  symbol: string;
  action: Action;
  busy: boolean;
}) {
  const [runs, setRuns] = useState<RunItem[]>([]),
    [archived, setArchived] = useState<Report | null>(null);
  const [selected, setSelected] = useState(symbol),
    [failure, setFailure] = useState(""),
    [runChoice, setRunChoice] = useState("latest");
  useEffect(() => {
    let active = true;
    api<RunItem[]>("/research-runs")
      .then((list) => {
        if (active) setRuns(list);
      })
      .catch((e) => {
        if (active) setFailure(e.message);
      });
    return () => {
      active = false;
    };
  }, [s.report.id]);
  useEffect(() => {
    let active = true;
    setFailure("");
    setArchived(null);
    if (runChoice !== "latest")
      api<Report>("/research-runs/" + runChoice)
        .then((r) => {
          if (active) setArchived(r);
        })
        .catch((e) => {
          if (active) setFailure(e.message);
        });
    return () => {
      active = false;
    };
  }, [runChoice]);
  const report = runChoice === "latest" ? s.report : archived;
  const pick =
    report?.candidates.find((c) => c.symbol === selected) ??
    report?.candidates[0];
  const blocked =
    !report ||
    !pick ||
    report.cursor !== s.cursor ||
    report.id !== s.report.id ||
    pick.status !== "Eligible" ||
    s.automation.halted ||
    pick.quantity < 1 ||
    s.portfolio.positions.some((p) => p.symbol === pick.symbol) ||
    s.orders.some((o) => o.symbol === pick.symbol && o.status === "Queued");
  return (
    <>
      <Heading
        title="Stock research"
        detail="Inspect the signal, source evidence and trade assumptions."
      />
      <div className="card toolbar">
        <label>
          Research run{" "}
          <select
            value={runChoice}
            onChange={(e) => setRunChoice(e.target.value)}
          >
            <option value="latest">Latest scan</option>
            {runs.map((r) => (
              <option key={r.id} value={r.id}>
                #{r.id} · {day(r.as_of)} {at(r.as_of)} · {r.horizon}
              </option>
            ))}
          </select>
        </label>
        {report && (
          <label>
            Candidate{" "}
            <select
              value={pick?.symbol || ""}
              onChange={(e) => setSelected(e.target.value)}
            >
              {report.candidates.map((c) => (
                <option key={c.symbol}>{c.symbol}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      {failure && <Notice>{failure}</Notice>}
      {!report || !pick ? (
        <Empty>
          {!report ? "Loading research…" : "This scan contains no candidates."}
        </Empty>
      ) : (
        <>
          <section className="card panel">
            <div className="rowBetween">
              <div>
                <div className="kicker">
                  <BookOpen size={14} />
                  {pick.symbol} · {pick.sector}
                </div>
                <h2>{pick.name}</h2>
              </div>
              <Badge tone={tone(pick.status)}>{pick.status}</Badge>
            </div>
            <p>{pick.reason}</p>
            <div className="keyValues">
              <div>
                <small>Reference price</small>
                <b>{money(pick.price)}</b>
              </div>
              <div>
                <small>Momentum</small>
                <b>{pct(pick.momentum)}</b>
              </div>
              <div>
                <small>Relative volume</small>
                <b>{pick.relative_volume.toFixed(2)}×</b>
              </div>
              <div>
                <small>Baseline score</small>
                <b>{pick.score.toFixed(2)}</b>
              </div>
            </div>
            <Chart
              values={pick.history}
              area
              label="Observed replay prices at research cutoff"
            />
            <small>
              Observed prices through {day(report.as_of)}, {at(report.as_of)}{" "}
              IST · {report.model}
            </small>
          </section>
          {pick.filing && (
            <section className="card panel">
              <h2>Available quarterly filing</h2>
              <p>
                {pick.filing.source} · Period ended {pick.filing.period_end} ·
                Available from {pick.filing.available}
              </p>
              <div className="twoValues">
                <div>
                  <small>Earnings growth</small>
                  <strong>{pct(pick.filing.earnings_growth)}</strong>
                </div>
                <div>
                  <small>Debt / equity</small>
                  <strong>{pick.filing.debt_equity}×</strong>
                </div>
              </div>
            </section>
          )}
          <div className="twocol">
            <section className="card panel">
              <h2>Evidence review</h2>
              {pick.evidence.length ? (
                pick.evidence.map((e) => (
                  <article className="story" key={e.title}>
                    <div className="kicker">
                      {e.kind === "support" ? (
                        <Check size={14} />
                      ) : (
                        <CircleAlert size={14} />
                      )}{" "}
                      {e.source}
                    </div>
                    <p>{e.title}</p>
                    <small>
                      Published {at(e.published)} · First seen{" "}
                      {at(e.first_seen)} IST
                    </small>
                  </article>
                ))
              ) : (
                <Empty>No evidence available at this cutoff.</Empty>
              )}
            </section>
            <section className="card panel">
              <h2>Exit scenarios</h2>
              <dl>
                <dt>Target / planned stop</dt>
                <dd>
                  {money(pick.target)} / {money(pick.stop)}
                </dd>
                <dt>Indicative quantity</dt>
                <dd>{pick.quantity} shares</dd>
                <dt>Estimated round-trip costs</dt>
                <dd>{money(pick.estimated_cost)}</dd>
                <dt>Net at target</dt>
                <dd className="positive">{money(pick.upside)}</dd>
                <dt>Net at planned stop</dt>
                <dd className="negative">{money(-pick.downside)}</dd>
              </dl>
              <p className="hint">
                A gap can increase the loss. Quantity and levels are
                recalculated at the simulated fill.
              </p>
              <button
                className="primary"
                disabled={busy || blocked}
                onClick={() =>
                  action(
                    "/orders/paper",
                    { run_id: report.id, symbol: pick.symbol },
                    "POST",
                    "Paper entry queued for the next bar.",
                  )
                }
              >
                Queue paper entry <ArrowRight size={15} />
              </button>
            </section>
          </div>
          <section className="card panel">
            <h2>Historical outcomes</h2>
            {pick.scenario ? (
              <>
                <p>
                  {pick.scenario.horizon} · {pick.scenario.observations}{" "}
                  completed fictional observations
                </p>
                <div className="keyValues">
                  <div>
                    <small>10th percentile</small>
                    <b>{pct(pick.scenario.low)}</b>
                  </div>
                  <div>
                    <small>Median return</small>
                    <b>{pct(pick.scenario.median)}</b>
                  </div>
                  <div>
                    <small>90th percentile</small>
                    <b>{pct(pick.scenario.high)}</b>
                  </div>
                  <div>
                    <small>Target before stop</small>
                    <b>
                      {pick.scenario.target_hits} / {pick.scenario.observations}
                    </b>
                  </div>
                </div>
                <small>
                  Gross returns before charges. Target hits use a fixed stop. No
                  calibrated probability is available.
                </small>
              </>
            ) : (
              <p>The session has ended.</p>
            )}
          </section>
        </>
      )}
    </>
  );
}

export function Market({ s }: { s: Desk }) {
  const o = s.outlook;
  return (
    <>
      <Heading
        title="Market outlook"
        detail="Buying and selling pressure across the fictional replay basket."
      />
      <section className="card panel">
        <div className="kicker">
          <Clock3 size={14} /> {at(s.as_of)} IST
        </div>
        <div className="rowBetween">
          <h2>{o.bias}</h2>
          <b className={o.change >= 0 ? "positive" : "negative"}>
            {pct(o.change)}
          </b>
        </div>
        <Chart
          values={o.history}
          area
          label="Equal-weight basket change through the current replay bar"
        />
        <div className="keyValues">
          <div>
            <small>Advancing</small>
            <b>{o.advances}</b>
          </div>
          <div>
            <small>Declining</small>
            <b>{o.declines}</b>
          </div>
          <div>
            <small>Unchanged</small>
            <b>{o.flat}</b>
          </div>
        </div>
      </section>
      <section className="card panel">
        <div className="kicker">
          <RotateCw size={14} /> PRIOR REPLAY SESSIONS
        </div>
        <h2>Direction into the close</h2>
        <p>
          In {o.sessions} prior sessions, these were the equal-weight basket
          outcomes from the next bar's open to the close. The sideways band is
          ±0.20%.
        </p>
        <div className="keyValues">
          {[
            ["Bullish", o.bullish],
            ["Sideways", o.sideways],
            ["Bearish", o.bearish],
          ].map(([label, value]) => (
            <div key={label}>
              <small>{label}</small>
              <b>
                {o.sessions
                  ? Math.round((Number(value) * 100) / o.sessions) + "%"
                  : "—"}
              </b>
              <small>{value} sessions</small>
            </div>
          ))}
        </div>
        <small>
          Historical replay frequencies. Forecast calibration is pending.
        </small>
      </section>
    </>
  );
}
