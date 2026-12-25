import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  CircleDot,
  Layers3,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Upload,
} from "lucide-react";
import { api, at, type Desk } from "./api";
import { Empty, Notice } from "./ui";
import { Change, StockLink } from "./MarketStocks";
import {
  count,
  sendMarket,
  sessionDate,
  sharePrice,
  type Catalog,
  type MarketStatus,
  type ScanResult,
} from "./marketApi";

export function Algorithms({
  catalog,
  s,
}: {
  catalog: Catalog;
  s: MarketStatus;
}) {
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
              <select aria-label="Algorithm" value={selected} onChange={(e) => choose(e.target.value)}>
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
                <option value="watchlist">My watchlist</option>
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

export function MarketSources({
  s,
  reload,
}: {
  s: MarketStatus;
  reload: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [feedback, setFeedback] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const [feed, setFeed] = useState<Desk["provider"]["stream"] | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const read = () =>
      api<Desk["provider"]["stream"]>("/market/feed", {
        signal: controller.signal,
      })
        .then((value) => {
          if (!controller.signal.aborted) setFeed(value);
        })
        .catch(() => {
          if (!controller.signal.aborted) setFeed(null);
        });
    void read();
    const id = setInterval(read, 5000);
    return () => {
      controller.abort();
      clearInterval(id);
    };
  }, []);
  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    let completed = 0;
    try {
      for (const f of Array.from(files)) {
        setFeedback("Importing " + f.name);
        await api("/market/import", {
          method: "POST",
          headers: {
            "Content-Type": "application/octet-stream",
            "X-Desk-Request": "market",
          },
          body: f,
        });
        completed++;
      }
      setFeedback(completed + " daily report(s) imported.");
    } catch (e) {
      setFeedback(completed + " imported. " + (e as Error).message);
    } finally {
      setBusy(false);
      if (file.current) file.current.value = "";
      reload();
    }
  }
  return (
    <>
      <div className="marketHeading">
        <div>
          <div className="miniLabel">WORKSPACE</div>
          <h1>Data sources</h1>
          <p>
            Manage the exchange directory and the daily history used by each
            screen.
          </p>
        </div>
      </div>
      <div className="sourceGrid">
        <section className="card panel">
          <div className="miniLabel">
            <CircleDot size={14} /> UPSTOX
          </div>
          <h2>NSE equity directory</h2>
          <strong className="sourceNumber">{count(s.instruments)}</strong>
          <p>
            Eligible NSE equity and SME series in the instrument master. Search
            company names, trading symbols and ISINs.
          </p>
          <small>Last directory refresh · {sessionDate(s.master_at)}</small>
          <a
            href="https://upstox.com/developer/api-documentation/instruments/"
            target="_blank"
            rel="noreferrer"
          >
            Instrument documentation <ArrowUpRight size={13} />
          </a>
        </section>
        <section className="card panel">
          <div className="miniLabel">
            <SlidersHorizontal size={14} /> NSE INDIA
          </div>
          <h2>End-of-day prices</h2>
          <strong className="sourceNumber">{count(s.days)} sessions</strong>
          <p>
            Official CM UDiFF final reports supply open, high, low, close,
            previous close and volume.
          </p>
          <small>
            {sessionDate(s.first_day)} — {sessionDate(s.as_of)}
          </small>
          <a
            href="https://www.nseindia.com/all-reports"
            target="_blank"
            rel="noreferrer"
          >
            Exchange reports <ArrowUpRight size={13} />
          </a>
        </section>
      </div>
      <section className="card panel">
        <h2>Update market data</h2>
        <p>
          Refresh the directory and recent history. You can also import official
          NSE CM UDiFF final CSV or ZIP files. Reimporting a corrected file
          replaces that session.
        </p>
        <div className="actions">
          <button
            className="primary"
            disabled={busy || s.job.running}
            onClick={async () => {
              setBusy(true);
              try {
                await sendMarket("/sync", {});
                setFeedback("Market refresh requested.");
                reload();
              } catch (e) {
                setFeedback((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <RefreshCw size={15} />
            {s.job.running ? "Refreshing…" : "Refresh sources"}
          </button>
          <button
            className="secondary"
            disabled={busy || s.job.running}
            onClick={() => file.current?.click()}
          >
            <Upload size={15} /> Import files
          </button>
          <input
            ref={file}
            type="file"
            accept=".zip,.csv"
            multiple
            hidden
            onChange={(e) => upload(e.target.files)}
          />
        </div>
        {s.job.running && (
          <p role="status">
            {s.job.phase} · {s.job.sessions} sessions checked
          </p>
        )}
        {s.job.issue && <Notice>{s.job.issue}</Notice>}
        {feedback && <p role="status">{feedback}</p>}
      </section>
      <section className="card panel">
        <h2>Broker feed</h2>
        <p>
          Daily screens use published closes. The separate Upstox quote worker
          can subscribe to your saved stocks with your personal market-data
          token.
        </p>
        <small>
          Backend token {s.broker ? "configured" : "not configured"}
          {" · "}
          {feed?.status ?? "Feed status unavailable"}
        </small>
        {!!feed?.quotes.length && (
          <div className="tableWrap">
            <table>
              <thead>
                <tr>
                  <th>Symbol</th>
                  <th>Last trade</th>
                  <th>Time (IST)</th>
                  <th>Freshness at refresh</th>
                </tr>
              </thead>
              <tbody>
                {feed.quotes.map((q) => (
                  <tr key={q.symbol}>
                    <td>{q.symbol}</td>
                    <td>{sharePrice(q.price)}</td>
                    <td>{at(new Date(q.event_ms).toISOString())}</td>
                    <td>
                      {q.age}s · {q.fresh ? "Fresh" : "Stale"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {s.replay && (
        <a className="secondary" href="/?workspace=replay">
          Open isolated paper replay <ArrowRight size={15} />
        </a>
      )}
    </>
  );
}
