import { useEffect, useState } from "react";
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Search,
  SlidersHorizontal,
  TrendingUp,
} from "lucide-react";
import { Chart, Empty, Notice } from "./ui";
import { StockBroker } from "./StockBroker";
import { api, type News } from "./api";
import {
  count,
  sendMarket,
  sessionDate,
  sharePrice,
  signed,
  useMarket,
  type Catalog,
  type Detail,
  type MarketStatus,
  type ScanResult,
  type Stock,
  type StockList,
} from "./marketApi";

export function Change({ value }: { value: number | null }) {
  return (
    <span
      className={
        value === null || value === 0 ? "" : value > 0 ? "positive" : "negative"
      }
    >
      {signed(value)}
    </span>
  );
}
export function StockLink({ stock }: { stock: Stock }) {
  return (
    <a className="stockLink" href={"#stock/" + stock.isin}>
      <b>{stock.symbol}</b>
      <small>{stock.name}</small>
    </a>
  );
}
export function SaveStock({
  stock,
  onChange,
}: {
  stock: Stock;
  onChange: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <>
      <button
        className={"iconBtn saveStock " + (stock.watched ? "saved" : "")}
        disabled={busy}
        aria-label={
          (stock.watched ? "Remove " : "Save ") +
          stock.symbol +
          (stock.watched ? " from watchlist" : " to watchlist")
        }
        aria-pressed={!!stock.watched}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            await sendMarket(
              "/watchlist/" + stock.isin,
              { enabled: !stock.watched },
              "PUT",
            );
            onChange();
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <Bookmark size={16} fill={stock.watched ? "currentColor" : "none"} />
      </button>
      {error && <small role="alert">{error}</small>}
    </>
  );
}
function Breadth({ s }: { s: MarketStatus }) {
  const valid = s.advancing + s.declining + s.unchanged;
  return (
    <div className="marketSummary">
      <section className="breadthPanel">
        <div className="miniLabel">
          <TrendingUp size={15} /> MARKET BREADTH
        </div>
        <div className="breadthValues">
          <div>
            <ArrowUpRight size={17} />
            <strong>{valid ? count(s.advancing) : "—"}</strong>
            <span>Advancing</span>
          </div>
          <div>
            <ArrowDownRight size={17} />
            <strong>{valid ? count(s.declining) : "—"}</strong>
            <span>Declining</span>
          </div>
        </div>
        <div
          className="marketBar"
          aria-label="Advancing, declining and unchanged shares"
        >
          <i
            style={{ width: (valid ? (s.advancing / valid) * 100 : 0) + "%" }}
          />
          <i
            style={{ width: (valid ? (s.declining / valid) * 100 : 0) + "%" }}
          />
        </div>
        <small>{count(s.unchanged)} unchanged · closing prices</small>
      </section>
      <section className="metricTile">
        <span>Listed equities</span>
        <strong>{count(s.instruments)}</strong>
        <small>NSE equity directory</small>
      </section>
      <section className="metricTile">
        <span>Closing prices</span>
        <strong>{count(s.quoted)}</strong>
        <small>As of {sessionDate(s.as_of)}</small>
      </section>
      <a className="metricTile highlighted" href="#algorithms">
        <span>
          Best Search <ArrowUpRight size={16} />
        </span>
        <strong>Find candidates</strong>
        <small>Rank the market across five signal families</small>
      </a>
    </div>
  );
}
export function StockBrowser({
  s,
  saved,
  version,
  onChange,
}: {
  s: MarketStatus;
  saved: boolean;
  version: number;
  onChange: () => void;
}) {
  const [term, setTerm] = useState(""),
    [query, setQuery] = useState(""),
    [view, setView] = useState("all"),
    [page, setPage] = useState(1);
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(term.trim());
      setPage(1);
    }, 180);
    return () => clearTimeout(timer);
  }, [term]);
  const params = new URLSearchParams({
    q: query,
    view: saved ? "watchlist" : view,
    page: String(page),
    size: "25",
  });
  const { data, error } = useMarket<StockList>("/stocks?" + params, version);
  useEffect(() => {
    if (data && page > Math.max(1, Math.ceil(data.total / data.size)))
      setPage(Math.max(1, Math.ceil(data.total / data.size)));
  }, [data, page]);
  return (
    <>
      <header className="marketHeading">
        <div>
          <div className="miniLabel">
            {saved ? "PERSONAL LIST" : "EQUITY MARKETS"}
          </div>
          <h1>{saved ? "Your watchlist" : "Market overview"}</h1>
          <p>
            {saved
              ? "Follow the companies you’ve selected."
              : "Explore NSE stocks and open any company to examine its price history and signals."}
          </p>
        </div>
        <div className="stockActions">
        <a href="#automation" className="secondary">Automation setup</a>
        <a href="#algorithms" className="primary">
          <SlidersHorizontal size={16} /> Open screener
        </a>
        </div>
      </header>
      {!saved && <Breadth s={s} />}
      <section className="card marketTable">
        <div className="tableIntro">
          <div>
            <h2>{saved ? "Saved stocks" : "Stock directory"}</h2>
            <small>
              {data
                ? count(data.total) + " matching equities"
                : "Loading directory…"}
            </small>
          </div>
          <label className="marketSearch">
            <Search size={17} />
            <input
              aria-label="Search stocks"
              placeholder="Search company, symbol or ISIN"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
            />
          </label>
        </div>
        {!saved && (
          <div className="viewTabs">
            {[
              ["all", "All stocks"],
              ["gainers", "Top gainers"],
              ["losers", "Top losers"],
              ["active", "Most traded"],
            ].map(([id, label]) => (
              <button
                key={id}
                aria-pressed={view === id}
                className={view === id ? "chosen" : ""}
                onClick={() => {
                  setView(id);
                  setPage(1);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        {error ? (
          <Notice>{error}</Notice>
        ) : data?.items.length ? (
          <div className="tableWrap">
            <table>
              <thead>
                <tr>
                  <th>Company</th>
                  <th>Series</th>
                  <th className="num">Close</th>
                  <th className="num">Day change</th>
                  <th className="num optionalCell">Volume</th>
                  <th>
                    <span className="sr">Watchlist</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((x) => (
                  <tr key={x.isin}>
                    <td>
                      <StockLink stock={x} />
                    </td>
                    <td>
                      <span className="series">{x.series}</span>
                    </td>
                    <td className="num">{sharePrice(x.close)}</td>
                    <td className="num">
                      <Change value={x.change} />
                    </td>
                    <td className="num optionalCell">
                      {x.volume === null ? "—" : count(x.volume)}
                    </td>
                    <td>
                      <SaveStock stock={x} onChange={onChange} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>
            {!data ? (
              "Loading stocks…"
            ) : !s.instruments ? (
              <>
                Load a stock directory in <a href="#sources">Data sources</a>.
              </>
            ) : term ? (
              "No matching stock found."
            ) : saved ? (
              "Use the bookmark next to a stock to save it here."
            ) : (
              "No equities in this view."
            )}
          </Empty>
        )}
        {data && (
          <div className="pager">
            <small>
              {data.total
                ? (page - 1) * data.size +
                  1 +
                  "–" +
                  Math.min(page * data.size, data.total) +
                  " of " +
                  count(data.total)
                : "0 results"}
            </small>
            <div>
              <button
                aria-label="Previous page"
                disabled={page <= 1}
                onClick={() => setPage(page - 1)}
              >
                <ChevronLeft size={16} />
              </button>
              <span>Page {page}</span>
              <button
                aria-label="Next page"
                disabled={page * data.size >= data.total}
                onClick={() => setPage(page + 1)}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )}
      </section>
    </>
  );
}

export function SingleStock({
  isin,
  catalog,
  version,
  onChange,
}: {
  isin: string;
  catalog: Catalog;
  version: number;
  onChange: () => void;
}) {
  const { data, error } = useMarket<Detail>(
    "/stocks/" + encodeURIComponent(isin),
    version,
  );
  const [algo, setAlgo] = useState("best"),
    [result, setResult] = useState<ScanResult | null>(null),
    [failure, setFailure] = useState(""),
    [busy, setBusy] = useState(false);
  const [news, setNews] = useState<News[] | null>(null),
    [newsError, setNewsError] = useState(""),
    [newsBusy, setNewsBusy] = useState(false);
  useEffect(() => {
    setResult(null);
    setFailure("");
  }, [algo, version]);
  if (error) return <Notice>{error}</Notice>;
  if (!data) return <Empty>Loading stock…</Empty>;
  const x = data.stock,
    history = data.history,
    rule = catalog.items.find((r) => r.key === algo);
  return (
    <>
      <a className="backLink" href="#markets">
        <ChevronLeft size={15} /> Stock directory
      </a>
      <div className="marketHeading">
        <div>
          <div className="miniLabel">
            NSE · {x.series} · {x.isin}
          </div>
          <h1>{x.symbol}</h1>
          <p>{x.name}</p>
        </div>
        <div className="stockActions">
          <StockBroker key={x.isin} stock={x} />
          <a className="secondary" href={"#ai?stock=" + encodeURIComponent(x.isin)}>AI se samjho</a>
          <SaveStock stock={x} onChange={onChange} />
        </div>
      </div>
      <div className="stockSplit">
        <section className="card panel">
          <div className="miniLabel">LAST SESSION CLOSE</div>
          <div className="quoteLine">
            <strong>{sharePrice(x.close)}</strong>
            <Change value={x.change} />
          </div>
          <small>{sessionDate(x.day)}</small>
          {history.length > 1 ? (
            <>
              <div className="priceChart">
                <Chart
                  area
                  values={history.map((c) => c.close)}
                  label={x.symbol + " actual daily closing prices"}
                />
              </div>
              <div className="rowBetween">
                <small>{sessionDate(history[0].day)}</small>
                <small>{sessionDate(history.at(-1)!.day)}</small>
              </div>
            </>
          ) : (
            <Empty>Daily chart needs at least two imported sessions.</Empty>
          )}
          <div className="keyValues">
            {[
              ["Open", sharePrice(x.open)],
              ["High", sharePrice(x.high)],
              ["Low", sharePrice(x.low)],
              ["Volume", x.volume === null ? "—" : count(x.volume)],
            ].map(([k, v]) => (
              <div key={k}>
                <small>{k}</small>
                <b>{v}</b>
              </div>
            ))}
          </div>
        </section>
        <section className="card panel singleScreen">
          <div className="miniLabel">
            <SlidersHorizontal size={14} /> STOCK ANALYSIS
          </div>
          <h2>Apply an algorithm</h2>
          <label>
            Algorithm
            <select
              aria-label="Algorithm"
              value={algo}
              disabled={busy}
              onChange={(e) => setAlgo(e.target.value)}
            >
              <option value="best">Best Search · composite</option>
              {catalog.items.map((a) => (
                <option key={a.key} value={a.key}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <p>
            {rule?.description ??
              "Compare this stock across trend, momentum, price action, participation and risk."}
          </p>
          <button
            className="primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setFailure("");
              setResult(null);
              try {
                setResult(
                  await sendMarket<ScanResult>("/scan", {
                    algorithm: algo,
                    isin,
                  }),
                );
              } catch (e) {
                setFailure((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Calculating…" : "Analyze stock"}
            <ArrowRight size={16} />
          </button>
          {failure && <Notice>{failure}</Notice>}
          {result && (
            <>
              <h3>Analysis result</h3>
              {result.results.length ? (
                <>
                  <strong className="signalNumber">
                    {result.results[0].score.toFixed(1)}
                    <small> / 100</small>
                  </strong>
                  <p>
                    {count(result.comparable)} comparable stocks ·{" "}
                    {sessionDate(result.as_of)}
                  </p>
                </>
              ) : (
                <Notice>
                  Insufficient comparable data. {result.available} usable
                  sessions. This method needs at least {result.required} and
                  valid inputs.
                </Notice>
              )}
            </>
          )}
        </section>
      </div>
      {result?.results[0] && (
        <section className="card panel">
          <div className="miniLabel">
            <Check size={14} /> CALCULATED FROM DAILY PRICES
          </div>
          <h2>Signal breakdown</h2>
          <div className="tableWrap">
            <table>
              <thead>
                <tr>
                  <th>Algorithm</th>
                  <th>Indicator value</th>
                  <th>Relative score</th>
                </tr>
              </thead>
              <tbody>
                {result.results[0].components.map((c) => (
                  <tr key={c.key}>
                    <td>{c.name}</td>
                    <td>
                      {c.value.toFixed(2)} {c.unit}
                    </td>
                    <td>{c.score.toFixed(1)} / 100</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <section className="card panel">
        <div className="rowBetween">
          <h2>Company news</h2>
          <button
            className="secondary"
            disabled={newsBusy}
            onClick={async () => {
              setNewsBusy(true);
              setNewsError("");
              try {
                const response = await api<{ articles: News[] }>(
                  "/market/stocks/" + isin + "/news",
                );
                setNews(response.articles);
              } catch (e) {
                setNewsError((e as Error).message);
              } finally {
                setNewsBusy(false);
              }
            }}
          >
            {newsBusy ? "Retrieving…" : "Fetch linked articles"}
          </button>
        </div>
        {newsError && <Notice>{newsError}</Notice>}
        {news === null ? (
          <small>
            On-demand broker news for {x.symbol}. Requires your Upstox data
            access.
          </small>
        ) : news.length ? (
          news.map((a) => (
            <article className="story" key={a.url}>
              <a href={a.url} target="_blank" rel="noreferrer">
                {a.title} ↗
              </a>
              <p>{a.summary}</p>
              <small>{sessionDate(a.published)}</small>
            </article>
          ))
        ) : (
          <p>No linked articles were returned.</p>
        )}
      </section>
    </>
  );
}
