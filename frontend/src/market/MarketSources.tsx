import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  CircleDot,
  RefreshCw,
  SlidersHorizontal,
  Upload,
} from "lucide-react";
import { api } from "../http";
import { at } from "../format";
import { Notice } from "../ui";
import { useAuth } from "../auth/Auth";
import {
  count,
  sendMarket,
  sessionDate,
  sharePrice,
  type MarketFeed,
  type MarketStatus,
} from "./api";

export function MarketSources({
  s,
  reload,
}: {
  s: MarketStatus;
  reload: () => void;
}) {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false),
    [feedback, setFeedback] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const [feed, setFeed] = useState<MarketFeed | null>(null);
  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    const read = () =>
      api<MarketFeed>("/market/feed", {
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
  }, [user]);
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
      {user?.role === "admin" && (
        <section className="card panel">
          <h2>Update market data</h2>
          <p>
            Refresh the directory and recent history. You can also import
            official NSE CM UDiFF final CSV or ZIP files. Reimporting a
            corrected file replaces that session.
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
      )}
      {user && (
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
      )}
      {s.replay && (
        <a className="secondary" href="/?workspace=replay">
          Open isolated paper replay <ArrowRight size={15} />
        </a>
      )}
    </>
  );
}
