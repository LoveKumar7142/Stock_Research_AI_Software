import { useEffect, useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Search,
  SlidersHorizontal,
  TrendingUp,
} from "lucide-react";
import { Empty, Notice } from "../ui";
import {
  count,
  sessionDate,
  sharePrice,
  useMarket,
  type MarketStatus,
  type StockList,
} from "./api";
import { Change } from "./stock-actions";
import { StockLink } from "./stock-actions";
import { SaveStock } from "./stock-actions";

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
  const { data, error } = useMarket<StockList>(
    "/stocks?" + params,
    version,
    !saved,
  );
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
          <a href="#automation" className="secondary">
            Automation setup
          </a>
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
