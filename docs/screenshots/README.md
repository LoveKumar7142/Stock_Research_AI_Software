# Application screenshots

These PNGs show the actual React application served by the Node.js backend. Playwright captures them from an isolated documentation workspace using public instrument, session, and candle tables from locally imported NSE reports.

Owner watchlists, broker accounts, tokens, and API keys are excluded. The example watchlist and paper-funded allocation exist only inside the temporary workspace. No AI requests, broker requests, source refreshes, or trades are submitted by the capture script. The AI screenshot shows the workspace before a request, including its configuration state.

## Regenerate

From the project root:

```powershell
npm.cmd run build

# First time only:
cd frontend
npx.cmd playwright install chromium
cd ..

npm.cmd run docs:screenshots
```

The source database defaults to `backend/var/markets.sqlite3`. Import official reports through Data sources first; enough history should be present for the rate-of-change example. The capture uses available NSE listings for RELIANCE, INFY, TCS, HDFCBANK, and ITC and requires at least two to have prices.

To use a different imported database:

```powershell
$env:DESK_SCREENSHOT_MARKET_DB="C:/path/to/markets.sqlite3"
npm.cmd run docs:screenshots
```

The source database is opened read-only. Only public market tables are copied into a temporary SQLite database under `backend/var/`; that temporary database is removed after browser capture.

## Files

| File               | Screen                                                           |
| ------------------ | ---------------------------------------------------------------- |
| `markets.png`      | Desktop market overview and stock directory                      |
| `chatbot.png`      | Floating chatbot on the guest Markets page with an unsent draft  |
| `stock-detail.png` | Price history and individual-stock analysis                      |
| `algorithms.png`   | Technical screen with a ranked shortlist                         |
| `watchlist.png`    | Example saved-stock list                                         |
| `ai-research.png`  | AI task and question interface before a request                  |
| `automation.png`   | Example budget, entry levels, and checked allocation             |
| `mobile-stock.png` | Responsive stock detail at 390 × 844                             |
| `manifest.json`    | Capture time, data coverage, example symbols, and viewport sizes |

Screenshots are documentation snapshots. Use the displayed session date and manifest to understand coverage. They do not establish current prices or future performance.
