import { useEffect, useState } from "react";
import { Play, Plus, Settings2, Trash2 } from "lucide-react";
import { Empty, Notice } from "../ui";
import { api } from "../http";
import { BalanceConnection } from "./BalanceConnection";
import { useBrokers } from "./accounts";
import {
  readMarket,
  sendMarket,
  sessionDate,
  sharePrice,
  useMarket,
  type Catalog,
  type Detail,
  type StockList,
} from "../market/api";

type Broker = "groww" | "upstox";
type Funds = "paper" | Broker;
type Amount = number | null;
type Level = { drop_bps: Amount; quantity: Amount };
type Slot = {
  isin: string | null;
  base: Amount;
  levels: Level[];
  stop_bps: Amount;
  target_bps: Amount;
};
type Plan = {
  funds: Funds;
  funds_account_id?: number | null;
  paper_cash: Amount;
  daily_limit: Amount;
  reserve: Amount;
  algorithm: string;
  minimum: Amount;
  maximum: Amount;
  slots: Slot[];
};
type Projection = {
  slot: number;
  symbol: string | null;
  isin: string | null;
  base: Amount;
  issue: string | null;
  levels: {
    price: number;
    quantity: number;
    cost: number;
    stop: number;
    target: number;
    status: string;
  }[];
};
type Report = {
  session: string | null;
  cash: number;
  budget: number;
  allocated: number;
  remaining: number;
  slots: Projection[];
};
type Setup = {
  plan: Plan | null;
  revision: number;
  monitoring: boolean;
  sessions: Record<Broker, boolean>;
  checked: string | null;
  report: Report | null;
  issue: string | null;
};
const newSlot = (): Slot => ({
  isin: null,
  base: null,
  levels: [{ drop_bps: 0, quantity: null }],
  stop_bps: null,
  target_bps: null,
});
const newPlan = (): Plan => ({
  funds: "paper",
  paper_cash: null,
  daily_limit: null,
  reserve: 0,
  algorithm: "best",
  minimum: null,
  maximum: null,
  slots: [newSlot()],
});
const path = "/automation";
const checkedAt = (date: string) =>
  new Date(date).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " IST";

function NumberField({
  label,
  value,
  change,
  scale = 100,
  optional = false,
  min = 0.01,
  max,
}: {
  label: string;
  value: Amount;
  change: (v: Amount) => void;
  scale?: number;
  optional?: boolean;
  min?: number;
  max?: number;
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        min={min}
        max={max}
        step={1 / scale}
        required={!optional}
        value={value === null ? "" : value / scale}
        onChange={(e) => {
          const n = e.target.valueAsNumber;
          change(Number.isFinite(n) ? Math.round(n * scale) : null);
        }}
      />
    </label>
  );
}

function SelectedStock({ isin }: { isin: string }) {
  const { data, error } = useMarket<Detail>(
    "/stocks/" + encodeURIComponent(isin),
  );
  return (
    <span>
      {data ? data.stock.symbol + " · " + data.stock.name : error || isin}
    </span>
  );
}

function StockPicker({
  isin,
  change,
}: {
  isin: string;
  change: (s: string) => void;
}) {
  const [term, setTerm] = useState(""),
    [query, setQuery] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setQuery(term.trim()), 180);
    return () => clearTimeout(timer);
  }, [term]);
  return isin ? (
    <div className="setupStockPick">
      <SelectedStock isin={isin} />
      <button type="button" className="linkBtn" onClick={() => change("")}>
        Change stock
      </button>
    </div>
  ) : (
    <div>
      <label>
        Find NSE stock
        <input
          type="search"
          value={term}
          placeholder="Company, symbol or ISIN"
          onChange={(e) => setTerm(e.target.value)}
        />
      </label>
      {query && query === term.trim() && (
        <StockMatches query={query} select={change} />
      )}
    </div>
  );
}

function StockMatches({
  query,
  select,
}: {
  query: string;
  select: (s: string) => void;
}) {
  const { data, error } = useMarket<StockList>(
    "/stocks?size=6&q=" + encodeURIComponent(query),
  );
  if (error) return <Notice>{error}</Notice>;
  return (
    <div className="setupMatches">
      {!data
        ? "Searching…"
        : data.items.length === 0
          ? "No matching stock."
          : data.items.map((s) => (
              <button type="button" key={s.isin} onClick={() => select(s.isin)}>
                {s.symbol} · {s.name}
              </button>
            ))}
    </div>
  );
}

function SlotEditor({
  slot,
  index,
  update,
  remove,
}: {
  slot: Slot;
  index: number;
  update: (s: Slot) => void;
  remove?: () => void;
}) {
  const editLevel = (i: number, patch: Partial<Level>) =>
    update({
      ...slot,
      levels: slot.levels.map((l, n) => (n === i ? { ...l, ...patch } : l)),
    });
  return (
    <section className="setupSlot" aria-label={"Stock slot " + index}>
      <div className="setupTitle">
        <h3>Stock {index}</h3>
        {remove && (
          <button
            type="button"
            className="iconBtn"
            aria-label={"Remove stock " + index}
            onClick={remove}
          >
            <Trash2 size={16} />
          </button>
        )}
      </div>
      <div className="setupGrid">
        <label>
          Stock selection
          <select
            aria-label="Stock selection"
            value={slot.isin === null ? "auto" : "manual"}
            onChange={(e) =>
              update({ ...slot, isin: e.target.value === "auto" ? null : "" })
            }
          >
            <option value="auto">Next ranked stock</option>
            <option value="manual">Choose a stock</option>
          </select>
        </label>
        <NumberField
          label="Fixed base price ₹ (optional)"
          value={slot.base}
          optional
          change={(base) => update({ ...slot, base })}
        />
      </div>
      {slot.isin !== null && (
        <StockPicker
          isin={slot.isin}
          change={(isin) => update({ ...slot, isin })}
        />
      )}
      <small>Leave the base empty to use the latest session close.</small>
      {slot.levels.map((level, i) => (
        <div className="setupLevel" key={i}>
          <b>Level {i + 1}</b>
          <NumberField
            label="Drop from base %"
            value={level.drop_bps}
            min={0}
            max={99.99}
            change={(drop_bps) => editLevel(i, { drop_bps })}
          />
          <NumberField
            label="Quantity"
            value={level.quantity}
            min={1}
            max={1000000}
            scale={1}
            change={(quantity) => editLevel(i, { quantity })}
          />
          {i > 0 && (
            <button
              type="button"
              className="iconBtn"
              aria-label={"Remove level " + (i + 1)}
              onClick={() =>
                update({
                  ...slot,
                  levels: slot.levels.filter((_, j) => i !== j),
                })
              }
            >
              <Trash2 size={15} />
            </button>
          )}
        </div>
      ))}
      {slot.levels.length < 10 && (
        <button
          type="button"
          className="linkBtn"
          onClick={() =>
            update({
              ...slot,
              levels: [...slot.levels, { drop_bps: null, quantity: null }],
            })
          }
        >
          <Plus size={14} /> Add lower level
        </button>
      )}
      <div className="setupGrid">
        <NumberField
          label="Stop-loss %"
          value={slot.stop_bps}
          max={99.99}
          change={(stop_bps) => update({ ...slot, stop_bps })}
        />
        <NumberField
          label="Profit target %"
          value={slot.target_bps}
          max={1000}
          change={(target_bps) => update({ ...slot, target_bps })}
        />
      </div>
    </section>
  );
}

function BrokerSession({
  broker,
  supplied,
}: {
  broker: Broker;
  supplied: boolean;
}) {
  const [token, setToken] = useState(""),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const check = async () => {
    setBusy(true);
    setMessage("");
    try {
      const result = await readBalance(broker, token.trim());
      setMessage(
        "Available cash " +
          sharePrice(result.cash) +
          " · " +
          checkedAt(result.checked),
      );
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setToken("");
      setBusy(false);
    }
  };
  return (
    <div className="brokerSession">
      <label>
        {broker === "groww" ? "Groww" : "Upstox"} access token
        <input
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder={
            supplied
              ? "Use current session or enter a fresh token"
              : "Paste your broker-issued token"
          }
        />
      </label>
      <div className="setupActions">
        <button
          type="button"
          className="secondary"
          onClick={check}
          disabled={busy}
        >
          {busy ? "Checking…" : "Check broker balance"}
        </button>
        <a
          href={
            broker === "groww"
              ? "https://groww.in/trade-api/api-keys"
              : "https://account.upstox.com/developer/apps"
          }
          target="_blank"
          rel="noreferrer"
        >
          Open broker console ↗
        </a>
      </div>
      <small>
        Verified tokens stay in server memory for this session. Daily checks
        fetch available cash again.
      </small>
      {message && <p role="status">{message}</p>}
    </div>
  );
}

async function readBalance(broker: Broker, token: string) {
  return api<{ cash: number; checked: string }>(
    "/market/automation/balance/" + broker,
    {
      method: "POST",
      headers: {
        "X-Desk-Request": "market",
        ...(token ? { "X-Broker-Token": token } : {}),
      },
    },
  );
}

function PlanReport({ state }: { state: Setup }) {
  const r = state.report;
  return (
    <section className="card panel setupReport">
      <h2>Latest plan check</h2>
      {state.checked && <small>{checkedAt(state.checked)}</small>}
      {state.issue ? (
        <Notice>{state.issue}</Notice>
      ) : !r ? (
        <p>
          Save and check your setup to see the stock picks, required cash and
          exit prices.
        </p>
      ) : (
        <>
          <p>Market session · {sessionDate(r.session)}</p>
          <div className="setupTotals">
            {[
              ["Available cash", r.cash],
              ["Usable budget", r.budget],
              ["Planned buys", r.allocated],
              ["Unallocated", r.remaining],
            ].map(([label, n]) => (
              <div key={label}>
                <small>{label}</small>
                <strong>{sharePrice(Number(n))}</strong>
              </div>
            ))}
          </div>
          {r.slots.map((slot) => (
            <div key={slot.slot} className="setupProjection">
              <h3>
                {slot.symbol ? (
                  <a href={"#stock/" + slot.isin}>{slot.symbol}</a>
                ) : (
                  "Stock " + slot.slot
                )}
              </h3>
              {slot.issue ? (
                <p>{slot.issue}</p>
              ) : (
                <>
                  <small>Base {sharePrice(slot.base)}</small>
                  <div className="tableWrap">
                    <table>
                      <thead>
                        <tr>
                          {[
                            "Level",
                            "Buy price",
                            "Qty",
                            "Cost",
                            "Stop",
                            "Target",
                            "Condition",
                          ].map((h) => (
                            <th key={h}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {slot.levels.map((l, i) => (
                          <tr key={i}>
                            <td>{i + 1}</td>
                            <td>{sharePrice(l.price)}</td>
                            <td>{l.quantity}</td>
                            <td>{sharePrice(l.cost)}</td>
                            <td>{sharePrice(l.stop)}</td>
                            <td>{sharePrice(l.target)}</td>
                            <td>{l.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          ))}
          <small>
            Costs use configured buy prices before fees. Exit levels use the
            projected average cost after each full fill.
          </small>
        </>
      )}
    </section>
  );
}

function Editor({ initial, catalog }: { initial: Setup; catalog: Catalog }) {
  const brokers = useBrokers();
  const [state, setState] = useState(initial),
    [plan, setPlan] = useState<Plan>(() => initial.plan ?? newPlan());
  const [revision, setRevision] = useState(initial.revision),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const dirty = JSON.stringify(plan) !== JSON.stringify(state.plan);
  const conflict = revision !== state.revision;
  const patch = (p: Partial<Plan>) => setPlan((v) => ({ ...v, ...p }));
  const available =
    brokers.data?.profiles.filter((p) => p.balance_supported) ?? [];
  const selected = available.find((p) => p.id === plan.funds_account_id);
  const missing = !!(brokers.data && plan.funds_account_id && !selected);
  const legacy =
    initial.plan &&
    initial.plan.funds !== "paper" &&
    !initial.plan.funds_account_id
      ? initial.plan.funds
      : null;
  useEffect(() => {
    if (!state.monitoring || busy) return;
    const abort = new AbortController();
    const timer = setInterval(() => {
      readMarket<Setup>(path, abort.signal)
        .then((s) => {
          if (!abort.signal.aborted) setState(s);
        })
        .catch((e) => {
          if (!abort.signal.aborted) setError(e.message);
        });
    }, 15000);
    return () => {
      abort.abort();
      clearInterval(timer);
    };
  }, [state.monitoring, busy]);
  async function action(kind: "save" | "check" | "start" | "pause") {
    setError("");
    setBusy(true);
    try {
      let rev = revision;
      if (kind === "save") {
        if (plan.slots.some((s) => s.isin === ""))
          throw Error("Select a stock in each manual slot.");
        const saved = await sendMarket<Setup>(path, { revision, plan }, "PUT");
        setState(saved);
        setRevision(saved.revision);
        setPlan(saved.plan!);
        rev = saved.revision;
      }
      setState(
        await sendMarket<Setup>(
          path + "/" + (kind === "save" ? "check" : kind),
          { revision: rev },
        ),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <header className="marketHeading">
        <div>
          <h1>Automation setup</h1>
          <p>
            Choose your funds, stock picks and buy levels. Daily checks
            calculate a plan while the server is running.
          </p>
        </div>
      </header>
      <div className="setupStatus">
        <Settings2 size={17} />
        <b>Plan checks {state.monitoring ? "running" : "paused"}</b>
        <span>Paper planning · Live orders off</span>
      </div>
      {error && <Notice>{error}</Notice>}
      {conflict && (
        <Notice>
          Your saved setup changed in another tab. Reload to edit the latest
          version.
        </Notice>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void action("save");
        }}
      >
        <fieldset className="setupFields" disabled={busy || conflict}>
          <section className="card panel">
            <h2>Funds and daily budget</h2>
            <div className="setupGrid">
              <label>
                Balance source
                <select
                  aria-label="Balance source"
                  value={plan.funds_account_id ?? plan.funds}
                  onChange={(e) => {
                    const account = available.find(
                      (p) => p.id === Number(e.target.value),
                    );
                    patch({
                      funds: (account?.provider ?? e.target.value) as Funds,
                      funds_account_id: account?.id ?? null,
                    });
                  }}
                >
                  <option value="paper">Paper balance</option>
                  {available.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                  {plan.funds_account_id && !selected && (
                    <option disabled value={plan.funds_account_id}>
                      {missing
                        ? "Removed account · choose another"
                        : "Loading saved account…"}
                    </option>
                  )}
                  {(["groww", "upstox"] as const).map(
                    (broker) =>
                      (state.sessions[broker] || broker === legacy) && (
                        <option key={broker} value={broker}>
                          {broker === "groww" ? "Groww" : "Upstox"} · server
                          session
                        </option>
                      ),
                  )}
                </select>
              </label>
              {plan.funds === "paper" && (
                <NumberField
                  label="Paper balance ₹"
                  value={plan.paper_cash}
                  change={(paper_cash) => patch({ paper_cash })}
                />
              )}
            </div>
            {brokers.error && <Notice>{brokers.error}</Notice>}
            <small>
              Read-only balances are available for saved Groww and Upstox
              accounts.{" "}
              <a href="#setup" target="_blank" rel="noopener">
                Manage brokers ↗
              </a>
            </small>
            {selected && (
              <BalanceConnection key={selected.id} profile={selected} />
            )}
            {!plan.funds_account_id && plan.funds !== "paper" && (
              <BrokerSession
                key={plan.funds}
                broker={plan.funds}
                supplied={state.sessions[plan.funds]}
              />
            )}
            <div className="setupGrid">
              <NumberField
                label="Daily buy limit ₹"
                value={plan.daily_limit}
                change={(daily_limit) => patch({ daily_limit })}
              />
              <NumberField
                label="Cash to reserve ₹"
                value={plan.reserve}
                min={0}
                change={(reserve) => patch({ reserve })}
              />
            </div>
          </section>
          <section className="card panel">
            <h2>Stock selection and buy levels</h2>
            {plan.slots.some((s) => s.isin === null) && (
              <div className="setupGrid setupScan">
                <label>
                  Ranking algorithm
                  <select
                    value={plan.algorithm}
                    onChange={(e) => patch({ algorithm: e.target.value })}
                  >
                    <option value="best">Best Search</option>
                    {catalog.items.map((a) => (
                      <option key={a.key} value={a.key}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </label>
                <NumberField
                  label="Min scan price ₹ (optional)"
                  value={plan.minimum}
                  optional
                  change={(minimum) => patch({ minimum })}
                />
                <NumberField
                  label="Max scan price ₹ (optional)"
                  value={plan.maximum}
                  optional
                  change={(maximum) => patch({ maximum })}
                />
              </div>
            )}
            <p>
              Slots use the budget in order. Within each stock, a lower buy
              level waits for the previous quantity to fill.
            </p>
            {plan.slots.map((slot, i) => (
              <SlotEditor
                key={i}
                slot={slot}
                index={i + 1}
                update={(s) =>
                  patch({
                    slots: plan.slots.map((old, j) => (j === i ? s : old)),
                  })
                }
                remove={
                  plan.slots.length > 1
                    ? () =>
                        patch({ slots: plan.slots.filter((_, j) => j !== i) })
                    : undefined
                }
              />
            ))}
            {plan.slots.length < 5 && (
              <button
                className="secondary"
                type="button"
                onClick={() => patch({ slots: [...plan.slots, newSlot()] })}
              >
                <Plus size={15} /> Add stock slot
              </button>
            )}
          </section>
          <div className="setupActions">
            <button className="primary" disabled={missing} type="submit">
              {busy ? "Working…" : "Save and check setup"}
            </button>
            {state.plan && !dirty && !missing && (
              <button
                type="button"
                className="secondary"
                onClick={() => void action("check")}
              >
                Check now
              </button>
            )}
            {state.plan && (
              <button
                type="button"
                className="secondary"
                disabled={missing || (dirty && !state.monitoring)}
                onClick={() =>
                  void action(state.monitoring ? "pause" : "start")
                }
              >
                <Play size={15} />
                {state.monitoring ? "Pause daily checks" : "Start daily checks"}
              </button>
            )}
            {dirty && state.plan && (
              <small>Unsaved changes. Saving pauses daily checks.</small>
            )}
          </div>
        </fieldset>
      </form>
      <PlanReport state={state} />
    </>
  );
}

export function AutomationSetup({ catalog }: { catalog: Catalog }) {
  const [attempt, retry] = useState(0);
  const { data, error } = useMarket<Setup>(path, attempt);
  if (error)
    return (
      <Notice>
        {error}{" "}
        <button className="linkBtn" onClick={() => retry(attempt + 1)}>
          Retry setup
        </button>
      </Notice>
    );
  return data ? (
    <Editor initial={data} catalog={catalog} />
  ) : (
    <Empty>Loading automation setup…</Empty>
  );
}
