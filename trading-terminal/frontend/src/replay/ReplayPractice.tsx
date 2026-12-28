import { useEffect, useMemo, useRef, useState } from "react";
import {
  CandlestickSeries,
  createChart,
  ColorType,
  type UTCTimestamp,
  type Time,
  type ISeriesApi,
} from "lightweight-charts";
import {
  advance,
  clock,
  ist,
  parseCandles,
  startReplay,
  type Candle,
  type Replay,
} from "./session";

const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" });
const hour = (time: number) => ist(time).slice(11, 16);

function ReplayChart({ bars }: { bars: Candle[] }) {
  const canvas = useRef<HTMLDivElement>(null);
  const series = useRef<ISeriesApi<"Candlestick">>(null);
  useEffect(() => {
    const element = canvas.current!;
    const style = getComputedStyle(element);
    const chart = createChart(element, {
      autoSize: true,
      height: 310,
      layout: {
        background: { type: ColorType.Solid, color: style.getPropertyValue("--surface").trim() },
        textColor: style.getPropertyValue("--text").trim(),
      },
      timeScale: {
        timeVisible: true,
        tickMarkFormatter: (time: Time) => hour(Number(time)),
      },
      localization: { timeFormatter: (time: Time) => hour(Number(time)) + " IST" },
    });
    series.current = chart.addSeries(CandlestickSeries);
    return () => chart.remove();
  }, []);
  useEffect(() => {
    series.current?.setData(bars.map((bar) => ({ ...bar, time: bar.time as UTCTimestamp })));
  }, [bars]);
  return <div className="chartCanvas" ref={canvas} aria-label="Revealed replay candles" />;
}

export function ReplayPractice() {
  const [candles, setCandles] = useState<Candle[]>([]);
  const [fileName, setFileName] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("09:15");
  const [replay, setReplay] = useState<Replay | null>(null);
  const [speed, setSpeed] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [quantity, setQuantity] = useState("1");
  const [error, setError] = useState("");
  const dates = useMemo(() => [...new Set(candles.map((bar) => ist(bar.time).slice(0, 10)))], [candles]);
  const day = useMemo(
    () => candles.filter((bar) => ist(bar.time).slice(0, 10) === date),
    [candles, date],
  );
  const visible = useMemo(() => day.slice(0, replay?.cursor ?? 0), [day, replay?.cursor]);
  const next = replay ? day[replay.cursor] : undefined;
  const last = visible.at(-1);

  useEffect(() => {
    if (!playing || !next) return;
    const timer = window.setTimeout(() => {
      setReplay((current) => current && advance(current, day));
    }, 1000 / speed);
    return () => window.clearTimeout(timer);
  }, [playing, next, speed, day]);

  function queue(side: "Buy" | "Sell") {
    const units = Number(quantity);
    if (!Number.isInteger(units) || units < 1 || units > 100000) {
      setError("Enter a whole quantity between 1 and 100,000.");
      return;
    }
    if (side === "Sell" && units > (replay?.quantity ?? 0)) {
      setError("You can only sell units you hold.");
      return;
    }
    setError("");
    setReplay((current) =>
      current && !current.order && current.cursor < day.length
        ? { ...current, order: { side, quantity: units } }
        : current,
    );
  }

  return (
    <>
      <div className="pageHead">
        <div>
          <small>PAPER PRACTICE</small>
          <h1>Market replay</h1>
        </div>
      </div>
      <section className="panel">
        <p>
          Upload one instrument’s 1-minute candles. Replay uses a separate ₹1,00,000 practice balance and
          ends when you leave this page.
        </p>
        <label>
          Candle CSV
          <input
            type="file"
            accept=".csv,text/csv"
            disabled={!!replay}
            onChange={async (event) => {
              const file = event.currentTarget.files?.[0];
              if (!file) return;
              setError("");
              try {
                if (file.size > 2 * 1024 * 1024) throw Error("Choose a CSV up to 2 MB.");
                const rows = parseCandles(await file.text());
                const today = ist(Date.now() / 1000).slice(0, 10);
                setCandles(rows);
                setFileName(file.name);
                setDate(
                  rows.some((bar) => ist(bar.time).startsWith(today))
                    ? today
                    : ist(rows.at(-1)!.time).slice(0, 10),
                );
              } catch (error) {
                setError((error as Error).message);
              }
            }}
          />
        </label>
        <details>
          <summary>CSV format</summary>
          <p>Use candle opening timestamps. Timestamps without an offset are treated as IST.</p>
          <pre>
            timestamp,open,high,low,close,volume{"\n"}2026-12-24 09:15,100,102,99,101,250{"\n"}2026-12-24
            09:16,101,103,100,102,320
          </pre>
        </details>
        <div className="actions">
          <label>
            Session date (IST)
            <select
              value={date}
              disabled={!!replay || !dates.length}
              onChange={(event) => setDate(event.target.value)}
            >
              {!dates.length && <option value="">Upload candles first</option>}
              {dates.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
          <label>
            Start time (IST)
            <input
              type="time"
              min="09:15"
              max="15:29"
              value={time}
              disabled={!!replay}
              onChange={(event) => setTime(event.target.value)}
            />
          </label>
          {!replay && (
            <button
              className="primary"
              disabled={!date}
              onClick={() => {
                try {
                  if (time < "09:15" || time > "15:29")
                    throw Error("Choose a start time from 09:15 through 15:29 IST.");
                  setError("");
                  setReplay(startReplay(day, clock(date, time)));
                } catch (error) {
                  setError((error as Error).message);
                }
              }}
            >
              Load replay
            </button>
          )}
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </section>
      {replay && (
        <>
          <section className="panel">
            <h2>{fileName}</h2>
            <div className="actions">
              <button className="primary" disabled={!next} onClick={() => setPlaying(!playing)}>
                {playing && next ? "Pause" : "Play"}
              </button>
              <button disabled={!next || playing} onClick={() => setReplay(advance(replay, day))}>
                Next candle
              </button>
              <label>
                Playback speed
                <select value={speed} onChange={(event) => setSpeed(Number(event.target.value))}>
                  {[1, 5, 10].map((rate) => (
                    <option key={rate} value={rate}>
                      {rate}×
                    </option>
                  ))}
                </select>
              </label>
              <button
                onClick={() => {
                  setPlaying(false);
                  setReplay(null);
                  setError("");
                }}
              >
                End replay
              </button>
            </div>
            <p role="status">
              {next ? "Next candle: " + hour(next.time) + " IST" : "End of uploaded session"}
              {last && " · Last close: " + money.format(last.close)}
            </p>
            <ReplayChart bars={visible} />
            <small>At 1×, playback reveals one minute of market data per second.</small>
          </section>
          <section className="panel">
            <h2>Replay orders</h2>
            <p>
              Cash <strong>{money.format(replay.cash / 100)}</strong> · Units held{" "}
              <strong>{replay.quantity}</strong>
              {last && (
                <>
                  {" "}
                  · Account value{" "}
                  <strong>{money.format(replay.cash / 100 + last.close * replay.quantity)}</strong>
                </>
              )}
            </p>
            <p>
              Market orders fill at the next available candle’s open. Practice uses units, with no fees
              or short selling.
            </p>
            <div className="actions">
              <label>
                Units
                <input
                  type="number"
                  min={1}
                  max={100000}
                  value={quantity}
                  onChange={(event) => setQuantity(event.target.value)}
                />
              </label>
              <button
                className="primary"
                disabled={!next || !!replay.order}
                onClick={() => queue("Buy")}
              >
                Buy
              </button>
              <button
                disabled={!next || !!replay.order || !replay.quantity}
                onClick={() => queue("Sell")}
              >
                Sell
              </button>
            </div>
            {replay.order && (
              <p role="status">
                Pending: {replay.order.side} {replay.order.quantity} units{" "}
                <button onClick={() => setReplay((current) => current && { ...current, order: null })}>
                  Cancel
                </button>
              </p>
            )}
            {!!replay.fills.length && (
              <div className="tableWrap">
                <table>
                  <thead>
                    <tr>
                      <th>Time (IST)</th>
                      <th>Side</th>
                      <th>Units</th>
                      <th>Result</th>
                    </tr>
                  </thead>
                  <tbody>
                    {replay.fills.map((fill) => (
                      <tr key={fill.time}>
                        <td>{hour(fill.time)}</td>
                        <td>{fill.side}</td>
                        <td>{fill.quantity}</td>
                        <td>{fill.issue ?? money.format(fill.price)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </>
  );
}
