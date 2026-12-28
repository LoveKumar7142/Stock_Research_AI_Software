export type Candle = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};
type Side = "Buy" | "Sell";
export type Order = { side: Side; quantity: number };
export type Fill = Order & { time: number; price: number; issue?: string };
export type Replay = {
  cursor: number;
  cash: number;
  quantity: number;
  order: Order | null;
  fills: Fill[];
};

export const clock = (date: string, time: string) => Date.parse(date + "T" + time + ":00+05:30") / 1000;
export const ist = (time: number) => new Date((time + 19800) * 1000).toISOString();

export function parseCandles(csv: string) {
  const lines = csv
    .replace(/^\uFEFF/, "")
    .trim()
    .split(/\r?\n/)
    .filter((line) => line.trim());
  const fields = (line: string) =>
    line.split(",").map((cell) => cell.trim().replace(/^"([^"]*)"$/, "$1"));
  const header = fields(lines.shift() ?? "").map((cell) => cell.toLowerCase());
  const columns = ["timestamp", "open", "high", "low", "close", "volume"].map((key) =>
    header.indexOf(key),
  );
  if (columns.some((column) => column < 0) || lines.length < 2 || lines.length > 12000) {
    throw Error("Use a CSV with timestamp, open, high, low, close, volume and 2–12,000 candles.");
  }
  const rows = lines
    .map((line, index): Candle => {
      const cells = fields(line);
      const [stamp, ...values] = columns.map((column) => cells[column]);
      const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::00)?(Z|[+-]\d{2}:\d{2})?$/.exec(
        stamp ?? "",
      );
      const time = match
        ? Date.parse(match[1] + "T" + match[2] + ":00" + (match[3] || "+05:30")) / 1000
        : NaN;
      const [open, high, low, close, volume] = values.map(Number);
      if (
        !match ||
        !Number.isFinite(time) ||
        new Date(match[1] + "T00:00:00Z").toISOString().slice(0, 10) !== match[1] ||
        !values
          .slice(0, 4)
          .every(
            (value) =>
              /^\d+(?:\.\d{1,2})?$/.test(value ?? "") &&
              Number(value) >= 0.01 &&
              Number(value) <= 10000000,
          ) ||
        low > Math.min(open, close) ||
        high < Math.max(open, close) ||
        !values[4] ||
        !Number.isSafeInteger(volume) ||
        volume < 0
      ) {
        throw Error("Invalid timestamp, OHLC price, or volume on CSV row " + (index + 2) + ".");
      }
      const timeOfDay = ist(time).slice(11, 16);
      if (timeOfDay < "09:15" || timeOfDay >= "15:30") {
        throw Error(
          "CSV row " + (index + 2) + " is outside 09:15–15:30 IST. Use candle opening timestamps.",
        );
      }
      return { time, open, high, low, close, volume };
    })
    .sort((left, right) => left.time - right.time);
  if (rows.some((row, index) => index > 0 && row.time === rows[index - 1].time)) {
    throw Error("The CSV contains duplicate timestamps. Use one instrument per file.");
  }
  return rows;
}

export function startReplay(candles: Candle[], time: number): Replay {
  const cursor = candles.findIndex((bar) => bar.time >= time);
  if (cursor < 0) throw Error("No candles are available at or after that start time.");
  return { cursor, cash: 10000000, quantity: 0, order: null, fills: [] };
}

export function advance(replay: Replay, candles: Candle[]): Replay {
  const next = candles[replay.cursor];
  if (!next) return replay;
  const after = { ...replay, cursor: replay.cursor + 1, order: null };
  const order = replay.order;
  if (!order) return after;
  const cost = Math.round(next.open * 100) * order.quantity;
  const issue =
    order.side === "Buy" && cost > replay.cash
      ? "Insufficient cash at the next open"
      : order.side === "Sell" && order.quantity > replay.quantity
        ? "Insufficient units"
        : undefined;
  return {
    ...after,
    cash: issue ? replay.cash : replay.cash + (order.side === "Buy" ? -cost : cost),
    quantity: issue
      ? replay.quantity
      : replay.quantity + (order.side === "Buy" ? order.quantity : -order.quantity),
    fills: [{ ...order, time: next.time, price: next.open, issue }, ...replay.fills],
  };
}
