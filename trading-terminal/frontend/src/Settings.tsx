import { useState } from "react";
import { useDispatch } from "react-redux";
import { useDesk, useData, request, format, when, theme, Load, Modal, qc, type Row } from "./services";
import { TradeTable } from "./Books";
export function Settings() {
  const { data, error } = useData("settings"),
    { session, online, logout } = useDesk(),
    dispatch = useDispatch(),
    [section, S] = useState("My profile");
  if (!data) return <Load error={error} />;
  return (
    <>
      <div className="pageHead">
        <div>
          <small>PERSONAL WORKSPACE</small>
          <h1>More</h1>
        </div>
      </div>
      <div className="settingsGrid">
        <nav className="panel settingMenu">
          {[
            "My profile",
            "Broker configuration",
            "Paper trading",
            "Risk management",
            "Brokerage calculator",
            "Trading reports",
            "Contract note import",
            "Trade history",
            "Appearance & connection",
          ].map((s) => (
            <button key={s} onClick={() => S(s)} className={s === section ? "selected" : ""}>
              {s}
            </button>
          ))}
          <button onClick={() => void logout()}>Log out</button>
        </nav>
        <section className="panel">
          <h2>{section}</h2>
          {section === "My profile" ? (
            <>
              <p>
                Signed in as <b>{session.login}</b>. Session expires {when(session.expires)} IST.
              </p>
              <Profile />
            </>
          ) : section === "Broker configuration" ? (
            <>
              <p>Paper orders use the simulator. Manage your equity broker accounts and default Buy destination in Research Desk.</p>
              <a className="button" href="http://127.0.0.1:8000/#setup">My setup · Manage brokers ↗</a>
              <h3>Kotak Neo integration status</h3>
              <dl>
                {Object.entries(data.broker).map(([k, v]) => (
                  <div key={k}>
                    <dt>{k.replace("_", " ")}</dt>
                    <dd>{String(v)}</dd>
                  </div>
                ))}
              </dl>
            </>
          ) : section === "Risk management" ? (
            <FormSettings
              key="risk"
              path="settings/risk"
              base={data.risk}
              labels={{
                max_lots: "Maximum lots per order",
                max_value: "Maximum order value ₹",
                loss_limit: "Daily loss limit ₹",
                deviation: "Maximum price deviation %",
                halted: "Emergency stop",
              }}
              numeric={["max_lots"]}
            />
          ) : section === "Paper trading" ? (
            <>
              <FormSettings
                key="paper"
                path="settings/paper"
                base={{ ...data, opening: data.account.opening }}
                labels={{
                  opening: "Starting balance ₹",
                  slippage: "Slippage in ticks",
                  spread: "Half-spread in ticks",
                  fill_lots: "Maximum lots per fill",
                }}
                numeric={["slippage", "spread", "fill_lots"]}
              />
              <Reset />
            </>
          ) : section === "Brokerage calculator" ? (
            <>
              <Calculator fees={data.fees} />
              <details>
                <summary>Edit simulated fee rules</summary>
                <FormSettings
                  key="fees"
                  path="settings/fees"
                  base={data.fees}
                  labels={{
                    brokerage: "Flat brokerage per executed order ₹",
                    stt: "Sell STT %",
                    gst: "GST on eligible fees %",
                    exchange: "Exchange %",
                    sebi: "SEBI %",
                    stamp: "Buy stamp duty %",
                    other: "Other charges %",
                  }}
                  numeric={[]}
                />
              </details>
            </>
          ) : section === "Trade history" ? (
            <>
              <a className="button" href="/api/export.csv" download>
                Export trades as CSV
              </a>
              <TradeTable />
            </>
          ) : section === "Trading reports" ? (
            <Reports />
          ) : section === "Contract note import" ? (
            <Notes />
          ) : (
            <>
              <p>Simulated feed · {online ? "Connected" : "Disconnected"}</p>
              <button onClick={() => dispatch(theme())}>Switch light / dark theme</button>
            </>
          )}
        </section>
      </div>
    </>
  );
}
function FormSettings({
  path,
  base,
  labels,
  numeric,
}: {
  path: string;
  base: Row;
  labels: Record<string, string>;
  numeric: string[];
}) {
  const { toast } = useDesk(),
    [draft, F] = useState<Row>(() =>
      Object.fromEntries(
        Object.keys(labels).map((k) => [k, k === "halted" ? !!base[k] : String(base[k])]),
      ),
    ),
    [busy, B] = useState(false);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        B(true);
        try {
          const b = { ...draft };
          for (const k of numeric) b[k] = Number(b[k]);
          await request(path, "PUT", b);
          await qc.invalidateQueries();
          toast("Settings saved");
        } catch (e) {
          toast((e as Error).message);
        } finally {
          B(false);
        }
      }}
    >
      {Object.entries(labels).map(([k, label]) => (
        <label key={k}>
          {label}
          {k === "halted" ? (
            <input
              type="checkbox"
              checked={draft[k]}
              onChange={(e) => F({ ...draft, [k]: e.target.checked })}
            />
          ) : (
            <input
              type="number"
              step={numeric.includes(k) ? 1 : "any"}
              min="0"
              required
              value={draft[k]}
              onChange={(e) => F({ ...draft, [k]: e.target.value })}
            />
          )}
        </label>
      ))}
      <button className="primary" disabled={busy}>
        Save settings
      </button>
    </form>
  );
}
function Profile() {
  const { logout, toast } = useDesk(),
    [current, C] = useState(""),
    [next, N] = useState("");
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          await request("password", "POST", { current, next });
          await logout();
        } catch (e) {
          toast((e as Error).message);
        }
      }}
    >
      <label>
        Current password
        <input
          type="password"
          autoComplete="current-password"
          value={current}
          onChange={(e) => C(e.target.value)}
          required
        />
      </label>
      <label>
        New password
        <input
          type="password"
          autoComplete="new-password"
          minLength={12}
          value={next}
          onChange={(e) => N(e.target.value)}
          required
        />
      </label>
      <button>Change password</button>
    </form>
  );
}
function Reset() {
  const [open, O] = useState(false),
    [word, W] = useState(""),
    { toast } = useDesk();
  return (
    <>
      <button
        className="danger"
        onClick={() => {
          W("");
          O(true);
        }}
      >
        Reset paper account
      </button>
      {open && (
        <Modal title="Reset the paper ledger?" onClose={() => O(false)}>
          <p>
            This clears simulated orders, trades and positions and restores your configured starting
            balance.
          </p>
          <label>
            Type RESET PAPER
            <input value={word} onChange={(e) => W(e.target.value)} />
          </label>
          <button
            disabled={word !== "RESET PAPER"}
            onClick={async () => {
              try {
                await request("reset", "POST", { confirm: word }, crypto.randomUUID());
                await qc.invalidateQueries();
                O(false);
                toast("Paper account reset");
              } catch (e) {
                toast((e as Error).message);
              }
            }}
          >
            Confirm reset
          </button>
        </Modal>
      )}
    </>
  );
}
function Calculator({ fees }: { fees: Row }) {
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
function Reports() {
  const { data, error } = useData("dashboard");
  return data ? (
    <>
      <p>Estimated savings compared with ₹20 per executed order.</p>
      <dl>
        {[
          ["Daily", 1],
          ["Weekly", 7],
          ["Monthly", 30],
          ["Yearly", 365],
        ].map(([l, n]) => (
          <div key={l}>
            <dt>{l}</dt>
            <dd>{format(data.savings[n])}</dd>
          </div>
        ))}
      </dl>
      <a href="/api/export.csv" download>
        Export trade report
      </a>
    </>
  ) : (
    <Load error={error} />
  );
}
function Notes() {
  const { data } = useData<Row[]>("contract-notes"),
    { toast } = useDesk();
  return (
    <>
      <p>
        Import a JSON summary with reference, date (YYYY-MM-DD) and charges as a rupee string. Imported
        notes are kept for comparison with the paper ledger.
      </p>
      <label>
        Import contract note summary
        <input
          type="file"
          accept=".json,application/json"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try {
              if (f.size > 64000) throw Error("File exceeds 64 KB");
              await request("contract-notes", "POST", JSON.parse(await f.text()));
              await qc.invalidateQueries({ queryKey: ["contract-notes"] });
              toast("Note imported");
            } catch (e) {
              toast((e as Error).message);
            }
          }}
        />
      </label>
      {data?.map((n) => {
        const r = JSON.parse(n.detail);
        return (
          <div className="record" key={n.id}>
            {r.date} · {r.reference} · {format(r.charges)}
          </div>
        );
      })}
    </>
  );
}
