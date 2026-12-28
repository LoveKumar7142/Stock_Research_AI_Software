import { useRef, useState } from "react";
import { ArrowUpRight, BookOpen, Layers3, Search } from "lucide-react";
import { Empty, Notice } from "../ui";
import { Change, StockLink } from "./stock-actions";
import { useAuth } from "../auth/Auth";
import {
  count,
  sendMarket,
  sessionDate,
  sharePrice,
  type Catalog,
  type MarketStatus,
  type ScanResult,
} from "./api";

export function Algorithms({
  catalog,
  s,
}: {
  catalog: Catalog;
  s: MarketStatus;
}) {
  const { user } = useAuth();
  const [selected, select] = useState("best"),
    [family, setFamily] = useState("All"),
    [term, setTerm] = useState("");
  const [min, setMin] = useState(""),
    [max, setMax] = useState(""),
    [scope, setScope] = useState("all"),
    [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState(""),
    [report, setReport] = useState<ScanResult | null>(null);
  const controls = useRef<HTMLElement>(null);
  const rule = catalog.items.find((r) => r.key === selected);
  const choose = (key: string) => {
    select(key);
    setReport(null);
    setFailure("");
    controls.current?.scrollIntoView({ block: "start", behavior: "instant" });
  };
  const visible = catalog.items.filter(
    (r) =>
      (family === "All" || r.family === family) &&
      (r.name + " " + r.description).toLowerCase().includes(term.toLowerCase()),
  );
  return (
    <>
      <header className="marketHeading">
        <div>
          <div className="miniLabel">STOCK RESEARCH</div>
          <h1>Algorithms</h1>
          <p>
            Choose a signal or combine the library to shortlist up to five
            stocks.
          </p>
        </div>
      </header>
      <section className="card scanSetup" ref={controls}>
        <div className="scanIntro">
          <div className="scanGlyph">
            <Layers3 size={22} />
          </div>
          <div>
            <h2>{rule?.name ?? "Best Search"}</h2>
            <p>
              {rule?.description ??
                "Equal weight per signal family. Each family averages its indicators’ market percentile ranks."}
            </p>
          </div>
        </div>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setFailure("");
            setReport(null);
            if (min !== "" && max !== "" && +min > +max) {
              setFailure("Minimum price exceeds maximum price.");
              return;
            }
            setBusy(true);
            try {
              setReport(
                await sendMarket<ScanResult>("/scan", {
                  algorithm: selected,
                  minimum: min === "" ? null : Number(min),
                  maximum: max === "" ? null : Number(max),
                  scope,
                }),
              );
            } catch (err) {
              setFailure((err as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <fieldset disabled={busy}>
            <label>
              Algorithm
              <select
                aria-label="Algorithm"
                value={selected}
                onChange={(e) => choose(e.target.value)}
              >
                <option value="best">Best Search · composite</option>
                {catalog.items.map((a) => (
                  <option key={a.key} value={a.key}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Universe
              <select
                aria-label="Universe"
                value={scope}
                onChange={(e) => {
                  setScope(e.target.value);
                  setReport(null);
                }}
              >
                <option value="all">All NSE stocks</option>
                {user && <option value="watchlist">My watchlist</option>}
              </select>
            </label>
            <label>
              Min price (₹)
              <input
                type="number"
                step=".01"
                min="0"
                placeholder="Any"
                value={min}
                onChange={(e) => {
                  setMin(e.target.value);
                  setReport(null);
                }}
              />
            </label>
            <label>
              Max price (₹)
              <input
                type="number"
                step=".01"
                min="0"
                placeholder="Any"
                value={max}
                onChange={(e) => {
                  setMax(e.target.value);
                  setReport(null);
                }}
              />
            </label>
            <button className="primary">
              <Search size={16} />
              {busy ? "Scanning…" : "Scan stocks"}
            </button>
          </fieldset>
        </form>
      </section>
      {failure && <Notice>{failure}</Notice>}
      {report && (
        <section aria-live="polite" className="card marketTable scanOutput">
          <div className="tableIntro">
            <div>
              <div className="miniLabel">SCREEN RESULTS</div>
              <h2>{rule?.name ?? "Best Search"} shortlist</h2>
              <small>
                {count(report.eligible)} eligible of {count(report.universe)}{" "}
                selected · {sessionDate(report.as_of)}
              </small>
            </div>
          </div>
          {report.results.length ? (
            <div className="tableWrap">
              <table>
                <thead>
                  <tr>
                    <th>Rank</th>
                    <th>Company</th>
                    <th>Close</th>
                    <th>Signal score</th>
                    <th className="optionalCell">Day change</th>
                  </tr>
                </thead>
                <tbody>
                  {report.results.map((r, i) => (
                    <tr key={r.stock.isin}>
                      <td>{i + 1}</td>
                      <td>
                        <StockLink stock={r.stock} />
                      </td>
                      <td>{sharePrice(r.stock.close)}</td>
                      <td>
                        <b className="rankScore">{r.score.toFixed(1)}</b>
                      </td>
                      <td className="optionalCell">
                        <Change value={r.stock.change} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty>
              No stocks qualify. Check your universe, price range and history
              coverage.
            </Empty>
          )}
          <p className="methodNote">
            A score ranks historical signals from 0–100. It does not estimate
            the probability of profit. This scan requires at least{" "}
            {report.required} sessions.
          </p>
        </section>
      )}
      <section className="algoLibrary">
        <div className="tableIntro">
          <div>
            <div className="miniLabel">
              <BookOpen size={14} /> RESEARCH METHODS
            </div>
            <h2>
              Algorithm library{" "}
              <span className="totalTag">{catalog.items.length}</span>
            </h2>
          </div>
          <label className="marketSearch">
            <Search size={16} />
            <input
              aria-label="Search algorithms"
              placeholder="Find an algorithm"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
            />
          </label>
        </div>
        <div className="viewTabs familyTabs">
          {["All", ...catalog.groups].map((g) => (
            <button
              key={g}
              className={g === family ? "chosen" : ""}
              aria-pressed={g === family}
              onClick={() => setFamily(g)}
            >
              {g}
            </button>
          ))}
        </div>
        <div className="algoGrid">
          {visible.map((a) => (
            <button
              className={
                "algoCard " + (a.key === selected ? "selectedAlgo" : "")
              }
              key={a.key}
              disabled={busy}
              onClick={() => choose(a.key)}
            >
              <span className="miniLabel">
                {a.family}
                <ArrowUpRight size={15} />
              </span>
              <strong>{a.name}</strong>
              <span>{a.description}</span>
              <small>
                {a.bars} {a.bars === 1 ? "session" : "sessions"} minimum
              </small>
            </button>
          ))}
        </div>
        {!visible.length && <Empty>No matching method.</Empty>}
      </section>
      {!s.days && (
        <Notice>
          Import daily exchange reports in Data sources to calculate signals.
        </Notice>
      )}
    </>
  );
}
