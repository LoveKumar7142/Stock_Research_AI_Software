# Stock Intelligence

Local NSE stock research with React, Node.js, Express and SQLite. Python is not required to run the app.

Use **Node.js 22.13 or later**. From the project root in PowerShell:

```powershell
cd C:\stock_research
# First-time dependency setup:
npm.cmd run setup
# Build the web UI once, and again after frontend changes:
npm.cmd run build
# Start the complete research app:
npm.cmd start
```

Open **http://127.0.0.1:8000**. Stop with **Ctrl+C**. Later launches only need `npm.cmd start`.
For backend development with automatic restart use `npm.cmd run dev`.

The server automatically reads **backend/.env** regardless of your current directory. If it is missing,
copy `backend/.env.example` to `backend/.env`. For AI, set these values in that file:

```dotenv
OPENAI_API_KEY=your-real-key
DESK_AI_MODEL=gpt-6.2-sol
```

Restart after changing environment settings. Shell environment values take priority over `.env` values.
The key stays on the backend. API billing is separate from ChatGPT. All market features work without an
AI key; AI requests display a setup error until a valid key and model access are available.

| Command | Purpose |
| --- | --- |
| `npm.cmd start` | Serve the built React app and Node API on port 8000 |
| `npm.cmd start -- --no-terminal` | Start research only |
| `npm.cmd start -- --port 8001` | Choose a different port |
| `npm.cmd run dev` | Restart the backend on source changes |
| `npm.cmd run build` | Type-check and build the React frontend |
| `npm.cmd test` | Run isolated Node API, calculation and migration tests |
| `npm.cmd run test:smoke` | Run the desktop/mobile browser regression suite |
| `npm.cmd --prefix backend run feed` | Start the optional read-only Upstox feed worker |

For an offline interview demonstration, set `DESK_AUTO_SYNC=0` in `backend/.env`; previously imported
market data stays available. With an empty database, use **Data sources → Import files** for an official
NSE CM UDiFF CSV/ZIP, or **Refresh sources** with internet access. AI requires internet access.

API reference: **http://127.0.0.1:8000/docs**. Machine-readable schema: `/openapi.json`.
The server binds to loopback and does not submit live broker orders.

Existing market history, watchlists, broker profiles and saved plans in `backend/var/markets.sqlite3`
continue to work. Stop any older Python server before starting Node. Database files do not need exporting.
The optional paper replay also preserves its independent SQLite ledger and frozen fictional dataset.

The separate F&O terminal already uses Node. If its build exists, the default launcher starts it on port
8100 when that port is free. For a first-time terminal build, follow [its setup guide](trading-terminal/README.md).

[Research backend details](backend/README.md) · [Migration details](backend/MIGRATION.md) ·
[Frontend development](frontend/README.md) · [Optional fictional replay](backend/REPLAY.md)
