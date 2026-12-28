import { useState } from "react";
import { Bookmark } from "lucide-react";
import { useAuth } from "../auth/Auth";
import { sendMarket, signed, type Stock } from "./api";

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
  const { user, signIn } = useAuth();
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
          if (!user) return signIn();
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
