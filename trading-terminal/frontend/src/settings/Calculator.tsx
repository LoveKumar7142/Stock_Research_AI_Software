import { useState } from "react";
import { useDesk } from "../desk/context";
import { request } from "../desk/api";
import { format } from "../desk/format";
import { type Row } from "../desk/models";

export function Calculator({ fees }: { fees: Row }) {
  const [b, B] = useState(""),
    [s, S] = useState(""),
    [q, Q] = useState("1"),
    [rows, R] = useState<Row[]>([]),
    { toast } = useDesk();
  return (
    <>
      <p>Compare ₹0, ₹10, ₹20 and your current ₹{fees.brokerage} simulated plan.</p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            R(await request<Row[]>("calculator", "POST", { buy: b, sell: s, qty: Number(q) }));
          } catch (e) {
            toast((e as Error).message);
          }
        }}
      >
        <div className="fields">
          <label>
            Buy price
            <input
              required
              type="number"
              min=".01"
              step=".01"
              value={b}
              onChange={(e) => B(e.target.value)}
            />
          </label>
          <label>
            Sell price
            <input
              required
              type="number"
              min=".01"
              step=".01"
              value={s}
              onChange={(e) => S(e.target.value)}
            />
          </label>
          <label>
            Quantity
            <input required type="number" min="1" value={q} onChange={(e) => Q(e.target.value)} />
          </label>
        </div>
        <button>Calculate charges</button>
      </form>
      {rows.map((r) => (
        <div className="record" key={r.brokerage}>
          <b>₹{r.brokerage} per order</b>
          <span>
            Buy {format(r.buy)} · Sell {format(r.sell)} · Gross {format(r.gross)}
          </span>
          <span>
            Fees {format(r.fees)} · Net {format(r.net)} · Break-even {format(r.break_even)}
          </span>
        </div>
      ))}
    </>
  );
}
