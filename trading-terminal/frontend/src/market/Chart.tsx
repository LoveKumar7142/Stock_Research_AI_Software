import { useEffect, useRef, useState } from "react";
import {
  createChart,
  CandlestickSeries,
  LineSeries,
  HistogramSeries,
  ColorType,
  type UTCTimestamp,
} from "lightweight-charts";
import { useData } from "../desk/api";
import { Load } from "../desk/ui";
import { type Row, type Instrument } from "../desk/models";
export function Chart({ i }: { i: Instrument }) {
  const [tf, setTf] = useState(1),
    [kind, K] = useState("Candles"),
    [ind, I] = useState("SMA");
  const ref = useRef<HTMLDivElement>(null),
    wrap = useRef<HTMLDivElement>(null);
  const [ohlc, O] = useState("");
  const { data, error } = useData<Row[]>("candles/" + encodeURIComponent(i.id) + "?minutes=" + tf);
  const previous = useRef<{ key: string; range: any } | null>(null);
  useEffect(() => {
    if (!data?.length || !ref.current) return;
    const el = ref.current,
      bg = getComputedStyle(el).getPropertyValue("--surface").trim() || "white",
      ink = getComputedStyle(el).getPropertyValue("--text").trim() || "#15313c";
    const chart = createChart(el, {
      autoSize: true,
      height: 310,
      layout: {
        background: { type: ColorType.Solid, color: bg },
        textColor: ink,
        attributionLogo: true,
      },
      grid: { vertLines: { color: "#8798a21c" }, horzLines: { color: "#8798a230" } },
      timeScale: { timeVisible: tf < 1440, secondsVisible: false },
      localization: { locale: "en-IN" },
    });
    const src: (Row & { time: UTCTimestamp })[] = data.map((b) => ({
      ...b,
      time: b.time as UTCTimestamp,
    }));
    if (kind === "Candles") {
      const s = chart.addSeries(CandlestickSeries, {
        upColor: "#168b6b",
        downColor: "#c95256",
        borderVisible: false,
        wickUpColor: "#168b6b",
        wickDownColor: "#c95256",
      });
      s.setData(src as any);
    } else
      chart
        .addSeries(LineSeries, { color: "#3b7efa", lineWidth: 2 })
        .setData(src.map((b) => ({ time: b.time, value: Number(b.close) })));
    const vol = chart.addSeries(
      HistogramSeries,
      { priceScaleId: "volume", priceFormat: { type: "volume" } },
      1,
    );
    vol.setData(
      src.map((b) => ({
        time: b.time,
        value: b.volume,
        color: b.close >= b.open ? "#56b49b" : "#dd8989",
      })),
    );
    chart.panes()[1]?.setStretchFactor(0.24);
    const series = chart.addSeries(
      LineSeries,
      { color: "#bc8c43", lineWidth: 1, priceLineVisible: false, lastValueVisible: false },
      ["RSI", "MACD"].includes(ind) ? 2 : 0,
    );
    const vals: { time: UTCTimestamp; value: number }[] = [];
    let ema = src[0].close,
      e12 = ema,
      e26 = ema,
      up = 0,
      down = 0,
      pv = 0,
      v = 0,
      lastDay = "";
    src.forEach((b, n) => {
      const p = Number(b.close),
        delta = n ? p - Number(src[n - 1].close) : 0;
      ema += (2 / 21) * (p - ema);
      e12 += (2 / 13) * (p - e12);
      e26 += (2 / 27) * (p - e26);
      up = n <= 14 ? up + Math.max(delta, 0) / 14 : (13 * up + Math.max(delta, 0)) / 14;
      down = n <= 14 ? down + Math.max(-delta, 0) / 14 : (13 * down + Math.max(-delta, 0)) / 14;
      const d = new Date((Number(b.time) + 19800) * 1000).toISOString().slice(0, 10);
      if (d !== lastDay) {
        pv = 0;
        v = 0;
        lastDay = d;
      }
      pv += ((b.high + b.low + p) / 3) * b.volume;
      v += b.volume;
      if (ind === "None" || (ind === "SMA" && n < 19) || (ind === "RSI" && n < 14)) return;
      const value =
        ind === "SMA"
          ? src.slice(n - 19, n + 1).reduce((s, x) => s + x.close, 0) / 20
          : ind === "EMA"
            ? ema
            : ind === "VWAP"
              ? pv / (v || 1)
              : ind === "RSI"
                ? down === 0
                  ? up === 0
                    ? 50
                    : 100
                  : 100 - 100 / (1 + up / down)
                : e12 - e26;
      vals.push({ time: b.time, value });
    });
    series.setData(vals);
    const info = (b: Row) => "O " + b.open + "   H " + b.high + "   L " + b.low + "   C " + b.close;
    O(info(src.at(-1)!));
    chart.subscribeCrosshairMove((p) => {
      const b = src.find((x) => x.time === p.time);
      if (b) O(info(b));
    });
    const key = i.id + ":" + tf;
    const range = previous.current;
    if (range?.key === key && range.range) chart.timeScale().setVisibleLogicalRange(range.range);
    else chart.timeScale().fitContent();
    return () => {
      previous.current = { key, range: chart.timeScale().getVisibleLogicalRange() };
      chart.remove();
    };
  }, [data, tf, kind, ind, i.id]);
  return (
    <section ref={wrap} className="chartWrap">
      <div className="actions">
        <label>
          Interval
          <select aria-label="Interval" value={tf} onChange={(e) => setTf(+e.target.value)}>
            {[1, 3, 5, 15, 30, 60, 1440].map((n) => (
              <option key={n} value={n}>
                {n === 1440 ? "1 day" : n === 60 ? "1 hour" : n + " min"}
              </option>
            ))}
          </select>
        </label>
        <label>
          Chart
          <select value={kind} onChange={(e) => K(e.target.value)}>
            <option>Candles</option>
            <option>Line</option>
          </select>
        </label>
        <label>
          Indicator
          <select value={ind} onChange={(e) => I(e.target.value)}>
            {["None", "SMA", "EMA", "RSI", "VWAP", "MACD"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <button
          onClick={() => {
            if (document.fullscreenElement) void document.exitFullscreen();
            else void wrap.current?.requestFullscreen();
          }}
        >
          Full screen
        </button>
      </div>
      <small>{ohlc}</small>
      {!data && <Load error={error} />}
      <div ref={ref} className="chartCanvas" />
      <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">
        Charts by TradingView
      </a>
    </section>
  );
}
