import { useEffect, useState } from "react";
import { CalendarClock } from "lucide-react";
import { sendMarket, useMarket, type Catalog } from "../market/api";
import { Notice } from "../ui";
import { Heading, Sources, date, type Source } from "./shared";

type ResearchJob = {
  id: string;
  name: string;
  enabled: boolean;
  trigger: string;
  next_at: number;
  config: { algorithm: string; include_ai: boolean };
};
type ResearchReport = {
  id: string;
  name: string;
  state: string;
  attempts: number;
  issue: string | null;
  created_at: number;
  report: null | {
    answer: string;
    generated_with_ai: boolean;
    sources: Source[];
    scan: {
      as_of: string | null;
      eligible: number;
      results: { stock: { isin: string; symbol: string }; score: number }[];
    };
  };
};
export function ReportJobs({ catalog }: { catalog: Catalog | null }) {
  const [version, setVersion] = useState(0),
    jobs = useMarket<{ items: ResearchJob[] }>("/jobs", version),
    reports = useMarket<{ items: ResearchReport[] }>("/reports", version);
  const [name, setName] = useState("My watchlist report"),
    [trigger, setTrigger] = useState("daily"),
    [time, setTime] = useState("18:00"),
    [algorithm, setAlgorithm] = useState("best"),
    [scope, setScope] = useState("watchlist"),
    [question, setQuestion] = useState(
      "Explain the shortlist, risks and relevant document evidence.",
    ),
    [includeAI, setIncludeAI] = useState(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    const timer = setInterval(() => setVersion((v) => v + 1), 5000);
    return () => clearInterval(timer);
  }, []);
  async function perform(work: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await work();
      setVersion((v) => v + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Heading eyebrow="PERSONAL AUTOMATION" title="Scheduled reports">
        Durable research jobs with run history, retries and per-user ownership.
      </Heading>
      {(error || jobs.error) && <Notice>{error || jobs.error}</Notice>}
      <section className="card panel">
        <h2>
          <CalendarClock size={20} /> Create a schedule
        </h2>
        <form
          className="platformForm"
          onSubmit={(e) => {
            e.preventDefault();
            void perform(async () => {
              await sendMarket("/jobs", {
                name,
                trigger,
                time_ist: time,
                algorithm,
                scope,
                question,
                include_ai: includeAI,
              });
            });
          }}
        >
          <div className="platformGrid">
            <label>
              Report name
              <input
                required
                maxLength={100}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              Trigger
              <select
                aria-label="Trigger"
                value={trigger}
                onChange={(e) => setTrigger(e.target.value)}
              >
                <option value="daily">Daily on weekdays (IST)</option>
                <option value="market_import">
                  After a market-data revision
                </option>
              </select>
            </label>
            {trigger === "daily" && (
              <label>
                Time (IST)
                <input
                  type="time"
                  required
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                />
              </label>
            )}
            <label>
              Algorithm
              <select
                aria-label="Algorithm"
                value={algorithm}
                onChange={(e) => setAlgorithm(e.target.value)}
              >
                <option value="best">Best Search</option>
                {catalog?.items.map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Universe
              <select
                aria-label="Universe"
                value={scope}
                onChange={(e) => setScope(e.target.value)}
              >
                <option value="watchlist">My watchlist</option>
                <option value="all">All NSE stocks</option>
              </select>
            </label>
          </div>
          <label>
            Research question
            <textarea
              rows={2}
              maxLength={2000}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
            />
          </label>
          <label className="documentSelect">
            <input
              type="checkbox"
              checked={includeAI}
              onChange={(e) => setIncludeAI(e.target.checked)}
            />{" "}
            Include AI synthesis (uses your daily AI quota)
          </label>
          <small>
            Schedules use your documents and saved stocks. The server must be
            running. Quantitative reports work without an AI key; no orders are
            placed.
          </small>
          <button className="primary" disabled={busy}>
            Create schedule
          </button>
        </form>
      </section>
      <section className="card panel">
        <h2>Your schedules</h2>
        {!jobs.data?.items.length && <p>No schedules yet.</p>}
        {jobs.data?.items.map((job) => (
          <article className="tokenRow" key={job.id}>
            <span>
              <b>{job.name}</b>
              <small>
                {job.enabled ? "Enabled" : "Paused"} ·{" "}
                {job.trigger === "daily"
                  ? `Next ${date(job.next_at)} IST`
                  : "On the next dataset revision"}{" "}
                · {job.config.algorithm}
              </small>
            </span>
            <div className="platformActions">
              <button
                disabled={busy}
                onClick={() =>
                  void perform(async () => {
                    await sendMarket("/jobs/" + job.id + "/run", {
                      request_id: crypto.randomUUID(),
                    });
                  })
                }
              >
                Run now
              </button>
              <button
                disabled={busy}
                onClick={() =>
                  void perform(async () => {
                    await sendMarket(
                      "/jobs/" + job.id,
                      { enabled: !job.enabled },
                      "PATCH",
                    );
                  })
                }
              >
                {job.enabled ? "Pause" : "Resume"}
              </button>
              <button
                disabled={busy}
                onClick={() =>
                  void perform(async () => {
                    await sendMarket("/jobs/" + job.id, {}, "DELETE");
                  })
                }
              >
                Delete schedule
              </button>
            </div>
          </article>
        ))}
      </section>
      <section className="card panel">
        <h2>Report history</h2>
        <p>
          Queued and interrupted jobs are persisted. Temporary provider failures
          retry up to three attempts.
        </p>
        {!reports.data?.items.length && (
          <p>No reports yet. Run a schedule to generate one.</p>
        )}
        {reports.data?.items.map((run) => (
          <details className="reportRun" key={run.id}>
            <summary>
              {run.name} · {run.state} · {date(run.created_at)}
            </summary>
            <small>{run.attempts} attempt(s)</small>
            {run.issue && <Notice>{run.issue}</Notice>}
            {run.report && (
              <>
                <p className="platformText">{run.report.answer}</p>
                <small>
                  Session: {run.report.scan.as_of || "No imported session"} ·{" "}
                  {run.report.scan.eligible} eligible stocks ·{" "}
                  {run.report.generated_with_ai
                    ? "AI synthesis"
                    : "Quantitative report"}
                </small>
                <div className="platformActions">
                  {run.report.scan.results.map((r) => (
                    <a key={r.stock.isin} href={"#stock/" + r.stock.isin}>
                      {r.stock.symbol} · {r.score.toFixed(1)}
                    </a>
                  ))}
                </div>
                <Sources items={run.report.sources} />
              </>
            )}
          </details>
        ))}
      </section>
    </>
  );
}
