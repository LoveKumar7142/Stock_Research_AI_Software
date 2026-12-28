# Stock Intelligence frontend

The default page is the NSE market directory. Run the full app with the [backend launcher](../backend/README.md). For frontend development, run `npm.cmd ci` then `npm.cmd run dev` in this directory with the backend on port 8000. Vite proxies /api requests to the backend.

| Page | What you can do |
| --- | --- |
| Markets | Search all supported stocks by company, symbol or ISIN. Browse gainers, losers and volume leaders. Open any company or save it. |
| Stock detail | Inspect daily prices and signals, fetch company news or select a saved account under **Buy with** to open the share with your broker. |
| My setup | Find a broker, add multiple accounts, edit links, choose a default and configure supported balance checks. |
| Watchlist | Reopen saved companies and use them as a screening universe. |
| Algorithms | Browse 20 research methods, inspect lookback requirements, set price bounds and rank the market or watchlist. |
| Automation setup | Save the daily budget, cash reserve, up to five fixed or ranked stocks, quantities, staggered entries and exits. Check the allocation now or enable daily plan checks. |
| F&O paper terminal | Open Delta Desk to review and submit simulated orders, track fills and manage positions. |
| Data sources | Refresh listings and daily prices, import official exchange reports, and inspect optional broker feed status. |

Open [My setup](http://127.0.0.1:8000/#setup) and choose **Add broker**. Search by registered name or trading app, or select **Custom broker / other app**. Give each account a distinct label, even for two accounts at the same broker. The first account becomes the default. Use **Make default** to change it. Selecting another account on a stock changes the destination for that view. Preferences are saved in the local market database.

Groww, Zerodha Kite, Upstox, Angel One, Dhan, Kotak Neo, ICICI Direct and 5paisa support automatic stock lookup. Kite opens the share chart. Coverage varies by share. If a match is unavailable, use the trading website and search for the NSE symbol, or save the exact share link. You can also add a reusable HTTPS template with `{isin}` or `{symbol}` and optionally `{exchange}`. Open **Manage brokers** from a stock to preview its template. Exact share links take priority over templates, followed by automatic lookup. Only use public URLs without credentials.

Account labels do not switch the broker’s login session. Confirm the account, symbol, price and quantity on the broker’s site before placing an order. For read-only cash checks, select **Set up balance access** on a saved Groww or Upstox account. Select that account under **Automation setup → Balance source** to use it for plan checks.

Build with `npm.cmd run build`. Install the test browser once with `npx.cmd playwright install chromium`, then run `npm.cmd run test:smoke`. Browser tests start an isolated backend, seed exchange-shaped data in a temporary database, and exercise search, watchlist, individual and market-wide scans, mobile navigation and optional paper flows.

Browse, detail, screening and source views live in [src/market](src/market). Broker setup and balance controls live in [src/brokers](src/brokers). The chatbot widget is in [src/chat](src/chat), and signed-in views are in [src/platform](src/platform). The shared request client is [src/http.ts](src/http.ts). The separate [replay screens](REPLAY.md) load only when the backend explicitly enables the rehearsal workspace.
