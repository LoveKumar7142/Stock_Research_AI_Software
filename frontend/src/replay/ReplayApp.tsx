import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity as ActivityIcon,
  ArrowRight,
  BookOpenText,
  ChartColumnIncreasing,
  ChartNoAxesCombined,
  ChevronRight,
  CircleHelp,
  Database,
  FolderSearch,
  Home,
  Layers3,
  Menu,
  PanelLeftClose,
  Play,
  Search,
  Settings2,
  SlidersHorizontal,
  Wallet,
  X,
} from "lucide-react";
import { api } from "../http";
import { at, day } from "../format";
import {
  pages,
  type Action,
  type Candidate,
  type Desk,
  type Page,
} from "./contracts";
import { Empty, Notice } from "../ui";
import {
  Brief,
  FilterBar,
  Heading,
  Metrics,
  Shortlist,
} from "./ResearchWidgets";
import { Finder, Market, Research } from "./Research";
import {
  Activity,
  Automation,
  Performance,
  Portfolio,
  Sources,
} from "./Operations";

const icons = {
  Today: Home,
  "Stock Finder": FolderSearch,
  Research: BookOpenText,
  "Market Outlook": ChartNoAxesCombined,
  Portfolio: Wallet,
  Automation: SlidersHorizontal,
  Performance: ChartColumnIncreasing,
  Activity: ActivityIcon,
  "Data sources": Database,
};
const readPage = (): Page =>
  pages.find((p) => "#" + encodeURIComponent(p) === window.location.hash) ||
  "Today";
export function App() {
  const [s, setState] = useState<Desk | null>(null),
    [page, setPage] = useState<Page>(readPage),
    [failure, setFailure] = useState("");
  const [toast, setToast] = useState(""),
    [busy, setBusy] = useState(false),
    [query, setQuery] = useState(""),
    [mobile, setMobile] = useState(false),
    [symbol, setSymbol] = useState("");
  const search = useRef<HTMLInputElement>(null),
    latest = useRef(0),
    working = useRef(false);
  const reload = useCallback(async () => {
    const seq = ++latest.current;
    try {
      const value = await api<Desk>("/desk");
      if (seq === latest.current) {
        setState(value);
        setFailure("");
      }
    } catch (e) {
      if (seq === latest.current)
        setFailure((e as Error).message || "Could not reach the local API.");
    }
  }, []);
  useEffect(() => {
    void reload();
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible" && !working.current)
        void reload();
    }, 5000);
    const nav = () => {
      setPage(readPage());
      setMobile(false);
      window.scrollTo(0, 0);
    };
    const key = (e: KeyboardEvent) => {
      if (
        e.key === "/" &&
        !["INPUT", "TEXTAREA", "SELECT"].includes(
          (e.target as HTMLElement).tagName,
        )
      ) {
        e.preventDefault();
        search.current?.focus();
      }
      if (e.key === "Escape") {
        setMobile(false);
        setQuery("");
        search.current?.blur();
      }
    };
    window.addEventListener("hashchange", nav);
    window.addEventListener("keydown", key);
    return () => {
      clearInterval(t);
      window.removeEventListener("hashchange", nav);
      window.removeEventListener("keydown", key);
    };
  }, [reload]);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(""), 6500);
    return () => clearTimeout(id);
  }, [toast]);
  const go = (p: Page) => {
    window.location.hash = encodeURIComponent(p);
    setPage(p);
    setMobile(false);
    setQuery("");
  };
  const act: Action = async (
    path,
    body = {},
    method = "POST",
    success = "Saved.",
    revision,
  ) => {
    if (working.current) return false;
    working.current = true;
    setBusy(true);
    setToast("");
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        "X-Desk-Request": "paper",
        "Idempotency-Key": crypto.randomUUID(),
      };
      if (revision !== undefined) headers["If-Match"] = String(revision);
      await api(path, { method, headers, body: JSON.stringify(body) });
      await reload();
      setToast(success);
      return true;
    } catch (e) {
      setToast((e as Error).message);
      await reload();
      return false;
    } finally {
      working.current = false;
      setBusy(false);
    }
  };
  const list = s?.report.candidates ?? [],
    filtered = list.filter((c) =>
      (c.symbol + " " + c.name + " " + c.sector)
        .toLowerCase()
        .includes(query.toLowerCase()),
    );
  const pick = list.find((c) => c.symbol === symbol) ?? list[0];
  const openResearch = (c: Candidate) => {
    setSymbol(c.symbol);
    go("Research");
  };
  const tab = (p: Page) => {
    const Icon = icons[p];
    return (
      <button
        key={p}
        className={"navItem " + (page === p ? "active" : "")}
        aria-current={page === p ? "page" : undefined}
        onClick={() => go(p)}
      >
        <Icon size={18} />
        {p}
        {page === p && <ChevronRight size={14} className="navArrow" />}
      </button>
    );
  };
  return (
    <div className="frame">
      {mobile && (
        <button
          aria-label="Close navigation"
          className="scrim"
          onClick={() => setMobile(false)}
        />
      )}
      <aside className={"sidebar " + (mobile ? "mobileOpen" : "")}>
        <a className="brand" href="#Today">
          <img src="/mark.svg" alt="" />
          <span>Stock Intelligence</span>
        </a>
        <button
          className="mobileClose iconBtn"
          aria-label="Close navigation"
          onClick={() => setMobile(false)}
        >
          <PanelLeftClose size={18} />
        </button>
        <nav aria-label="Main navigation">
          <div className="navTitle">WORKSPACE</div>
          {pages.slice(0, 4).map(tab)}
          <div className="navTitle">PAPER ACCOUNT</div>
          {pages.slice(4, 8).map(tab)}
        </nav>
        <div className="sideBottom">
          {tab("Data sources")}
          <div className="account">
            <span className="avatar">
              <Layers3 size={17} />
            </span>
            <div>
              <b>Personal workspace</b>
              <small>Local paper account</small>
            </div>
          </div>
        </div>
      </aside>
      <div className="mainBody">
        <header className="topbar">
          <div className="crumb">
            <button
              className="iconBtn menu"
              aria-label="Open navigation"
              onClick={() => setMobile(true)}
            >
              <Menu size={21} />
            </button>
            <Layers3 size={16} />
            <span>Workspace</span>
            <ChevronRight size={13} />
            <strong>{page}</strong>
          </div>
          <div className="headTools">
            <div className="searchBox">
              <Search size={16} />
              <input
                aria-label="Search shortlist"
                ref={search}
                placeholder="Search shortlist"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <kbd>/</kbd>
              {query && (
                <div className="searchResults">
                  {filtered.length ? (
                    filtered.map((c) => (
                      <button key={c.symbol} onClick={() => openResearch(c)}>
                        <b>{c.symbol}</b> {c.name}
                      </button>
                    ))
                  ) : (
                    <span>No matching candidates.</span>
                  )}
                </div>
              )}
            </div>
            <span className="paperPill">
              <i /> Paper mode
            </span>
          </div>
        </header>
        <main>
          {failure && (
            <Notice>
              Backend unavailable. {failure}{" "}
              <button className="linkBtn" onClick={reload}>
                Retry
              </button>
            </Notice>
          )}
          {!s ? (
            <div className="card panel">
              {failure
                ? "Start the FastAPI backend to open the desk."
                : "Opening your research desk…"}
            </div>
          ) : (
            <>
              <div className="dateLine">
                <span className="replayDot" /> FICTIONAL REPLAY <b>·</b>{" "}
                {day(s.as_of)} <b>·</b> {at(s.as_of)} IST
              </div>
              {page === "Today" && (
                <>
                  <Heading
                    title="Your research desk"
                    detail="Screen the market, examine the evidence and manage paper trades."
                  >
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() =>
                        act(
                          "/research-runs",
                          {},
                          "POST",
                          "Research refreshed for the current replay bar.",
                        )
                      }
                    >
                      <Play size={15} fill="currentColor" /> Run research
                    </button>
                  </Heading>
                  <Metrics s={s} />
                  <FilterBar s={s} go={go} />
                  {s.report.cursor !== s.cursor && (
                    <Notice>
                      Replay has advanced since scan #{s.report.id}. Run
                      research to refresh the shortlist.
                    </Notice>
                  )}
                  <div className="researchGrid">
                    <Shortlist
                      report={s.report}
                      rows={list}
                      selected={pick?.symbol}
                      select={(c) => setSymbol(c.symbol)}
                    />
                    {pick ? (
                      <Brief pick={pick} open={() => openResearch(pick)} />
                    ) : (
                      <section className="card">
                        <Empty>
                          Adjust your active screen to view a research brief.
                        </Empty>
                      </section>
                    )}
                  </div>
                  <div className="deskBottom">
                    <CircleHelp size={15} />
                    <span>
                      Prices and evidence use a fictional dataset. All orders
                      settle in the paper account.
                    </span>
                    <button
                      className="linkBtn"
                      onClick={() => go("Data sources")}
                    >
                      Data sources <ArrowRight size={14} />
                    </button>
                  </div>
                </>
              )}
              {page === "Stock Finder" && (
                <Finder
                  s={s}
                  busy={busy}
                  action={act}
                  onSaved={() => go("Today")}
                />
              )}
              {page === "Research" && (
                <Research
                  key={symbol}
                  s={s}
                  symbol={symbol}
                  action={act}
                  busy={busy}
                />
              )}
              {page === "Market Outlook" && <Market s={s} />}
              {page === "Portfolio" && (
                <Portfolio s={s} action={act} busy={busy} />
              )}
              {page === "Automation" && (
                <Automation s={s} action={act} busy={busy} />
              )}
              {page === "Performance" && <Performance s={s} />}
              {page === "Activity" && <Activity s={s} />}
              {page === "Data sources" && (
                <Sources s={s} action={act} busy={busy} />
              )}
            </>
          )}
        </main>
        <footer>
          <span>
            <Settings2 size={13} /> Research Desk
          </span>
          <span>Personal workspace · Paper environment</span>
        </footer>
      </div>
      {toast && (
        <div role="status" className="toast">
          {toast}
          <button
            className="iconBtn"
            aria-label="Dismiss message"
            onClick={() => setToast("")}
          >
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
