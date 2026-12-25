# Stock Intelligence

**NSE stock research, explainable AI, and paper trading in a local workspace.**

Stock Intelligence combines stock search, watchlists, technical screens, AI explanations, and cash-allocation previews. A separate F&O paper terminal supports simulated orders with its own account and ledger.

The frontend uses **React and TypeScript**. The research backend uses **Node.js, Express, and SQLite**, with its entry point at [`backend/server.js`](backend/server.js).

| At a glance           | Details                                            |
| --------------------- | -------------------------------------------------- |
| Runtime               | Node.js 22.13 or later, with npm                   |
| Research app          | http://127.0.0.1:8000                              |
| API documentation     | http://127.0.0.1:8000/docs                         |
| Optional F&O terminal | http://127.0.0.1:8100                              |
| Configuration         | `backend/.env`, loaded automatically               |
| Scope                 | Local, single-owner research and simulated trading |

## Contents

- [Features](#features)
- [Quick start](#quick-start)
- [Configuration](#configuration)
- [Architecture](#architecture)
- [Data and calculations](#data-and-calculations)
- [Commands](#commands)
- [Development](#development)
- [API](#api)
- [Testing](#testing)
- [Interview demo](#interview-demo)
- [Troubleshooting](#troubleshooting)
- [Project structure](#project-structure)
- [Scope and further documentation](#scope-and-further-documentation)

## Features

| Area               | What you can do                                                                                                                        |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| Markets            | Search NSE equities by company, symbol, or ISIN; browse gainers, losers, and volume leaders.                                           |
| Stock detail       | Inspect imported daily prices and history, apply an algorithm, and request an AI explanation.                                          |
| Watchlists         | Save stocks locally and use them as a screening universe.                                                                              |
| Algorithms         | Run 20 calculations across trend, momentum, price action, participation, and risk.                                                     |
| AI Research        | Explain stocks, find stocks using natural language, compare stocks, summarize a watchlist, read results/news, and review paper trades. |
| My setup           | Save multiple broker accounts, select a default, and configure share links or supported balance checks.                                |
| Automation setup   | Preview allocation across up to five stock slots with staggered entry levels, stops, and targets; enable read-only daily checks.       |
| Data sources       | Refresh the directory and daily reports, import official CSV/ZIP files, and inspect optional feed status.                              |
| F&O paper terminal | Review simulated orders, fills, positions, charges, and trade exports in a separate application.                                       |

### AI Research

Ask questions in English, Hindi, or Hinglish:

| Task                    | Example                                                                           |
| ----------------------- | --------------------------------------------------------------------------------- |
| Explain a stock         | “Is stock ke indicators aur main risks samjhao.”                                  |
| AI Stock Finder         | “Kam volatility aur strong momentum wale stocks ₹500 ke neeche dikhao.”           |
| Compare stocks          | Select two or three stocks and compare momentum, volume, and risk.                |
| Watchlist briefing      | “Latest available session mein meri watchlist mein kya badla?”                    |
| News and results reader | Upload `.txt`/`.csv` or paste an announcement to review key numbers and concerns. |
| Paper-trade coach       | Upload the paper terminal's exported trade CSV and review the recorded trades.    |

The configured default model is `gpt-6.2-sol`. Change `DESK_AI_MODEL` to a compatible model available to your API account. The backend calculates indicators and rankings; AI explains selected evidence, which you can inspect in the interface.

AI needs an OpenAI API key, internet access, and available API credits/billing. Imported market data and deterministic screens work without an AI key. Company news retrieval separately needs authorized Upstox access; supplied results text can be reviewed without that token.

## Quick start

### 1. Check prerequisites

Install **Node.js 22.13 or later** with npm:

```powershell
node --version
npm.cmd --version
```

Examples below use Windows PowerShell. On macOS/Linux, use `npm` instead of `npm.cmd` and the equivalent shell copy command.

### 2. Install dependencies

From the project root:

```powershell
cd C:\stock_research
npm.cmd run setup
```

This installs the research backend and frontend from their lockfiles. The optional terminal has its own setup below.

### 3. Set up the environment file

If `backend/.env` does not exist, copy the template:

```powershell
if (!(Test-Path backend/.env)) {
    Copy-Item backend/.env.example backend/.env
}
```

For AI, open `backend/.env` and fill in your own key:

```dotenv
OPENAI_API_KEY=your-api-key
DESK_AI_MODEL=gpt-6.2-sol
```

Keep real keys in the local `.env` file, which is ignored by Git. Do not put keys in frontend code or commit them. OpenAI API billing is separate from a ChatGPT subscription.

### 4. Build and launch

```powershell
npm.cmd run build
npm.cmd start
```

Open **http://127.0.0.1:8000**. Stop with **Ctrl+C**.

After the initial setup, normal launches only need:

```powershell
cd C:\stock_research
npm.cmd start
```

You can also launch directly from the backend directory:

```powershell
cd C:\stock_research\backend
node server.js
```

### 5. Load market data

A fresh database starts empty. Open **Data sources** and choose:

- **Refresh sources:** Download the equity directory and recent daily reports. Requires internet access and source availability.
- **Import files:** Select original NSE CM UDiFF final bhavcopy CSVs, or ZIPs containing a single report CSV. The per-file limit is 32 MiB.

Previously imported data remains available locally. Check the displayed session date before interpreting a quote or screen result.

### Optional: F&O paper terminal

Install and build the terminal once, from the project root:

```powershell
npm.cmd --prefix trading-terminal ci
npm.cmd --prefix trading-terminal run build
```

The default research launcher starts the built terminal on port **8100** when that port is free. Automatic terminal launch applies when research uses port 8000. To start the terminal independently:

```powershell
npm.cmd --prefix trading-terminal start
```

Create the terminal's local owner account on first launch. Its simulated prices, account, and ledger are separate from research data. See the [terminal guide](trading-terminal/README.md).

## Configuration

The server reads `backend/.env` on startup, regardless of its launch directory. Existing shell variables take priority. Restart after editing the file.

| Variable              | Default                       | Purpose                                                                      |
| --------------------- | ----------------------------- | ---------------------------------------------------------------------------- |
| `PORT`                | `8000`                        | Research app/API port; `--port` overrides it.                                |
| `OPENAI_API_KEY`      | Unset                         | Enables AI when the key and account access are valid.                        |
| `DESK_AI_MODEL`       | `gpt-6.2-sol`                 | Model used by AI Research.                                                   |
| `DESK_AUTO_SYNC`      | `1`                           | Automatic refresh checks; set `0` for cached-data demos.                     |
| `DESK_ENABLE_REPLAY`  | `0`                           | Set `1` to enable the isolated fictional research replay.                    |
| `UPSTOX_MARKET_TOKEN` | Unset                         | Authorized news, read-only snapshots, and feed-worker access.                |
| `GROWW_ACCESS_TOKEN`  | Unset                         | Optional server-managed Groww session for balance checks.                    |
| `UPSTOX_ACCESS_TOKEN` | Unset                         | Optional server-managed Upstox session for balance checks.                   |
| `DESK_MARKET_DB`      | `backend/var/markets.sqlite3` | Market database path; use an absolute path when overriding.                  |
| `DESK_DB`             | `backend/var/paper.sqlite3`   | Optional fictional replay ledger path; use an absolute path when overriding. |

Individual saved broker accounts can be verified through **My setup**. Tokens entered there stay in process memory until removal or restart.

For an offline demo, set `DESK_AUTO_SYNC=0` and import reports in advance. Cached research remains available; AI still needs internet access.

## Architecture

```mermaid
flowchart LR
    User[Browser] --> UI[React research workspace]
    UI --> API[Node.js and Express API]
    API --> DB[(Research SQLite database)]
    API --> Sources[NSE reports and Upstox directory]
    API --> AI[OpenAI Responses API]
    API --> Broker[Optional read-only broker data]
    User --> Terminal[Separate Node.js F&O paper terminal]
    Terminal --> Ledger[(Independent paper ledger)]
```

| Layer         | Technology and role                                                   |
| ------------- | --------------------------------------------------------------------- |
| Frontend      | React 19, TypeScript, Vite, and Lucide icons.                         |
| Backend       | Node.js ES modules and Express 5; serves `/api/v1` and the built UI.  |
| Validation    | Zod schemas for request inputs.                                       |
| Storage       | Built-in `node:sqlite`, transactions, and local database files.       |
| Money         | Integer paise in the research API; Decimal.js for decimal arithmetic. |
| AI            | Server-side OpenAI Responses API calls.                               |
| Optional feed | WebSocket connection and Protobuf decoding for Upstox LTPC data.      |
| Documentation | Swagger UI and OpenAPI.                                               |
| Tests         | Node's test runner, Playwright, and Vitest for the terminal.          |

The API owns calculations, validation, persistence, and plan evaluation. AI receives selected evidence to explain. Research plan checks do not submit brokerage orders.

## Data and calculations

**Market data:** The universe comes from the Upstox directory or, until it is available, the latest imported exchange report. Daily OHLCV comes from NSE CM final reports. Imports validate fields and candle ranges, record source digests, commit atomically, and support corrected reports.

**Screening:** Twenty indicators use up to 60 loaded sessions. Each has a minimum-history requirement. Missing bars or detected price discontinuities can shorten the usable window and leave calculations unavailable.

**Scores:** Results are percentile ranks within comparable stocks. Ties share a midrank. Lower normalized ATR and downside deviation rank higher for their respective risk screens. **Best Search** averages scores within each family, then across the five families. AI Stock Finder can combine up to four supported indicators using their mean percentile score. Scores are descriptive ranks, not validated profit probabilities.

**AI evidence:** Questions, selected market evidence, supplied documents, and up to four prior exchanges are sent to OpenAI when you ask a question. Requests set `store=false`; provider retention policies still apply. Concurrency and output size are bounded, and provider failures are displayed explicitly.

**Simulations:** The optional research replay uses frozen fictional data and an independent ledger. The F&O terminal uses its own synthetic market and fills. Neither supplies real prices to the Markets directory.

## Commands

Run from the project root unless noted otherwise:

| Command                                  | Action                                              |
| ---------------------------------------- | --------------------------------------------------- |
| `npm.cmd run setup`                      | Install research backend and frontend dependencies. |
| `npm.cmd run build`                      | Type-check and build the research frontend.         |
| `npm.cmd start`                          | Start `backend/server.js` and serve the app.        |
| `npm.cmd start -- --no-terminal`         | Start research without launching the terminal.      |
| `npm.cmd start -- --port 8001`           | Choose a different research port.                   |
| `npm.cmd run dev`                        | Watch backend source changes and restart.           |
| `npm.cmd --prefix frontend run dev`      | Start Vite on port 5173.                            |
| `npm.cmd --prefix backend run feed`      | Start the optional read-only quote worker.          |
| `npm.cmd test`                           | Run research backend tests.                         |
| `npm.cmd run test:smoke`                 | Run research desktop/mobile browser flows.          |
| `npm.cmd --prefix trading-terminal test` | Run the terminal's Node/TypeScript tests.           |

## Development

For frontend hot reload, use two terminals.

**Terminal 1 — backend:**

```powershell
cd C:\stock_research
npm.cmd run dev
```

**Terminal 2 — frontend:**

```powershell
cd C:\stock_research
npm.cmd --prefix frontend run dev
```

Open **http://127.0.0.1:5173**. Vite proxies `/api` to port 8000. If you change the backend port, update `frontend/vite.config.ts` too.

For the combined local app, rebuild after frontend changes and open port 8000. Backend JavaScript runs directly, without a separate compilation step.

## API

Full reference: **http://127.0.0.1:8000/docs**. Machine-readable schema: `/openapi.json`.

| Method         | Endpoint                          | Purpose                                             |
| -------------- | --------------------------------- | --------------------------------------------------- |
| `GET`          | `/api/v1/system/health`           | Check the database and Node runtime.                |
| `GET`          | `/api/v1/market/status`           | Inspect coverage, session date, and refresh status. |
| `GET`          | `/api/v1/market/stocks?q=...`     | Search equities.                                    |
| `GET`          | `/api/v1/market/stocks/{isin}`    | Read stock details and daily history.               |
| `PUT`          | `/api/v1/market/watchlist/{isin}` | Save or remove a watched stock.                     |
| `POST`         | `/api/v1/market/scan`             | Run an algorithm screen.                            |
| `POST`         | `/api/v1/market/import`           | Import a raw report CSV/ZIP.                        |
| `GET` / `POST` | `/api/v1/market/brokers`          | Read or add broker accounts.                        |
| `GET` / `PUT`  | `/api/v1/market/automation`       | Read or save an allocation plan.                    |
| `POST`         | `/api/v1/market/ai/research`      | Request an AI research task.                        |

Market mutations require `X-Desk-Request: market`. Replay mutations use `X-Desk-Request: paper`; replay commands also require a UUID `Idempotency-Key`, and configuration edits require the current `If-Match` revision. The frontend supplies these headers.

PowerShell health check:

```powershell
Invoke-RestMethod http://127.0.0.1:8000/api/v1/system/health
```

Example rate-of-change screen with an upper price bound of ₹500:

```powershell
Invoke-RestMethod `
    -Method Post `
    -Uri http://127.0.0.1:8000/api/v1/market/scan `
    -Headers @{ "X-Desk-Request" = "market" } `
    -ContentType "application/json" `
    -Body '{"algorithm":"roc","scope":"all","maximum":500}'
```

An empty result is valid when no stocks meet the filters or history requirements.

## Testing

```powershell
# Research API, calculations, persistence, AI mocks, and replay
npm.cmd test

# Frontend type checks and production bundle
npm.cmd run build

# Install Chromium once for browser tests
cd frontend
npx.cmd playwright install chromium
cd ..

# Desktop/mobile workflows against an isolated Node server
npm.cmd run test:smoke

# Separate F&O paper engine
npm.cmd --prefix trading-terminal test
```

Backend tests cover reference calculations, import validation, account isolation, allocation, request boundaries, AI failures, replay idempotency, fills, and restarts. Browser tests exercise search, brokers, watchlists, screens, AI conversation/upload flows, and paper replay.

Research tests use isolated databases and mocked AI/provider responses. They do not verify live provider entitlement, model access, or strategy profitability.

## Interview demo

Prepare imported history before the interview. Import enough continuous sessions for your chosen indicator; **Best Search** needs valid inputs for all 20 calculations.

1. Run `npm.cmd start` and open Markets.
2. Search for a company and show its daily history and latest session date.
3. Apply an algorithm; explain its indicator value and relative rank.
4. Save the stock and run a watchlist screen.
5. Open **AI se samjho**, ask for an explanation, and inspect the evidence.
6. Show a comparison or natural-language search if API access is available.
7. Preview a paper-funded allocation under **Automation setup**.
8. Open `/docs` and run the health check to demonstrate the API.

A concise project explanation:

> “The React frontend talks to an Express API. The Node backend imports NSE reports into SQLite, calculates technical indicators, and ranks comparable stocks. An optional AI layer explains selected evidence. Paper trading runs in separate simulated accounts.”

For a fully offline demo, use cached reports with `DESK_AUTO_SYNC=0` and demonstrate data, screening, and plan previews.

## Troubleshooting

| Symptom                                 | What to check                                                                                      |
| --------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `npm.ps1 cannot be loaded`              | Use `npm.cmd` in Windows PowerShell.                                                               |
| Missing packages / `Cannot find module` | Run `npm.cmd run setup` from the root.                                                             |
| SQLite module unavailable               | Check that Node is version 22.13 or later.                                                         |
| SQLite experimental warning             | Some supported Node releases print it; it is separate from an application error.                   |
| Port 8000 already in use                | Stop the existing server or use `npm.cmd start -- --port 8001`.                                    |
| UI bundle missing or stale              | Run `npm.cmd run build`, then refresh the browser.                                                 |
| Empty directory                         | Refresh sources or import a supported report.                                                      |
| Screen has no results                   | Check history, continuous bars, price bounds, and watchlist scope.                                 |
| AI is not configured                    | Add the key to `backend/.env` and restart; check shell-variable overrides.                         |
| AI provider rejects the request         | Check key, API credits/billing, and model access.                                                  |
| Company news unavailable                | Verify Upstox access or supply results text.                                                       |
| Terminal unavailable                    | Install/build `trading-terminal` and check port 8100. Custom research ports do not auto-launch it. |
| Vite cannot reach the API               | Start the backend on port 8000 or update Vite's proxy.                                             |

For a consistent database backup, stop its server and copy the database with any WAL files, or use SQLite's backup API. Use one research server per market database.

## Project structure

```text
stock_research/
├── package.json               # Root setup, start, build, and test commands
├── README.md
├── backend/
│   ├── server.js              # Research server entry point
│   ├── .env.example           # Shareable configuration template
│   ├── .env                   # Local configuration; ignored by Git
│   ├── package.json
│   ├── src/
│   │   ├── app.js             # Express application and routes
│   │   ├── config.js          # Environment loading, paths, and dates
│   │   ├── database.js        # SQLite storage and schema compatibility
│   │   ├── exchange.js        # Official report parsing and imports
│   │   ├── market.js          # Directory, watchlists, and screens
│   │   ├── indicators.js      # Twenty indicator calculations
│   │   ├── ai.js              # Grounded AI tasks
│   │   ├── brokers.js         # Accounts and share destinations
│   │   ├── automation.js      # Budget previews and scheduled checks
│   │   ├── news.js            # News evidence validation
│   │   ├── feed.js            # Optional quote worker
│   │   ├── provider.js        # Read-only intraday snapshots
│   │   ├── replay.js          # Isolated paper ledger and commands
│   │   ├── replay-market.js   # Fictional replay research
│   │   └── data/              # Schemas, catalogs, and frozen fixtures
│   ├── tests-node/            # Node backend tests
│   └── var/                   # Local databases; ignored by Git
├── frontend/
│   ├── src/                   # React screens and API clients
│   ├── tests/                 # Playwright browser suite
│   └── dist/                  # Generated production bundle
├── trading-terminal/          # Separate Node/TypeScript F&O paper app
├── architecture/              # Proposed production architecture
├── brd/                       # Business requirements and deliverables
└── implementation/            # Implementation planning documents
```

## Scope and further documentation

The current release supports local research and simulations. Public multi-user hosting, live brokerage execution, reconciled corporate-action history, and validated predictive models are outside its scope. The `architecture/` documents describe a proposed production system separately from this local runtime.

The results reader accepts text and CSV; paste extracted text when working from a PDF. Review AI answers and scores against the displayed evidence and its date.

- [Backend operations and AI details](backend/README.md)
- [Frontend development](frontend/README.md)
- [F&O paper terminal](trading-terminal/README.md)
- [Optional fictional research replay](backend/REPLAY.md)
- [Node migration and module notes](backend/MIGRATION.md)
- [Proposed production architecture](architecture/README.md)
