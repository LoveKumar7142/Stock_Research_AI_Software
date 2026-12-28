import { useState } from "react";
import { Link } from "react-router-dom";
import { useDispatch } from "react-redux";
import { useDesk } from "../desk/context";
import { useData } from "../desk/api";
import { when } from "../desk/format";
import { theme } from "../desk/state";
import { Load } from "../desk/ui";
import { TradeTable } from "../trading/Books";
import { FormSettings } from "./FormSettings";
import { Profile, Reset } from "./AccountControls";
import { Calculator } from "./Calculator";
import { Reports, Notes } from "./Reporting";

export function Settings() {
  const { data, error } = useData("settings"),
    { session, online, logout } = useDesk(),
    dispatch = useDispatch(),
    [section, S] = useState("My profile");
  if (!data) return <Load error={error} />;
  return (
    <>
      <div className="pageHead">
        <div>
          <small>PERSONAL WORKSPACE</small>
          <h1>More</h1>
        </div>
      </div>
      <div className="settingsGrid">
        <nav className="panel settingMenu">
          {[
            "My profile",
            "Broker configuration",
            "Paper trading",
            "Risk management",
            "Brokerage calculator",
            "Trading reports",
            "Contract note import",
            "Trade history",
            "Appearance & connection",
          ].map((s) => (
            <button key={s} onClick={() => S(s)} className={s === section ? "selected" : ""}>
              {s}
            </button>
          ))}
          <button onClick={() => void logout()}>Log out</button>
          <Link to="/replay">Market replay</Link>
        </nav>
        <section className="panel">
          <h2>{section}</h2>
          {section === "My profile" ? (
            <>
              <p>
                Signed in as <b>{session.login}</b>. Session expires {when(session.expires)} IST.
              </p>
              <Profile />
            </>
          ) : section === "Broker configuration" ? (
            <>
              <p>
                Paper orders use the simulator. Manage your equity broker accounts and default Buy
                destination in Research Desk.
              </p>
              <a className="button" href="http://127.0.0.1:8000/#setup">
                My setup · Manage brokers ↗
              </a>
              <h3>Kotak Neo integration status</h3>
              <dl>
                {Object.entries(data.broker).map(([k, v]) => (
                  <div key={k}>
                    <dt>{k.replace("_", " ")}</dt>
                    <dd>{String(v)}</dd>
                  </div>
                ))}
              </dl>
            </>
          ) : section === "Risk management" ? (
            <FormSettings
              key="risk"
              path="settings/risk"
              base={data.risk}
              labels={{
                max_lots: "Maximum lots per order",
                max_value: "Maximum order value ₹",
                loss_limit: "Daily loss limit ₹",
                deviation: "Maximum price deviation %",
                halted: "Emergency stop",
              }}
              numeric={["max_lots"]}
            />
          ) : section === "Paper trading" ? (
            <>
              <FormSettings
                key="paper"
                path="settings/paper"
                base={{ ...data, opening: data.account.opening }}
                labels={{
                  opening: "Starting balance ₹",
                  slippage: "Slippage in ticks",
                  spread: "Half-spread in ticks",
                  fill_lots: "Maximum lots per fill",
                }}
                numeric={["slippage", "spread", "fill_lots"]}
              />
              <Reset />
            </>
          ) : section === "Brokerage calculator" ? (
            <>
              <Calculator fees={data.fees} />
              <details>
                <summary>Edit simulated fee rules</summary>
                <FormSettings
                  key="fees"
                  path="settings/fees"
                  base={data.fees}
                  labels={{
                    brokerage: "Flat brokerage per executed order ₹",
                    stt: "Sell STT %",
                    gst: "GST on eligible fees %",
                    exchange: "Exchange %",
                    sebi: "SEBI %",
                    stamp: "Buy stamp duty %",
                    other: "Other charges %",
                  }}
                  numeric={[]}
                />
              </details>
            </>
          ) : section === "Trade history" ? (
            <>
              <a className="button" href="/api/export.csv" download>
                Export trades as CSV
              </a>
              <TradeTable />
            </>
          ) : section === "Trading reports" ? (
            <Reports />
          ) : section === "Contract note import" ? (
            <Notes />
          ) : (
            <>
              <p>Simulated feed · {online ? "Connected" : "Disconnected"}</p>
              <button onClick={() => dispatch(theme())}>Switch light / dark theme</button>
            </>
          )}
        </section>
      </div>
    </>
  );
}
