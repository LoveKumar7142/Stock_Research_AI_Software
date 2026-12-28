import type { Instrument } from "./models";

export const format = (n: unknown) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(n || 0));
export const when = (n: unknown) =>
  new Date(Number(n)).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
export const pct = (i: Instrument) =>
  Number(i.prev) ? (100 * (Number(i.price) - Number(i.prev))) / Number(i.prev) : 0;
export const sign = (n: number) => (n >= 0 ? "+" : "") + n.toFixed(2);
