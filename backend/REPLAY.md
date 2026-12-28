# Optional fictional replay environment

Set `$env:DESK_ENABLE_REPLAY='1'` before starting a separate server and visit `/?workspace=replay`. The regular Markets workspace uses real exchange data and an independent database. The instructions below describe the paper rehearsal only.

A local personal research and paper-trading application. Node.js and Express own the screener, immutable reports, replay clock, risk checks, fills and journal. SQLite stores the local account in `backend/var/paper.sqlite3`. Prices, balances, costs and P&L are integer paise in the API. Profile and risk input fields ending in rupees, and the capital and price filter fields, use whole rupees.

## Run from the project root

Set `DESK_ENABLE_REPLAY=1` in backend/.env, then in PowerShell run:

```powershell
npm.cmd start
```

Open **http://127.0.0.1:8000/?workspace=replay**. The server binds to loopback. Stop it with Ctrl+C. For a clean checkout, install Node 22.13+ and run:

```powershell
npm.cmd run setup
npm.cmd run build
npm.cmd start
```

For backend development run `npm.cmd run dev` from the project root or backend directory. The generated OpenAPI reference is at `/docs`. The client polls a consistent read snapshot at `GET /api/v1/desk`. The worker advances time only while automatic replay is enabled. A restart resumes an enabled clock one bar at a time.

## First paper trade

1. Open **Stock Finder**, set price, sector, horizon, volume and budget, then save. A scan applies the filters and records up to five candidates.
2. Select a shortlist row and open its research brief. Check the data cutoff, evidence, counterevidence, score and cost assumptions. Scans stay available in the Research run selector.
3. Select **Queue paper entry** for an eligible candidate. Open **Portfolio → Next bar**. A queued entry can fill, or the final risk check can cancel it. The fill uses the following five-minute bar's opening price with adverse slippage.
4. Advance additional bars manually or start **Automation → Start automatic replay**. Automatic replay evaluates protection and new entries every 15 seconds. Halting entries cancels queued buys while protection continues on advancing bars. Pausing the replay freezes simulated time.
5. Check fills under **Portfolio**, events under **Activity**, and net results under **Performance**. Paper quantities are capped by shared available cash, the active allocation, maximum positions and risk limits. The same symbol can occupy just one book.

The default account has ₹1,00,000 of fictional cash and an editable ₹25,000 allocation. These are examples. Use a different absolute `DESK_DB` path for an independent empty paper account. Stop the process before copying the database and WAL files as a consistent local backup.

## Inputs and calculations

| Area | Working behavior |
| --- | --- |
| Fixture | Twelve fictional equities, 310 prior weekday sessions and 70 replay sessions starting 8 December 2026. The fictional calendar uses weekdays, constant instrument identities and no corporate actions. |
| Intraday | Rank by 12-bar momentum, distance above the recent mean and relative volume. The latest complete replay bar is the decision cutoff. |
| Long term | Rank on completed daily bars plus earnings growth and debt/equity from available fictional quarterly filings. Each filing becomes available ten replay sessions after its quarter closes. Long-term positions can carry overnight and close after 63 sessions, on a stop/target, at replay end or on owner instruction. |
| Evidence gate | Attach timestamped available evidence only after the quantitative shortlist. Missing evidence or weak signals produce Wait. An adverse fixture disclosure rejects the candidate. |
| Market | Breadth measures advances/declines since prior close. The direction distribution counts bullish, sideways and bearish basket moves from the corresponding next bar to close in the previous 60 replay sessions. |
| Scenarios | Empirical gross return percentiles and target-before-stop frequencies use completed historical windows. The intraday reference is next bar open through session close. Long-term uses non-overlapping 63-session windows. Small sample counts are visible. Net target/stop scenarios use an indicative size and costs. |
| Execution | 2 basis points adverse slippage and 8 basis points illustrative costs per side, rounded conservatively. Automatic exits respect opening gaps, choose stop first on ambiguous high/low bars, then update trailing protection for the next bar. |
| Persistence | A write transaction serializes ledger changes and command receipts. UUID idempotency keys prevent replayed order/control commands. Profile and risk edits carry an expected revision, cancel queued entries and retain open positions' exit settings. |

## Optional Upstox research

Set `UPSTOX_MARKET_TOKEN` privately in the backend process environment using your own authorized market-data access. A configured token only indicates that a value exists. Successful provider responses establish access. The frontend never receives the token. The worker reads saved instruments from the Markets watchlist. An optional `UPSTOX_WATCHLIST` CSV accepts symbol, instrument_key and sector columns.

**Snapshot.** Choose Intraday in Stock Finder. In **Data sources** select **Fetch research snapshot** during the session after at least 21 five-minute bars have completed. The adapter scans 1–30 watchlist instruments, excludes gaps in the lookback and stale marks, ranks qualifying symbols, and requests one page of linked articles for the best five. The evidence review displays summaries and flags adverse terms for reading. The daily candle/news outputs are stored separately from the fictional trading ledger. The snapshot timestamp marks the start of retrieval. Source access and news entitlement depend on the account. [Upstox intraday candles](https://upstox.com/developer/api-documentation/v3/get-intra-day-candle-data/) · [Upstox news](https://upstox.com/developer/api-documentation/get-news/)

**Stream.** With the token available in another terminal, run this from the backend directory:

```powershell
npm.cmd run feed
```

The feed process obtains a signed WebSocket URL and subscribes to LTPC for the watchlist. It validates TLS, decodes the V3 wire format, drops older trade updates, clears cached marks on reconnect and reports trade age. The Data sources screen refreshes every five seconds. A 5-second last-trade freshness label is a display threshold. This local implementation persists the latest marks only. [Upstox V3 market feed](https://upstox.com/developer/api-documentation/v3/get-market-data-feed/) · [Authorization endpoint](https://upstox.com/developer/api-documentation/get-market-data-feed-authorize-v3/)

## Modules and verification

| File | Responsibility |
| --- | --- |
| src/app.js | Express routes, local access checks and OpenAPI |
| src/replay/service.js | Validated settings, idempotent commands, ledger, orders and replay scheduling |
| src/replay/market.js | Frozen fictional bars, filings, news, market breadth and research reports |
| src/infrastructure/sqlite.js | Durable SQLite transactions |
| src/integrations/upstox-snapshot.js | Read-only watchlist snapshots |
| src/market/news.js | Linked news validation and review |
| src/integrations/upstox-feed.js | Independent streaming quote process and freshness |
| server.js | Local Node.js API and compiled frontend entry point |

Run `npm.cmd test` from the project root or backend directory. Tests isolate their account databases and compare the Node calculations against original Python references. Broker adapter tests use provider-shaped fixtures. Browser tests are documented in the [frontend guide](../frontend/README.md).

## Production boundary

This is the local paper implementation of the [project architecture](../architecture/README.md). Real broker execution, fully automated multi-source company research, licensed point-in-time historical fundamentals, calibrated models, managed authentication, PostgreSQL deployment, recovery drills and live qualification are outstanding. SQLite and loopback access suit the local single-owner application. There is no live order route. Real-money performance, authenticated feed quality and account-specific eligibility require separate evidence.
