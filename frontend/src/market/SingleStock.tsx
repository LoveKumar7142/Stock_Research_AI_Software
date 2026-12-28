import { useEffect, useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronLeft,
  SlidersHorizontal,
} from "lucide-react";
import { Chart, Empty, Notice, PageHeading } from "../ui";
import { StockBroker } from "../brokers/StockBroker";
import { useAuth } from "../auth/Auth";
import { api } from "../http";
import { type News } from "./api";
import {
  count,
  sendMarket,
  sessionDate,
  sharePrice,
  useMarket,
  type Catalog,
  type Detail,
  type ScanResult,
} from "./api";
import { Change } from "./stock-actions";
import { SaveStock } from "./stock-actions";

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
  const { user, signIn } = useAuth();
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
      <PageHeading
        title={x.symbol}
        eyebrow={
          <>
            NSE · {x.series} · {x.isin}
          </>
        }
        actions={
          <>
            <div className="stockActions">
              {user ? (
                <StockBroker key={x.isin} stock={x} />
              ) : (
                <button className="secondary" onClick={signIn}>
                  Sign in to connect a broker
                </button>
              )}
              <a
                className="secondary"
                href={"#ai?stock=" + encodeURIComponent(x.isin)}
              >
                AI se samjho
              </a>
              <SaveStock stock={x} onChange={onChange} />
            </div>
          </>
        }
      >
        {x.name}
      </PageHeading>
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
              if (!user) return signIn();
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
