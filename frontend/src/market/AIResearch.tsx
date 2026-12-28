import { useEffect, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import {
  readMarket,
  sendMarket,
  sharePrice,
  useMarket,
  type Stock,
  type StockList,
} from "./api";
import { Notice, PageHeading } from "../ui";

const modes = [
  [
    "explain",
    "Explain a stock",
    "Is stock ke strengths, risks aur indicators simple Hinglish mein samjhao.",
  ],
  [
    "finder",
    "AI Stock Finder",
    "Kam volatility aur strong momentum wale stocks dikhao.",
  ],
  [
    "compare",
    "Compare stocks",
    "In stocks ke momentum, volume aur risk ko compare karo.",
  ],
  [
    "briefing",
    "Watchlist briefing",
    "Latest session mein meri watchlist mein kya badla?",
  ],
  [
    "news",
    "News & results reader",
    "Evidence ke saath key developments, numbers aur concerns samjhao.",
  ],
  [
    "coach",
    "Paper-trade coach",
    "Mere paper trades review karo aur evidence-based observations do.",
  ],
] as const;
type Mode = (typeof modes)[number][0];
type Turn = { role: "user" | "assistant"; content: string };
type Reply = {
  answer: string;
  model: string;
  generated_at: string;
  evidence: {
    as_of?: string;
    results?: { stock: Stock; score: number }[];
    plan?: {
      algorithms: string[];
      minimum: number | null;
      maximum: number | null;
      scope: string;
      unsupported: string[];
    };
  };
};

export function AIResearch({ initialIsin = "" }: { initialIsin?: string }) {
  const [mode, setMode] = useState<Mode>("explain");
  const [question, setQuestion] = useState<string>(modes[0][2]);
  const [selected, setSelected] = useState<Stock[]>([]);
  const [query, setQuery] = useState("");
  const search = useMarket<StockList>(
    "/stocks?size=8&q=" + encodeURIComponent(query),
  );
  const config = useMarket<{ configured: boolean; model: string }>(
    "/ai/status",
  );
  const [document, setDocument] = useState("");
  const [name, setName] = useState("");
  const [history, setHistory] = useState<Turn[]>([]);
  const [reply, setReply] = useState<Reply | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (!initialIsin) return;
    const controller = new AbortController();
    readMarket<{ stock: Stock }>(
      "/stocks/" + encodeURIComponent(initialIsin),
      controller.signal,
    )
      .then((x) => setSelected([x.stock]))
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [initialIsin]);
  const clearAnswer = () => {
    setReply(null);
    setHistory([]);
    setError("");
  };
  const needsStock =
    mode === "explain" ||
    mode === "compare" ||
    (mode === "news" && !document.trim());
  const validSelection =
    !needsStock ||
    (mode === "compare" ? selected.length >= 2 : selected.length === 1);
  async function ask() {
    setBusy(true);
    setError("");
    request.current = new AbortController();
    try {
      const answer = await sendMarket<Reply>(
        "/ai/research",
        {
          mode,
          question,
          isins: selected.map((s) => s.isin),
          document,
          document_name: name || "Pasted owner text",
          history: history.slice(-8),
        },
        "POST",
        request.current.signal,
      );
      setReply(answer);
      setHistory((h) =>
        [
          ...h,
          { role: "user", content: question } as Turn,
          { role: "assistant", content: answer.answer.slice(0, 12000) } as Turn,
        ].slice(-8),
      );
    } catch (e) {
      if (!request.current.signal.aborted) setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="aiResearch">
      <PageHeading
        title="Your research assistant"
        eyebrow={
          <>
            <Sparkles size={15} /> AI RESEARCH
          </>
        }
        actions={
          <>
            <span className="eodTag">
              {config.data?.model || "Checking AI…"}
            </span>
          </>
        }
      >
        Ask in Hindi, Hinglish or English. Answers use your market data and
        supplied evidence.
      </PageHeading>
      {config.error && <Notice>{config.error}</Notice>}
      {config.data && !config.data.configured && (
        <Notice>
          Configure a private research AI provider in backend/.env and restart
          the server.
        </Notice>
      )}
      <section className="card panel aiControls">
        <div className="aiModes" role="group" aria-label="Research task">
          {modes.map(([key, title, prompt]) => (
            <button
              key={key}
              disabled={busy}
              className={mode === key ? "primary" : "secondary"}
              aria-pressed={mode === key}
              onClick={() => {
                setMode(key);
                setQuestion(prompt);
                setDocument("");
                setName("");
                clearAnswer();
              }}
            >
              {title}
            </button>
          ))}
        </div>
        {(mode === "explain" || mode === "compare" || mode === "news") && (
          <>
            <label>
              Find stocks
              <input
                disabled={busy}
                value={query}
                placeholder="Search company, symbol or ISIN"
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            <div className="aiStockChoices">
              {selected.map((stock) => (
                <button
                  key={stock.isin}
                  disabled={busy}
                  onClick={() => {
                    setSelected((s) => s.filter((x) => x.isin !== stock.isin));
                    clearAnswer();
                  }}
                >
                  {stock.symbol} ×
                </button>
              ))}
            </div>
            {search.error && <Notice>{search.error}</Notice>}
            <div className="aiStockChoices">
              {search.data?.items
                .filter((s) => !selected.some((x) => x.isin === s.isin))
                .map((s) => (
                  <button
                    key={s.isin}
                    disabled={
                      busy || selected.length >= (mode === "compare" ? 3 : 1)
                    }
                    onClick={() => {
                      setSelected((old) => [...old, s]);
                      clearAnswer();
                    }}
                  >
                    {s.symbol} · {s.name}
                  </button>
                ))}
            </div>
            <small>
              {mode === "compare"
                ? "Choose 2–3 stocks."
                : "Choose one stock. Results text can be reviewed without a stock selection."}
            </small>
          </>
        )}
        {(mode === "news" || mode === "coach") && (
          <>
            <label>
              {mode === "coach"
                ? "Upload paper terminal trade export (.csv)"
                : "Upload results or announcement text (.txt, .csv)"}
              <input
                type="file"
                accept={mode === "coach" ? ".csv" : ".txt,.csv"}
                disabled={busy}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    if (file.size > 240000)
                      throw new Error(
                        "File is too large. Use up to 60,000 text characters.",
                      );
                    const text = await file.text();
                    if (text.length > 60000)
                      throw new Error("Use up to 60,000 characters.");
                    setDocument(text);
                    setName(file.name);
                    clearAnswer();
                  } catch (err) {
                    setError((err as Error).message);
                  }
                }}
              />
            </label>
            <label>
              {mode === "coach"
                ? "Trade CSV"
                : "Or paste results / announcement text"}
              <textarea
                rows={5}
                maxLength={60000}
                disabled={busy}
                value={document}
                onChange={(e) => {
                  setDocument(e.target.value);
                  setName("");
                  clearAnswer();
                }}
              />
            </label>
            <small>
              {document.length.toLocaleString()} / 60,000 characters.{" "}
              {mode === "coach"
                ? "Export trades from the F&O paper terminal; include strategy rules in your question for a rule review."
                : "Without supplied text, company news requires the backend Upstox market token. PDF: paste the relevant text."}
            </small>
          </>
        )}
        <label>
          Your question
          <textarea
            aria-label="Your question"
            rows={3}
            maxLength={2000}
            disabled={busy}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
          />
        </label>
        <small>
          Selected evidence and up to four prior exchanges are sent to OpenAI
          when you click Ask AI.
        </small>
        <div className="aiModes">
          <button
            className="primary"
            disabled={
              busy ||
              !config.data?.configured ||
              !question.trim() ||
              !validSelection ||
              (mode === "coach" && !document.trim())
            }
            onClick={() => void ask()}
          >
            {busy ? "Researching…" : reply ? "Ask follow-up" : "Ask AI"}
          </button>
          <button disabled={busy} onClick={clearAnswer}>
            Clear conversation
          </button>
        </div>
      </section>
      {error && <Notice>{error}</Notice>}
      {reply && (
        <section className="card panel aiAnswer" aria-live="polite">
          <div className="miniLabel">
            {reply.model} · {new Date(reply.generated_at).toLocaleString()}
          </div>
          <div className="aiAnswerText">{reply.answer}</div>
          {reply.evidence.plan && (
            <div>
              <h3>Applied search</h3>
              <p>
                {reply.evidence.plan.algorithms.join(" + ")} ·{" "}
                {reply.evidence.plan.scope} · ₹
                {reply.evidence.plan.minimum ?? 0} to{" "}
                {reply.evidence.plan.maximum == null
                  ? "no upper limit"
                  : "₹" + reply.evidence.plan.maximum}
              </p>
              {!!reply.evidence.plan.unsupported.length && (
                <Notice>
                  Unavailable criteria:{" "}
                  {reply.evidence.plan.unsupported.join(", ")}
                </Notice>
              )}
            </div>
          )}
          {reply.evidence.results?.map((r) => (
            <div className="rowBetween" key={r.stock.isin}>
              <a href={"#stock/" + r.stock.isin}>{r.stock.symbol}</a>
              <span>
                {sharePrice(r.stock.close)} · Rank score {r.score.toFixed(2)}
              </span>
            </div>
          ))}
          <details>
            <summary>View supplied evidence</summary>
            <pre>{JSON.stringify(reply.evidence, null, 2)}</pre>
          </details>
        </section>
      )}
    </div>
  );
}
