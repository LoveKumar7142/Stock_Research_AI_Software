import { useRef, useState } from "react";
import { Modal } from "../desk/ui";
import { useDesk } from "../desk/context";
import { request, qc } from "../desk/api";
import { format } from "../desk/format";
import { type TicketInit, type Row } from "../desk/models";
function PriceInput({
  label,
  tick,
  value,
  setValue,
}: {
  label: string;
  tick: string;
  value: string;
  setValue: (value: string) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const step = (up: boolean) => {
    if (!ref.current) return;
    if (up) ref.current.stepUp();
    else ref.current.stepDown();
    setValue(ref.current.value);
  };
  return (
    <label>
      {label}
      <div className="stepper">
        <button type="button" aria-label={"Decrease " + label.toLowerCase()} onClick={() => step(false)}>
          −
        </button>
        <input
          ref={ref}
          aria-label={label}
          type="number"
          step={tick}
          min={tick}
          value={value}
          required
          onChange={(e) => setValue(e.target.value)}
        />
        <button type="button" aria-label={"Increase " + label.toLowerCase()} onClick={() => step(true)}>
          +
        </button>
      </div>
    </label>
  );
}
export function Trading({ init, close }: { init: TicketInit; close: () => void }) {
  const { instruments, online, toast } = useDesk(),
    i = instruments.find((x) => x.id === init.i.id) || init.i,
    o = init.order;
  const [side, S] = useState(init.side),
    [type, T] = useState(o?.type_name || "Market"),
    [product, P] = useState(init.product || o?.product || "Carry"),
    [lots, L] = useState(String(init.lots || o?.lots || 1)),
    [lim, A] = useState(String(o?.limit_price || i.price)),
    [trigger, B] = useState(String(o?.trigger_price || i.price));
  const [review, R] = useState<Row | null>(null),
    [err, E] = useState(""),
    [busy, Y] = useState(false);
  const lock = useRef(false),
    key = useRef(crypto.randomUUID());
  const body = {
    instrument: i.id,
    side,
    product,
    type,
    lots: Number(lots),
    limit: ["Limit", "SL"].includes(type) ? lim : null,
    trigger: type.startsWith("SL") ? trigger : null,
  };
  async function act() {
    if (lock.current) return;
    lock.current = true;
    Y(true);
    E("");
    try {
      if (!online) throw Error("Reconnect to the simulated feed before submitting.");
      if (!review) {
        const q = await request(o ? "orders/" + o.id + "/quote" : "quote", "POST", body);
        if (q.reason) throw Error(q.reason);
        R(q);
      } else {
        const out = await request(
          o ? "orders/" + o.id : "orders",
          o ? "PUT" : "POST",
          body,
          key.current,
        );
        for (const k of ["orders", "dashboard", "positions"])
          void qc.invalidateQueries({ queryKey: [k] });
        toast(
          out.status === "Rejected"
            ? "Rejected · " + out.reason
            : "Paper order " + out.status.toLowerCase(),
        );
        close();
      }
    } catch (e) {
      E((e as Error).message);
    } finally {
      lock.current = false;
      Y(false);
    }
  }
  return (
    <Modal
      title={review ? "Review paper order" : o ? "Modify paper order" : "Paper order ticket"}
      onClose={() => {
        if (!busy) close();
      }}
    >
      <div className="contract">
        <small>
          {i.venue} · {i.kind} {i.expiry && "· " + i.expiry}
        </small>
        <h3>{i.symbol}</h3>
        <strong>{format(i.price)}</strong>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void act();
        }}
      >
        <fieldset disabled={busy || !!review}>
          <div className="seg">
            {(["BUY", "SELL"] as const).map((s) => (
              <button
                key={s}
                type="button"
                disabled={!!o}
                aria-pressed={side === s}
                className={side === s ? "selected" : ""}
                onClick={() => S(s)}
              >
                {s === "BUY" ? "Buy" : "Sell"}
              </button>
            ))}
          </div>
          <div className="fields">
            <label>
              Product
              <select
                aria-label="Product"
                value={product}
                disabled={!!o}
                onChange={(e) => P(e.target.value)}
              >
                {["Carry", "Intraday"].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <label>
              Order type
              <select aria-label="Order type" value={type} onChange={(e) => T(e.target.value)}>
                {["Market", "Limit", "SL", "SL-M"].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
          </div>
          <label>
            Lots
            <div className="stepper">
              <button
                type="button"
                aria-label="Decrease lots"
                onClick={() => L(String(Math.max(1, Number(lots) - 1)))}
              >
                −
              </button>
              <input
                aria-label="Lots"
                type="number"
                min="1"
                step="1"
                required
                value={lots}
                onChange={(e) => L(e.target.value)}
              />
              <button
                type="button"
                aria-label="Increase lots"
                onClick={() => L(String(Number(lots) + 1))}
              >
                +
              </button>
            </div>
          </label>
          <small>
            {i.lot} units per lot · {Number(lots) * i.lot} total units · Tick {format(i.tick)}
          </small>
          {["Limit", "SL"].includes(type) && (
            <PriceInput label="Limit price" tick={i.tick} value={lim} setValue={A} />
          )}
          {type.startsWith("SL") && (
            <PriceInput label="Trigger price" tick={i.tick} value={trigger} setValue={B} />
          )}
        </fieldset>
        {review && (
          <>
            <h3>
              {side} · {review.qty} units
            </h3>
            <dl>
              {[
                ["Estimated price", review.price],
                ["Premium / notional", review.premium],
                ["Required margin", review.margin],
                ["Estimated charges", review.charges.total],
                ["Available funds", review.available],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{format(v)}</dd>
                </div>
              ))}
            </dl>
          </>
        )}
        {err && (
          <p role="alert" className="error">
            {err}
          </p>
        )}
        <div className="actions">
          {review && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                R(null);
                key.current = crypto.randomUUID();
              }}
            >
              Edit
            </button>
          )}
          <button className="primary" disabled={busy || !online}>
            {busy ? "Checking…" : review ? "Confirm paper order" : "Review order"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
