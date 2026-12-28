import { ArrowUpRight, CandlestickChart, RotateCcw } from "lucide-react";
import { PageHeading } from "../ui";

export function PaperTrading({
  terminalUrl,
  replayAvailable,
}: {
  terminalUrl: string;
  replayAvailable?: boolean;
}) {
  return (
    <>
      <PageHeading title="Paper trading">
        Practice placing orders and reviewing trades with virtual funds.
      </PageHeading>
      <div className="paperTradingGrid">
        <section
          className="card panel workspaceEntry"
          aria-labelledby="paper-replay"
        >
          <RotateCcw size={22} aria-hidden="true" />
          <h2 id="paper-replay">Paper replay</h2>
          <p>
            Work through a simulated market session in your own practice
            account.
          </p>
          {replayAvailable === undefined ? (
            <small role="status">Checking replay availability…</small>
          ) : replayAvailable ? (
            <a className="primary" href="/?workspace=replay">
              Open paper replay <ArrowUpRight size={16} aria-hidden="true" />
            </a>
          ) : (
            <small>Paper replay is unavailable on this site.</small>
          )}
        </section>
        <section
          className="card panel workspaceEntry"
          aria-labelledby="delta-desk"
        >
          <CandlestickChart size={22} aria-hidden="true" />
          <h2 id="delta-desk">Delta Desk</h2>
          <p>
            Practice futures and options trading with the simulated order book.
          </p>
          {terminalUrl ? (
            <a className="secondary" href={terminalUrl}>
              Open Delta Desk <ArrowUpRight size={16} aria-hidden="true" />
            </a>
          ) : (
            <small>The F&amp;O terminal is unavailable on this site.</small>
          )}
        </section>
      </div>
    </>
  );
}
