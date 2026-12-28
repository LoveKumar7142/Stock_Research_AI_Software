import { type ReactNode } from "react";
import { ArrowUpRight, ChevronRight, FileText, ListFilter } from "lucide-react";
import { at, day, money, pct, rupees } from "../format";
import { type Candidate, type Desk, type Page, type Report } from "./contracts";
import { Chart, Empty } from "../ui";

export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: string;
}) {
  return (
    <span className={"badge " + tone}>
      <i aria-hidden="true" />
      {children}
    </span>
  );
}
export const tone = (state: string) =>
  state === "Eligible" || state === "Filled"
    ? "green"
    : state === "Rejected" || state === "Cancelled"
      ? "red"
      : "amber";

export function Heading({
  title,
  detail,
  children,
}: {
  title: string;
  detail: string;
  children?: ReactNode;
}) {
  return (
    <div className="heading">
      <div>
        <h1>{title}</h1>
        <p>{detail}</p>
      </div>
      <div className="actions">{children}</div>
    </div>
  );
}

export function FilterBar({ s, go }: { s: Desk; go: (p: Page) => void }) {
  const p = s.profile;
  return (
    <div className="filterBar">
      <span className="filterIcon">
        <ListFilter size={17} />
      </span>
      <strong>Active screen</strong>
      <span>{p.horizon}</span>
      <span>
        {rupees(p.min_price)} – {rupees(p.max_price)}
      </span>
      <span>{p.sector}</span>
      <button className="linkBtn" onClick={() => go("Stock Finder")}>
        Edit filters <ChevronRight size={14} />
      </button>
    </div>
  );
}
export function Metrics({ s }: { s: Desk }) {
  const o = s.outlook,
    p = s.portfolio;
  return (
    <div className="metrics">
      <div className="metric">
        <span>Market breadth</span>
        <strong>{o.bias}</strong>
        <div className="breadth">
          <i style={{ width: (o.advances / o.universe) * 100 + "%" }} />
        </div>
        <small>
          {o.advances} advancing · {o.declines} declining
        </small>
      </div>
      <div className="metric">
        <span>Replay basket</span>
        <strong className={o.change >= 0 ? "positive" : "negative"}>
          {pct(o.change)}
        </strong>
        <Chart
          values={o.history}
          color={o.change >= 0 ? "#0c876b" : "#c04c48"}
          label="Replay basket change"
        />
        <small>Equal-weight · since prior close</small>
      </div>
      <div className="metric">
        <span>Paper equity</span>
        <strong>{money(p.equity)}</strong>
        <small>{money(p.cash)} available</small>
      </div>
      <div className="metric">
        <span>Paper automation</span>
        <strong className="withDot">
          <i className={s.automation.enabled ? "on" : "off"} />
          {s.automation.enabled ? "Running" : "Paused"}
        </strong>
        <small>
          {s.automation.halted
            ? "New entries halted"
            : p.positions.length + " open positions"}
        </small>
      </div>
    </div>
  );
}
export function Shortlist({
  report,
  rows,
  selected,
  select,
}: {
  report: Report;
  rows: Candidate[];
  selected?: string;
  select: (c: Candidate) => void;
}) {
  return (
    <section className="card shortlist">
      <div className="cardHead">
        <div className="kicker">
          <span className="blueLine" /> STOCK SCREENER
        </div>
        <h2>Ranked shortlist</h2>
        <p>
          {report.matched} matches from {report.screened} replay equities
        </p>
      </div>
      {rows.length ? (
        <div className="tableWrap">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Company</th>
                <th>Price</th>
                <th>Trend</th>
                <th>Research</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr
                  key={c.symbol}
                  className={selected === c.symbol ? "selected" : ""}
                  onClick={() => select(c)}
                >
                  <td className="rank">{String(c.rank).padStart(2, "0")}</td>
                  <td>
                    <button
                      className="tickerBtn"
                      aria-pressed={selected === c.symbol}
                      onClick={(e) => {
                        e.stopPropagation();
                        select(c);
                      }}
                    >
                      {c.symbol}
                      <span>{c.name}</span>
                    </button>
                  </td>
                  <td className="number">
                    {money(c.price)}
                    <small className={c.change >= 0 ? "positive" : "negative"}>
                      {pct(c.change)}
                    </small>
                  </td>
                  <td className="trendCell">
                    <Chart
                      values={c.history}
                      color={c.momentum >= 0 ? "#0b856b" : "#ba5555"}
                      label={c.symbol + " trend"}
                    />
                  </td>
                  <td>
                    <Badge tone={tone(c.status)}>{c.status}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty>No candidates match these filters.</Empty>
      )}
      <div className="cardFoot">
        <FileText size={14} /> Scan #{report.id} <span>·</span>{" "}
        {day(report.as_of)}, {at(report.as_of)} IST
      </div>
    </section>
  );
}
export function Brief({ pick, open }: { pick: Candidate; open: () => void }) {
  return (
    <aside className="card brief">
      <div className="kicker">
        <FileText size={14} /> RESEARCH BRIEF
      </div>
      <div className="briefIdentity">
        <span className="monogram">{pick.symbol.slice(0, 2)}</span>
        <div>
          <h2>{pick.name}</h2>
          <small>
            {pick.symbol} <span>·</span> {pick.sector}
          </small>
        </div>
      </div>
      <Badge tone={tone(pick.status)}>{pick.status}</Badge>
      <div className="briefPrice">
        {money(pick.price)}{" "}
        <small className={pick.change >= 0 ? "positive" : "negative"}>
          {pct(pick.change)}
        </small>
      </div>
      <Chart
        values={pick.history}
        area
        label={pick.symbol + " replay price history"}
      />
      <h3>Research verdict</h3>
      <p>{pick.reason}</p>
      <div className="twoValues">
        <div>
          <small>Target scenario</small>
          <strong>{money(pick.target)}</strong>
        </div>
        <div>
          <small>Planned stop</small>
          <strong>{money(pick.stop)}</strong>
        </div>
      </div>
      <button className="secondary full" onClick={open}>
        Open research brief <ArrowUpRight size={16} />
      </button>
    </aside>
  );
}
