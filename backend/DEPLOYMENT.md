# Research Desk public beta

The public deployment path uses one web process on a host with persistent storage. Caddy terminates HTTPS and connects to the existing loopback listener. The F&O terminal remains a separate local, single-owner application.

## Launch on a single VM

1. Configure a DNS name for the VM and expose ports 80 and 443 to Caddy. Keep port 8000 private. Use Node 22.16+ for the backup command.
2. Run `npm ci --prefix backend`, `npm ci --prefix frontend`, and `npm run build` from the project root.
3. Set these variables in the app service environment or `backend/.env`. Keep the file readable only by the service user.

```dotenv
PORT=8000
DESK_DEPLOYMENT=public
DESK_PUBLIC_URL=https://desk.example.com
DESK_COOKIE_SECURE=1
DESK_BOOTSTRAP_TOKEN=replace-with-a-unique-random-secret
DESK_MARKET_DB=/var/lib/stock-desk/markets.sqlite3
DESK_WORKSPACE_ROOT=/var/lib/stock-desk/workspaces
DESK_DB=/var/lib/stock-desk/paper.sqlite3
DESK_AI_SHARED_DAILY_LIMIT=400
DESK_REPORT_WORKER=inline
```

Generate your own bootstrap secret, for example with `openssl rand -hex 32`. Keep existing brokerage credentials out of the public service unless you intend to make the corresponding account or market-data functionality available. Optional model and SMTP secrets belong in the server environment. AI limits count provider calls, so configure your provider budget separately.

4. Run `npm start -- --no-terminal` under a service manager that restarts failures and sends SIGTERM on stop. Give the service a shutdown deadline of at least 100 seconds. Run Caddy with [deploy/Caddyfile](../deploy/Caddyfile) and set its `DESK_DOMAIN` to your DNS name. This configuration assumes Caddy is directly exposed to clients and overwrites forwarded client IP and protocol.
5. Open the HTTPS URL. In the signup form, expand **Set up the site administrator** and enter the bootstrap code to create the admin account. Visitors can create their own accounts without the code, including before admin setup. Verify login and password recovery with your SMTP configuration and check `/api/v1/system/health` through the HTTPS domain.

For one VM, leave the report worker inline or set `DESK_REPORT_WORKER=external` in both processes and run `npm --prefix backend run report-worker` as a second service. Run one report worker. It uses the same data directory and retries jobs through their existing persistent queue. Stop both services for a full backup or restore. Market importing and document indexing remain in the web process.

Linux service templates are in [deploy](../deploy). They assume the code is at `/opt/stock-desk`, Node at `/usr/bin/node`, environment variables in `/etc/stock-desk/service.env`, and an existing `stockdesk` system account. Install and enable the web unit, and enable the reports unit only in external mode.

## Render Free demo

Create a Node Web Service on the Free instance type. Leave Root Directory blank. Build with `npm run setup && npm run build` and start with `npm start -- --no-terminal`. Leave Render's assigned `PORT` alone. Set these environment variables in the Web Service:

```dotenv
NODE_VERSION=22.23.1
NPM_CONFIG_INCLUDE=dev
DESK_DEPLOYMENT=render
DESK_COOKIE_SECURE=1
DESK_BOOTSTRAP_TOKEN=replace-with-a-unique-random-secret
DESK_AI_MODE=free
DESK_AUTO_SYNC=1
```

Add `GROQ_API_KEY` and optionally `OPENROUTER_API_KEY` as backend secrets. Render supplies `RENDER_EXTERNAL_URL` and terminates HTTPS. The app validates that host and origin. The public API's IP-based limits may be shared by visitors behind the same proxy address. Configure `/api/v1/system/health` as the optional health check path. Open the assigned URL to create the first administrator with the setup code, then import sample market data from Data sources.

Render Free uses temporary disk storage and can sleep. Use demo accounts and sample data, and expect to recreate them after a reset. Report schedules only run while the server is awake. Delta Desk remains local.

If you host Delta Desk separately, set `VITE_TERMINAL_URL` to its HTTPS URL in the Research Desk Web Service and rebuild. Open **Paper trading** in the sidebar and choose **Open Delta Desk**.

## Backup and restore

The commands below cover the Research Desk market database, workspace databases, and optional Research Desk paper replay. Stop the app and worker first so the files represent the same point in time. Give each backup a new directory outside the live data directory.

```sh
npm --prefix backend run data -- backup /srv/backups/desk-2026-12-27
npm --prefix backend run data -- verify /srv/backups/desk-2026-12-27
npm --prefix backend run data -- restore /srv/backups/desk-2026-12-27 /var/lib/stock-desk-restored
```

The restore writes to a new directory. Test it with a separate instance and port, then point the three database environment variables at the restored directory if you need to switch over. Store encrypted backup copies off-host. Backups contain private data and session records. Back up the independent Delta Desk database and service secrets separately if you use them.

## Launch checks

- Confirm direct HTTP to port 8000 is unreachable from outside the VM. Confirm secure cookies and a successful same-origin write through Caddy.
- Check that two users cannot access each other’s watchlists, documents, conversations, reports, or broker profiles. Run `npm test` and `npm run test:smoke` before publishing a change.
- Monitor HTTPS health and error alerts. The app attaches `X-Request-Id` to responses and emits structured unexpected-error logs. Check report failures, the worker heartbeat, queue size and aggregate usage in Administration.
- Restore a backup into a fresh directory and confirm an account can sign in and see its saved data.

This setup is a single-instance beta. Admin MFA, multi-instance storage, server-side historical replay, and shared identity with Delta Desk need separate migrations. Keep the replay/terminal and public research account boundaries in mind when expanding the deployment.
