# Stock Intelligence

## Personal AI platform

Authentication is enabled by default. The first local signup becomes administrator and receives the existing saved workspace; later users have private watchlists, accounts, plans, document libraries, conversations, scheduled reports and replay ledgers. Shared market data remains in the market database. See [PLATFORM.md](PLATFORM.md) for signup, recovery, document RAG, MCP access tokens, action approval, report jobs and usage limits.

The platform remains local to loopback. Its RAG store uses SQLite FTS5 and persisted optional OpenAI embeddings. It does not require a separate PostgreSQL or Redis service. Password-reset email is optional; local recovery is available with `npm.cmd --prefix backend run recover-account -- owner@example.com` from the project root.

## Backend layout

| Area | HTTP routes | Feature logic |
| --- | --- | --- |
| Public chatbot and AI research | [routes/chat.js](src/routes/chat.js) | [ai.js](src/ai/research.js), [free-ai.js](src/ai/fallback.js), [public-index.js](src/market/index-quotes.js) |
| Document library and RAG | [routes/documents.js](src/routes/documents.js) | [rag.js](src/rag/service.js) owns workspace access and persistence. [rag/](src/rag) contains schemas, document parsing, ranking and embedding transport. |
| MCP, tool calls and approvals | [routes/mcp.js](src/routes/mcp.js) | [tools.js](src/mcp/service.js) executes tools and manages proposals. [mcp/](src/mcp) contains tool definitions and the agent loop. |
| Market, brokers and automation | [routes/market.js](src/routes/market.js), [routes/brokers.js](src/routes/brokers.js), [routes/automation.js](src/routes/automation.js) | [market.js](src/market/service.js), [brokers.js](src/brokers/service.js), [automation.js](src/brokers/automation.js) |
| Reports and account administration | [routes/reports.js](src/routes/reports.js), [routes/account.js](src/routes/account.js), [routes/admin.js](src/routes/admin.js) | [reports/](src/reports) owns schedules, execution and report generation. [auth/service.js](src/auth/service.js) owns account operations. |
| Research replay | [routes/replay.js](src/routes/replay.js) | [replay.js](src/replay/service.js) handles the ledger and command deduplication. |

[server.js](server.js) starts the HTTP listener. [app.js](src/app.js) assembles services, middleware and routes. [platform/](src/platform) constructs authenticated services and provisions workspace storage. [middleware/access.js](src/middleware/access.js) assigns session and workspace context. [routes/router.js](src/routes/router.js) validates inputs and records OpenAPI metadata, while [routes/web.js](src/routes/web.js) serves the docs and built frontend. Shared configuration, errors and SQLite transactions live in [infrastructure/](src/infrastructure). External request handling lives in [integrations/](src/integrations).

## Run the Node.js app

Use Node.js 22.13 or later. From the project root in PowerShell:

```powershell
cd C:\stock_research
npm.cmd run setup
npm.cmd run build
npm.cmd start
```

The first two npm commands are first-time dependency setup and frontend compilation. Later launches
only need `npm.cmd start`. Open http://127.0.0.1:8000 and stop with Ctrl+C. The API docs are at `/docs`.
Use `npm.cmd start -- --no-terminal` for research only, or `-- --port 8001` for a different port.
The default launch also starts an already built F&O paper terminal on port 8100 if it is free.
[Terminal setup](../trading-terminal/README.md)

The server automatically reads **backend/.env**. Copy **backend/.env.example** if it is absent.
Shell values take priority. Restart after changes. Python, venv and pip are not needed to run this backend.
Existing SQLite databases continue to work; stop the older server before starting Node.
[Migration notes and module map](MIGRATION.md)

## AI Research

Open **AI Research** for stock explanations with follow-up chat, natural-language stock screening,
2–3 stock comparisons, latest-session watchlist briefings, news/results reading and paper-trade reviews.
Individual stock pages also have **AI se samjho**. Configure the backend before launching.

Put these values in backend/.env:

```dotenv
OPENAI_API_KEY=your-api-key
DESK_AI_MODEL=gpt-6.2-sol
```

The default model is `gpt-6.2-sol`, configurable through `DESK_AI_MODEL`. API billing and model access
belong to your OpenAI API account, separately from ChatGPT. Keys stay in backend environment variables;
never put them in frontend files or commit them. API calls use Node's built-in fetch.

Clicking **Ask AI** sends selected market evidence, any supplied document/trade CSV and up to four prior
conversation exchanges to OpenAI's Responses API with `store=false`. Provider retention policies still apply.
The app keeps conversation state in the browser component only. It limits concurrent AI requests to two,
outputs to 2,400 tokens per call, questions to 2,000 characters and documents to 60,000 characters.
Finder uses two calls: validated filter extraction, then explanation of deterministic ranked results.

Finder supports up to four existing indicators, INR price bounds and all-stock/watchlist scope. It ranks
by the equal-weight mean of the selected indicator percentiles. Unsupported requests such as PE ratios
or sector filtering are listed explicitly. Scores are descriptive ranks, not future-return probabilities.
Watchlist briefing covers the first 100 saved stocks and the latest versus exchange previous close;
it does not claim to detect changes since a previous AI conversation.

News requires the existing `UPSTOX_MARKET_TOKEN`, or paste/upload announcement/results text (`.txt`/`.csv`).
For PDFs, paste the relevant extracted text. The reader does not fetch arbitrary URLs. Uploaded text is
owner-supplied evidence, not independently verified. Paper coach accepts the F&O terminal trade export CSV
(up to 2,000 rows within the text limit); paste strategy rules into the question for a rule-based review.
Trade reasons are not inferred as facts. These AI tools cannot place orders or claim a validated forecast.
The evidence drawer shows the exact supplied context. Missing credentials and provider failures return
explicit errors, never simulated AI output.

Run `npm.cmd test` from the project root. Tests mock the provider and do not incur API fees.

## Stock universe and data

The directory uses the public Upstox NSE beginning-of-day instrument file. The application selects NSE_EQ instruments with INE ISINs in EQ, BE, BZ, SM and ST series. Search by company, trading symbol or ISIN. Pinning a stock persists its ISIN in the owner's watchlist. All user prices display in rupees. The API stores monetary values as integer paise.

Prices and volumes come from official NSE CM UDiFF final daily reports. Metadata records the session, source and file digest. A session import commits atomically, validates the market and candle ranges, deduplicates repeated files and permits corrected reports. The homepage labels missing quotes and shows the date of the latest imported close. A missing quote never becomes a generated price. [Instrument file documentation](https://upstox.com/developer/api-documentation/instruments/) · [NSE daily reports](https://www.nseindia.com/all-reports)

Open **Data sources → Refresh sources** to update the directory and recent history. The downloader checks calendar dates including special weekend sessions and seeks 55 published reports. Startup also checks freshness and retries hourly when data is due. If the network is unavailable, cached data remains searchable. **Import files** accepts original NSE cash-market UDiFF CSVs or ZIPs, including multiple files. The application can derive its directory from the newest imported report until an instrument master is available.

| Setting | Purpose |
| --- | --- |
| PORT | Research server port, default 8000. |
| OPENAI_API_KEY | Backend-only OpenAI API key for AI Research. |
| DESK_AI_MODEL | OpenAI model ID, default gpt-6.2-sol. |
| DESK_MARKET_DB | Optional absolute path for the market database. Default is backend/var/markets.sqlite3. |
| DESK_AUTO_SYNC=0 | Disable automatic network refreshes. Manual sync and imports remain available. |
| UPSTOX_MARKET_TOKEN | Optional server-side token for company news and the streaming quote worker. Daily screening uses exchange reports. |
| DESK_ENABLE_REPLAY=1 | Explicitly enable the separate fictional rehearsal environment. Open /?workspace=replay. |

With broker market-data access configured, run `npm.cmd --prefix backend run feed` from the project root in another terminal. It reads backend/.env and subscribes to saved stocks at startup. Restart the worker after changing subscriptions. Data sources displays feed state, trade age and the last price. The market-wide algorithm scanner uses completed daily bars.

## Algorithm screens

**Algorithms** offers 20 distinct calculations in five families, each with its formula description, units and minimum history. A scan covers the full eligible directory or the saved watchlist and supports price bounds. On an individual stock, **Apply an algorithm** uses the same calculation and market ranking as the scanner.

Scores are percentile ranks within comparable stocks in the latest session. Ties share a midrank. Lower normalized ATR and downside deviation rank higher for their respective risk screens. **Best Search** averages indicator percentiles within each family, then averages the five family scores. It requires valid inputs for all 20 indicators. The results list up to five stocks with scores, eligibility counts and data dates. These descriptive ranks have no validated mapping to a probability or future return.

The lookback uses up to 60 loaded sessions. A missing stock bar or a discrepancy greater than the larger of one paisa and 0.5% between adjacent close and exchange reference price breaks the usable window. This heuristic limits corporate-action distortions. Long-horizon total-return research requires an independently reconciled corporate-action dataset. [Indicator reference](https://www.fidelity.com/learning-center/trading-investing/technical-analysis/technical-indicator-guide/overview)

## Verification and operations

Open [My setup](http://127.0.0.1:8000/#setup) to manage saved broker accounts. The offline directory in `src/data/broker-directory.json` contains a dated snapshot of member names from [NSE Report 1C](https://nsearchives.nseindia.com/miscellaneous/ArbitrationReports/isc_report1C_2627.xls). Directory inclusion alone does not provide an API connection. Unlisted brokers can be added manually. The market API exposes `/broker-directory`, `/brokers`, `/brokers/default`, `/brokers/{id}`, `/stocks/{isin}/brokers` and the per-account `/link` and `/destination` routes under `/api/v1/market`. Share lookup uses public sources and opens the result in the user's browser. User-defined URLs are never fetched by the server.

Open [Automation setup](http://127.0.0.1:8000/#automation) to choose paper funds or a saved Groww or Upstox balance account. Use the account's broker-issued access token for verification. Tokens entered here stay in process memory for that account until removal or restart. Deleting an account pauses a plan relying on its balance. Existing server-managed sessions can use `GROWW_ACCESS_TOKEN` or `UPSTOX_ACCESS_TOKEN` separately. Groww checks clear cash and equity delivery buying power. Upstox uses net tradeable cash. [Groww margin](https://groww.in/trade-api/docs/curl/margin) · [Upstox funds](https://upstox.com/developer/api-documentation/get-funds-and-margin-v3/)

Save and check the plan to preview its cash allocation. The scheduler checks saved plans once per IST date and after the market database revision changes, while this server is running. Starting monitoring performs an immediate check. Saving edits pauses monitoring. A failed balance check is visible in the setup and retries after 15 minutes. Each report is a fresh projection using completed daily bars. The checks do not place orders or simulate actual fills.

Run `npm.cmd test` from the project root or backend directory. API contracts are served at /docs. [Frontend and browser tests](../frontend/README.md) · [Optional paper rehearsal](REPLAY.md) · [Production architecture](../architecture/README.md)

The default process binds to loopback. Research accounts have separate private workspaces over shared market data; use one market server per database. Public hosting, model profitability validation and live brokerage execution are outside this release. The separate F&O terminal retains its own account system. Back up the market database and the workspace directory consistently after stopping the server, or use SQLite's backup API.
