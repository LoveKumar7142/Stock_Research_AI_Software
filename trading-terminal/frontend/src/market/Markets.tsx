import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { useData, qc, request } from "../desk/api";
import { useDesk } from "../desk/context";
import { Load, Modal } from "../desk/ui";
import { format, pct, sign, when } from "../desk/format";
import { type Row, type Instrument } from "../desk/models";
import { Chart } from "./Chart";
export function Ticker({ i }: { i: Instrument }) {
  return <span className={pct(i) >= 0 ? "up" : "down"}>{sign(pct(i))}%</span>;
}
export function Home() {
  const { data: d, error } = useData("dashboard"),
    { instruments, details } = useDesk();
  const [days, period] = useState(7);
  if (!d) return <Load error={error} />;
  const firstDay = new Date(Date.now() + 19800000 - (days - 1) * 86400000).toISOString().slice(0, 10);
  const entries = (Object.entries(d.daily) as [string, Row][]).filter(([k]) => k >= firstDay);
  return (
    <>
      <div className="pageHead">
        <div>
          <small>ACCOUNT OVERVIEW</small>
          <h1>Trading desk</h1>
        </div>
        <Link className="primary" to="/chain">
          Option chain <ArrowUpRight size={16} />
        </Link>
      </div>
      <section className="accountBand">
        <div>
          <small>Available paper funds</small>
          <strong>{format(d.account.available)}</strong>
          <span>Opening balance {format(d.account.opening)}</span>
        </div>
        <div>
          <small>Used margin</small>
          <b>{format(d.account.reserved)}</b>
          <small>Available margin</small>
          <b>{format(d.account.available)}</b>
        </div>
        <div>
          <small>Net P&L</small>
          <b className={Number(d.net) >= 0 ? "up" : "down"}>{format(d.net)}</b>
          <small>Open positions</small>
          <b>{d.open}</b>
        </div>
      </section>
      <div className="deskGrid">
        <section className="panel">
          <header>
            <h2>Market overview</h2>
            <span className="tag">Simulated</span>
          </header>
          {instruments
            .filter((i) => i.kind === "INDEX")
            .map((i) => (
              <button key={i.id} className="marketRow" onClick={() => details(i)}>
                <strong>{i.symbol}</strong>
                <span>{format(i.price)}</span>
                <Ticker i={i} />
              </button>
            ))}
        </section>
        <section className="panel">
          <header>
            <h2>Profit and loss</h2>
            <Link to="/portfolio">Portfolio ↗</Link>
          </header>
          <dl>
            {[
              ["Today's realized", format(d.today)],
              ["Unrealized", format(d.unrealized)],
              ["Gross P&L", format(d.gross)],
              ["Estimated charges", format(d.fees)],
              ["Total orders", d.orders],
            ].map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
      <section className="panel">
        <header>
          <h2>Trading activity</h2>
          <select aria-label="Analytics period" value={days} onChange={(e) => period(+e.target.value)}>
            {[
              [1, "Daily"],
              [7, "Weekly"],
              [30, "Monthly"],
            ].map(([n, t]) => (
              <option key={n} value={n}>
                {t}
              </option>
            ))}
          </select>
        </header>
        {entries.length ? (
          <div className="activityList">
            {entries.map(([day, b]) => (
              <div key={day}>
                <b>{day}</b>
                <meter min={0} max={Math.max(...entries.map((e) => e[1].activity))} value={b.activity} />
                <span>
                  {b.activity} fills · {format(b.pnl)} net · {format(b.fees)} fees
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="empty">Your first paper fill will appear here.</p>
        )}
        <div className="pills">
          <span>{d.winners} profitable closes</span>
          <span>{d.losers} losing closes</span>
          <span>{format(d.savings[days])} brokerage savings vs ₹20</span>
        </div>
      </section>
      <section className="panel">
        <header>
          <h2>Recent trades</h2>
          <Link to="/orders">Orders ↗</Link>
        </header>
        {d.recent.length ? (
          d.recent.map((r: Row) => (
            <div className="marketRow" key={r.id}>
              <b>{r.symbol}</b>
              <span>
                {r.side} {r.qty} @ {format(r.price)}
              </span>
              <small>{when(r.ts)}</small>
            </div>
          ))
        ) : (
          <p className="empty">No simulated executions yet.</p>
        )}
      </section>
    </>
  );
}
export function Chain() {
  const { instruments, details, ticket } = useDesk();
  const [under, U] = useState("NIFTY"),
    [exp, E] = useState("");
  const { data, error } = useData<Instrument[]>("chain?underlying=" + under);
  const byId = new Map(instruments.map((i) => [i.id, i]));
  const rows = (data || []).map((i) => byId.get(i.id) || i),
    expiries = [...new Set(rows.map((x) => x.expiry!))].sort(),
    expiry = expiries.includes(exp) ? exp : expiries[0];
  const options = rows.filter((i) => i.expiry === expiry),
    spot = Number(byId.get(under)?.price || 0),
    strikes = [...new Set(options.map((i) => Number(i.strike)))].sort((a, b) => a - b),
    atm = strikes.reduce(
      (prev, x) => (Math.abs(x - spot) < Math.abs(prev - spot) ? x : prev),
      strikes[0],
    );
  function cell(i?: Instrument) {
    return i ? (
      <div className="chainQuote">
        <button className="priceLink" onClick={() => details(i)}>
          {format(i.price)}
        </button>
        <small>
          OI {i.oi.toLocaleString("en-IN")} · Vol {Number(i.volume).toLocaleString("en-IN")}
        </small>
        <small>
          Bid {format(i.bid)} / Ask {format(i.ask)}
        </small>
        <div>
          <button onClick={() => ticket({ i, side: "BUY" })} aria-label={"Buy " + i.symbol}>
            Buy
          </button>
          <button onClick={() => ticket({ i, side: "SELL" })} aria-label={"Sell " + i.symbol}>
            Sell
          </button>
        </div>
      </div>
    ) : (
      <span>—</span>
    );
  }
  return (
    <>
      <div className="pageHead">
        <div>
          <small>DERIVATIVES</small>
          <h1>Option chain</h1>
        </div>
      </div>
      <section className="panel">
        <div className="filters">
          <label>
            Underlying
            <select value={under} onChange={(e) => U(e.target.value)}>
              {instruments
                .filter((i) => i.kind === "INDEX")
                .map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.symbol}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Expiry
            <select value={expiry || ""} onChange={(e) => E(e.target.value)}>
              {expiries.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <b>Spot {format(spot)}</b>
        </div>
        {!data ? (
          <Load error={error} />
        ) : (
          <table className="chain">
            <thead>
              <tr>
                <th>Calls · CE</th>
                <th>Strike</th>
                <th>Puts · PE</th>
              </tr>
            </thead>
            <tbody>
              {strikes.map((k) => (
                <tr key={k} className={k === atm ? "atm" : ""}>
                  <td>{cell(options.find((i) => Number(i.strike) === k && i.opt === "CE"))}</td>
                  <th>
                    {k.toLocaleString("en-IN")}
                    {k === atm && <small>ATM</small>}
                  </th>
                  <td>{cell(options.find((i) => Number(i.strike) === k && i.opt === "PE"))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
export function Watchlist() {
  const { instruments, details, ticket, toast } = useDesk();
  const { data: lists, error } = useData<Row[]>("watchlists");
  const [sel, S] = useState(""),
    [term, Q] = useState(""),
    [name, N] = useState(""),
    [manage, M] = useState(false);
  const drag = useRef("");
  const list = lists?.find((l) => l.id === sel) || lists?.[0];
  async function act(fn: () => Promise<unknown>) {
    try {
      await fn();
      await qc.invalidateQueries({ queryKey: ["watchlists"] });
    } catch (e) {
      toast((e as Error).message);
    }
  }
  const items: string[] = list?.items || [];
  const setItems = (a: string[]) => act(() => request("watchlists/" + list!.id, "PUT", { items: a }));
  const move = (id: string, idx: number) => {
    const arr = items.filter((x) => x !== id);
    arr.splice(idx, 0, id);
    void setItems(arr);
  };
  if (!lists) return <Load error={error} />;
  return (
    <>
      <div className="pageHead">
        <div>
          <small>MARKET MONITOR</small>
          <h1>Watchlist</h1>
        </div>
        <button
          onClick={() => {
            N("");
            M(true);
          }}
        >
          Manage lists
        </button>
      </div>
      <section className="panel">
        <div className="filters">
          <label>
            Watchlist
            <select value={list?.id || ""} onChange={(e) => S(e.target.value)}>
              {lists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Find instrument
            <input
              type="search"
              value={term}
              onChange={(e) => Q(e.target.value)}
              placeholder="Symbol, expiry or venue"
            />
          </label>
        </div>
        {term && (
          <div className="searchResults">
            {instruments
              .filter((i) =>
                (i.id + " " + i.symbol + " " + i.venue).toLowerCase().includes(term.toLowerCase()),
              )
              .slice(0, 30)
              .map((i) => (
                <div key={i.id}>
                  <button onClick={() => details(i)}>
                    {i.symbol} <small>{i.expiry || i.venue}</small>
                  </button>
                  {list && (
                    <button
                      disabled={items.includes(i.id)}
                      onClick={() => void setItems([...items, i.id])}
                    >
                      {items.includes(i.id) ? "Added" : "Add"}
                    </button>
                  )}
                </div>
              ))}
          </div>
        )}
        {!items.length && <p className="empty">Create a list and add instruments using search.</p>}
        {items.map((id, n) => {
          const i = instruments.find((i) => i.id === id);
          return (
            i && (
              <div
                key={id}
                className="watchRow"
                draggable
                onDragStart={() => (drag.current = id)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (items.includes(drag.current)) move(drag.current, n);
                }}
              >
                <button className="identity" onClick={() => details(i)}>
                  <b>{i.symbol}</b>
                  <small>
                    {i.venue} · {i.expiry || i.kind}
                  </small>
                </button>
                <div>
                  <b>{format(i.price)}</b>
                  <Ticker i={i} />
                </div>
                <div className="actions">
                  {i.kind !== "INDEX" && (
                    <>
                      <button onClick={() => ticket({ i, side: "BUY" })}>Buy</button>
                      <button onClick={() => ticket({ i, side: "SELL" })}>Sell</button>
                    </>
                  )}
                  <button onClick={() => details(i)}>Chart</button>
                  <button
                    aria-label={"Move up " + i.symbol}
                    disabled={!n}
                    onClick={() => move(id, n - 1)}
                  >
                    ↑
                  </button>
                  <button
                    aria-label={"Remove " + i.symbol}
                    onClick={() => void setItems(items.filter((x) => x !== id))}
                  >
                    ×
                  </button>
                </div>
              </div>
            )
          );
        })}
      </section>
      {manage && (
        <Modal title="Manage watchlists" onClose={() => M(false)}>
          <label>
            List name
            <input value={name} maxLength={64} onChange={(e) => N(e.target.value)} />
          </label>
          <div className="actions">
            <button
              disabled={!name.trim()}
              onClick={() =>
                void act(async () => {
                  const r = await request("watchlists", "POST", { name });
                  qc.setQueryData<Row[]>(["watchlists"], (previous) => [
                    ...(previous || []).filter((l) => l.id !== r.id),
                    { id: r.id, name, items: [] },
                  ]);
                  S(r.id);
                  M(false);
                })
              }
            >
              Create list
            </button>
            <button
              disabled={!list || !name.trim()}
              onClick={() => {
                if (list)
                  void act(async () => {
                    await request("watchlists/" + list.id, "PUT", { name });
                    M(false);
                  });
              }}
            >
              Rename selected
            </button>
            <button
              disabled={!list}
              onClick={() => {
                if (list && confirm("Delete " + list.name + "?"))
                  void act(async () => {
                    await request("watchlists/" + list.id, "DELETE");
                    M(false);
                  });
              }}
            >
              Delete selected
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
export function Details({ instrument, close }: { instrument: Instrument; close: () => void }) {
  const { instruments, ticket } = useDesk(),
    i = instruments.find((x) => x.id === instrument.id) || instrument;
  const depth = useData<Row>("depth/" + encodeURIComponent(i.id));
  return (
    <Modal title={i.symbol} onClose={close}>
      <div className="contract">
        <small>
          {i.venue} · {i.kind} {i.expiry && "· " + i.expiry}
        </small>
        <strong>
          {format(i.price)} <Ticker i={i} />
        </strong>
      </div>
      <Chart i={i} />
      <h3>Simulated market depth</h3>
      <div className="depth">
        {depth.data?.levels.map((r: Row, n: number) => (
          <div key={n}>
            <span className="up">
              {r.bid_qty} @ {format(r.bid)}
            </span>
            <span className="down">
              {format(r.ask)} × {r.ask_qty}
            </span>
          </div>
        ))}
      </div>
      {i.kind !== "INDEX" && (
        <div className="actions">
          <button
            className="primary"
            onClick={() => {
              close();
              ticket({ i, side: "BUY" });
            }}
          >
            Buy
          </button>
          <button
            onClick={() => {
              close();
              ticket({ i, side: "SELL" });
            }}
          >
            Sell
          </button>
        </div>
      )}
    </Modal>
  );
}
