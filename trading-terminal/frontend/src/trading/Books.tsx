import { useState } from "react";
import { useData, request, qc } from "../desk/api";
import { useDesk } from "../desk/context";
import { format, when } from "../desk/format";
import { Load, Modal } from "../desk/ui";
import { type Row } from "../desk/models";
export function Orders() {
  const { data, error } = useData<Row[]>("orders"),
    { instruments, ticket, toast } = useDesk(),
    [tab, T] = useState("All"),
    [term, Q] = useState(""),
    [date, F] = useState(""),
    [detail, H] = useState("");
  const open = (s: string) => ["Open", "Partial", "Triggered"].includes(s);
  const rows = (data || []).filter(
    (o) =>
      (tab === "All" || (tab === "Open" ? open(o.status) : tab === o.status)) &&
      (!date || new Date(+o.created + 19800000).toISOString().startsWith(date)) &&
      (o.symbol + " " + o.instrument + " " + o.id).toLowerCase().includes(term.toLowerCase()),
  );
  async function cancel(o: Row) {
    try {
      await request("orders/" + o.id, "DELETE", {}, crypto.randomUUID());
      await qc.invalidateQueries();
      toast("Paper order cancelled");
    } catch (e) {
      toast((e as Error).message);
    }
  }
  return (
    <>
      <div className="pageHead">
        <div>
          <small>EXECUTION</small>
          <h1>Orders</h1>
        </div>
      </div>
      <section className="panel">
        <div className="tabs">
          {["Open", "Completed", "Rejected", "Cancelled", "All"].map((t) => (
            <button className={tab === t ? "selected" : ""} key={t} onClick={() => T(t)}>
              {t}
            </button>
          ))}
        </div>
        <div className="filters">
          <label>
            Search orders
            <input
              type="search"
              value={term}
              onChange={(e) => Q(e.target.value)}
              placeholder="Instrument or order ID"
            />
          </label>
          <label>
            Trading date
            <input type="date" value={date} onChange={(e) => F(e.target.value)} />
          </label>
        </div>
        {!data ? (
          <Load error={error} />
        ) : !rows.length ? (
          <p className="empty">No matching paper orders.</p>
        ) : (
          rows.map((o) => (
            <article key={o.id} className="bookRow">
              <div>
                <b>
                  {o.symbol} <small>{o.side}</small>
                </b>
                <small>
                  {o.type_name} · {o.product} · {o.lots} lots · {when(o.created)}
                </small>
              </div>
              <div>
                <b>{o.status}</b>
                <small>
                  {o.filled} / {o.qty} filled · Avg {format(o.avg_price)}
                </small>
              </div>
              <div className="actions">
                <button onClick={() => H(o.id)}>Details</button>
                {open(o.status) && (
                  <>
                    <button
                      disabled={!!o.triggered}
                      onClick={() =>
                        ticket({
                          i: instruments.find((i) => i.id === o.instrument)!,
                          side: o.side,
                          order: o,
                        })
                      }
                    >
                      Modify
                    </button>
                    <button onClick={() => void cancel(o)}>Cancel</button>
                  </>
                )}
              </div>
            </article>
          ))
        )}
      </section>
      {detail && <OrderDetail id={detail} close={() => H("")} />}
    </>
  );
}
function OrderDetail({ id, close }: { id: string; close: () => void }) {
  const { data, error } = useData("orders/" + id);
  return (
    <Modal title="Order details" onClose={close}>
      {data ? (
        <>
          <code>{id}</code>
          <dl>
            {[
              ["Status", data.order.status],
              ["Quantity", data.order.qty],
              ["Executed", data.order.filled],
              ["Remaining", data.order.qty - data.order.filled],
              ["Last event", data.order.reason],
            ].map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          <h3>Order history</h3>
          {data.events.map((e: Row) => (
            <div className="record" key={e.id}>
              <b>{e.status}</b> {e.note}
              <small>{when(e.ts)}</small>
            </div>
          ))}
          <h3>Trade history</h3>
          {data.trades.map((t: Row) => (
            <p key={t.id}>
              {t.qty} @ {format(t.price)} · {when(t.ts)}
            </p>
          ))}
        </>
      ) : (
        <Load error={error} />
      )}
    </Modal>
  );
}
export function TradeTable({ today = false }: { today?: boolean }) {
  const { data, error } = useData<Row[]>("trades");
  const rows = (data || []).filter(
    (t) =>
      !today ||
      new Date(+t.ts + 19800000).toISOString().slice(0, 10) ===
        new Date(Date.now() + 19800000).toISOString().slice(0, 10),
  );
  return !data ? (
    <Load error={error} />
  ) : !rows.length ? (
    <p className="empty">No paper trades in this period.</p>
  ) : (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            {["Instrument", "Side", "Quantity", "Fill price", "Charges", "Time"].map((s) => (
              <th key={s}>{s}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t.id}>
              <td>{t.symbol}</td>
              <td>{t.side}</td>
              <td>{t.qty}</td>
              <td>{format(t.price)}</td>
              <td>{format(t.charges)}</td>
              <td>{when(t.ts)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function Portfolio() {
  const { data, error } = useData<Row[]>("positions"),
    { instruments, ticket, toast } = useDesk(),
    [tab, T] = useState("Positions"),
    [selected, S] = useState<Row | null>(null),
    [exit, E] = useState(false),
    [busy, B] = useState(false);
  const all = data || [],
    rows = all.filter((p) =>
      tab === "Closed positions"
        ? p.closed
        : tab === "Holdings"
          ? p.qty && p.kind === "EQ" && p.product === "Carry"
          : p.qty,
    );
  const x = selected ? all.find((r) => r.id === selected.id) : null;
  return (
    <>
      <div className="pageHead">
        <div>
          <small>ACCOUNT</small>
          <h1>Portfolio</h1>
        </div>
        <button disabled={!all.some((p) => p.qty)} onClick={() => E(true)}>
          Exit all positions
        </button>
      </div>
      <section className="panel">
        <div className="tabs">
          {["Positions", "Holdings", "Closed positions", "Today's trades"].map((t) => (
            <button key={t} className={tab === t ? "selected" : ""} onClick={() => T(t)}>
              {t}
            </button>
          ))}
        </div>
        {tab === "Today's trades" ? (
          <TradeTable today />
        ) : !data ? (
          <Load error={error} />
        ) : !rows.length ? (
          <p className="empty">No {tab.toLowerCase()} in the paper account.</p>
        ) : (
          rows.map((p) => (
            <article className="bookRow" key={p.id}>
              <div>
                <b>{p.symbol}</b>
                <small>
                  {p.product} · {p.qty} units · Avg {format(p.buy_avg)}
                </small>
              </div>
              <div>
                <strong className={Number(p.net) >= 0 ? "up" : "down"}>{format(p.net)}</strong>
                <small>
                  LTP {format(p.price)} · {Number(p.return_pct).toFixed(2)}%
                </small>
              </div>
              <div className="actions">
                <button onClick={() => S(p)}>Details</button>
                {p.qty > 0 && (
                  <>
                    <button
                      onClick={() =>
                        ticket({
                          i: instruments.find((i) => i.id === p.instrument)!,
                          side: "BUY",
                          product: p.product,
                        })
                      }
                    >
                      Add
                    </button>
                    <button
                      onClick={() =>
                        ticket({
                          i: instruments.find((i) => i.id === p.instrument)!,
                          side: "SELL",
                          product: p.product,
                          lots: p.qty / p.lot,
                        })
                      }
                    >
                      Exit / partial exit
                    </button>
                  </>
                )}
              </div>
            </article>
          ))
        )}
      </section>
      {x && (
        <Modal title={x.symbol + " position"} onClose={() => S(null)}>
          <dl>
            {[
              ["Net units", x.qty],
              ["Buy average", format(x.buy_avg)],
              ["Sell average", format(x.sell_avg)],
              ["Invested", format(x.cost)],
              ["Realized", format(x.realized)],
              ["Unrealized", format(x.unrealized)],
              ["Charges", format(x.charges)],
              ["Net P&L", format(x.net)],
            ].map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
        </Modal>
      )}
      {exit && (
        <Modal
          title="Exit all paper positions?"
          onClose={() => {
            if (!busy) E(false);
          }}
        >
          <p>Cancel pending orders and submit sell orders for every remaining long position.</p>
          <button
            className="primary"
            disabled={busy}
            onClick={async () => {
              B(true);
              try {
                await request("exit-all", "POST", { confirm: "EXIT ALL" }, crypto.randomUUID());
                toast("Paper exits submitted");
                E(false);
                await qc.invalidateQueries();
              } catch (e) {
                toast((e as Error).message);
              } finally {
                B(false);
              }
            }}
          >
            Confirm exit all
          </button>
        </Modal>
      )}
    </>
  );
}
