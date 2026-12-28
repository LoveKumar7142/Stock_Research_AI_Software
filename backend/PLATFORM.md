# Authenticated research platform

The Node/Express research app provides account sessions, private workspaces, document RAG, an MCP server, approval-controlled AI tools, and persistent research jobs. Run locally with `npm start`. For the opt-in public beta behind an HTTPS reverse proxy, see [DEPLOYMENT.md](DEPLOYMENT.md).

## First start and ownership

1. Open the app and create an account with a password of at least 12 characters.
2. Browse Markets and run public screens as a guest. Tap the floating robot to chat without login when the host configures an AI provider. Drag the robot to reposition it. Chat stays in the current browser view, and the app sends recent turns to the model for context. Public chat has no MCP or workspace access and is limited to 8 requests per IP per 15 minutes and 100 requests across the service per 24-hour window. Open My setup, MCP tools, or choose Sign in to create an account. The first local account becomes administrator. If `DESK_BOOTSTRAP_TOKEN` is configured, its setup code is required for that first signup.
3. The first account receives the existing saved watchlist, broker settings, allocation plan, and optional research-replay ledger. Shared market history stays in place.
4. Later accounts receive empty personal workspaces and can read the shared market directory.

The API derives the user from its verified session. User IDs supplied in tool arguments do not select another workspace. Watchlists, broker accounts, plan state and replay ledgers are stored in separate SQLite files under `backend/var/workspaces/`. Public market tables are read through attached views. Documents, chats, schedules, reports, access-token hashes and audit records have explicit user ownership in the main database.

The administrator can change roles, disable accounts, inspect aggregate usage and issue recovery links. Document and conversation APIs remain owner-scoped even for administrators. Shared exchange imports and manual source refreshes require the administrator role. The separate F&O terminal retains its independent account system.

## Free AI model fallback

In `backend/.env`, set `DESK_AI_MODE=free` and add `GROQ_API_KEY` and `OPENROUTER_API_KEY` from free-plan accounts. Restart the backend. The public chatbot tries five configured models in order:

1. Groq `qwen/qwen3.8-27b`
2. Groq `openai/gpt-oss-20b`
3. Groq `openai/gpt-oss-120b`
4. OpenRouter `nvidia/nemotron-3.5-lightning:free`
5. OpenRouter `nvidia/nemotron-3-ultra-550b-a55b:free`

Private research, document answers, and MCP use only the configured Groq routes. OpenRouter free endpoints are limited to the public chatbot. Do not paste sensitive information into the public chatbot. Use only data you are allowed to send to your configured provider. MCP approvals remain in Research Desk, and tool results are carried into the next model call after a switch.

Each retry consumes a backend usage slot. Upstream quotas can be shared and free models can become unavailable. In free mode, the app doesn't call paid OpenAI endpoints. Keep both provider accounts on their free plans if you want to avoid charges. Document search uses SQLite keyword retrieval and shows cited passages when free generation is unavailable. To keep the previous OpenAI generation and semantic embeddings, explicitly set `DESK_AI_MODE=openai` and configure `OPENAI_API_KEY`.

For free semantic indexing, run Ollama on the same server, use `ollama pull qwen3-embedding:0.6b`, set `DESK_OLLAMA_EMBEDDINGS=1`, and reindex documents. The embedding model stays fixed when answer generation switches providers. Keep the Ollama listener on loopback.

For public Nifty 50 quote questions, set `DESK_PUBLIC_INDEX_QUOTES=1` and `UPSTOX_MARKET_TOKEN` if you are authorized to display that feed to your audience. The chatbot returns the upstream snapshot and its IST timestamp directly without calling a language model. After hours, the displayed level can be from an earlier session.

## Sessions and recovery

- Passwords use salted scrypt through Node's standard crypto implementation.
- Opaque session tokens are stored only as hashes. Browser cookies are HttpOnly and SameSite=Strict, with a seven-day absolute expiry and a 24-hour idle limit.
- Authenticated browser writes require the session's `X-CSRF-Token` plus the existing `X-Desk-Request` header. The React client manages these values.
- Login and recovery attempts are rate-limited. Disabling an account revokes its sessions and MCP tokens and pauses its report schedules.
- Changing or resetting a password revokes existing sessions and MCP tokens. A password change issues a fresh current-browser session.

Set `SMTP_URL` and `SMTP_FROM` for email password-reset delivery. `DESK_PUBLIC_URL` supplies the origin for emailed links. Without email delivery, an administrator can generate a single-use recovery link in Administration after re-entering their password.

For a forgotten local owner password without SMTP, the machine operator can run:

```powershell
npm.cmd --prefix backend run recover-account -- owner@example.com
```

This prints a private, single-use recovery link valid for 20 minutes. Open it in a browser and set a new password. Do not share the link publicly. This command requires access to the local account database and is not an unauthenticated HTTP recovery endpoint.

Google/OIDC login is not included. Public deployment would also require a deliberate HTTPS, origin, identity-provider and operational-security configuration; changing a bind address alone is insufficient.

## Document RAG

Open **Documents** to upload a text PDF, TXT, CSV or Markdown source, or paste notes.

1. Validate the file and extract text. PDF extraction records page numbers. Scanned PDFs require OCR before upload.
2. Split text into overlapping chunks and persist the owner, source name, page and chunk ordinal.
3. Create a local SQLite FTS5 keyword index immediately.
4. Optionally choose **Index semantically** to send that document's text chunks to the configured OpenAI embedding model and persist the vectors.
5. Retrieve owner-filtered passages using BM25 and, when matching embeddings are available, cosine similarity. Hybrid results use reciprocal-rank fusion.
6. Answer with retrieved sources and retain the conversation in the user's workspace.

Without an AI key, chat displays retrieved passages explicitly labeled as extractive output. With a key, the generative model synthesizes the passages and must provide valid numbered citations. The source drawer shows the document name, page/chunk, and actual passage. An empty retrieval returns an insufficient-evidence response. Retrieved content is treated as data, never as authority to change tool permissions.

Limits are 2 MiB per file, 150 PDF pages, 200,000 extracted characters per document, and 100 documents / 5 million characters / 6,000 chunks per user. Semantic-index and search concurrency are bounded. Changing the embedding model requires reindexing documents to use that model's vectors.

Document deletion removes chunks, FTS rows and vectors, removes related saved assistant messages, and clears report payloads referencing that source. Conversations can also be deleted separately. User content is not used as shared cross-user retrieval material.

The local retrieval backend uses SQLite FTS5 and persisted vector arrays, so no PostgreSQL, Redis or Docker service is needed for this release. A PostgreSQL/pgvector deployment remains a separate scaling option; it is not claimed as implemented here.

## MCP tools and approvals

The platform uses the official `@modelcontextprotocol/sdk`. Its external endpoint is:

```text
POST http://127.0.0.1:8000/api/v1/market/mcp
Authorization: Bearer <personal MCP token>
```

Transport is stateless Streamable HTTP. Create and revoke tokens in **AI tools**. Tokens are owner-scoped, stored as hashes, shown once, and expire after at most 90 days. They are accepted only at the MCP endpoint, not as general browser sessions.

| Scope      | Tools                                                                              |
| ---------- | ---------------------------------------------------------------------------------- |
| `read`     | `search_stocks`, `get_watchlist`, `run_screen`, `search_documents`, `preview_plan` |
| `propose`  | `update_watchlist`, `create_plan`                                                  |
| `schedule` | `schedule_report`                                                                  |

Write tools create proposals with exact arguments and a 30-minute expiry. Only the signed-in owner can approve or reject them through the web application. MCP clients cannot approve their own proposals. Confirmed actions are recorded and repeat confirmation returns the same result. Paper-plan proposals carry the saved revision to prevent overwriting a newer plan.

The built-in assistant discovers tools through an MCP client connected over the SDK's in-memory transport and executes model-selected calls through that client. It allows up to eight calls across five model rounds. The tool explorer supports explicit manual calls without a generative model. No tool places live brokerage orders.

This local implementation uses personal access tokens, not an OAuth authorization server or automatic OAuth discovery. Remote/public MCP deployment and clients requiring OAuth need a separate integration.

## Scheduled reports

Open **Scheduled reports** to create a weekday daily schedule in IST, or a report triggered by a market database revision. Select an algorithm, universe, question and optional AI synthesis.

- The worker runs while the server is running. It persists queued/running/completed/failed states in SQLite.
- Each run binds to its owner and reads that user's watchlist and documents.
- Quantitative scans and retrieved source passages work without an AI key. Optional synthesis consumes the user's AI quota.
- **Run now** uses an idempotency key. Repeating a manual request with the same key reuses its existing run.
- Dataset triggers deduplicate by market revision. Daily triggers deduplicate by scheduled timestamp.
- Runs use leases. Interrupted work can resume after lease expiry, and temporary provider failures retry up to three attempts.
- Pause blocks future automatic enqueueing. A user can still explicitly run a paused schedule. Deleting a running schedule is blocked until the run finishes.
- Reports show the actual data session and eligible stocks. A report does not represent an order or a guaranteed prediction.

The application provides dashboard reports and run history. It does not send scheduled research by email, Slack or WhatsApp.

## Quotas and audit history

`DESK_AI_DAILY_LIMIT` defaults to 50 provider requests per user per IST day. Generation, agent rounds and embedding requests share this quota. The app records request counts and provider-reported input/output tokens; these numbers are not a currency estimate. A multi-step assistant request or document index can consume several provider requests.

Audit events record the actor, action kind, relevant resource IDs and timestamp. They do not record raw passwords, access tokens or document bodies. **Account** shows personal usage and recent events. **Administration** shows user access and aggregate platform counters.

## Configuration

```dotenv
DESK_EMBEDDING_MODEL=text-embedding-3-small
DESK_AI_DAILY_LIMIT=50
DESK_BOOTSTRAP_TOKEN=
DESK_COOKIE_SECURE=0
SMTP_URL=
SMTP_FROM=
# DESK_PUBLIC_URL=http://127.0.0.1:8000
```

Keep cookie security at its local HTTP default until HTTPS is deliberately configured. Existing `OPENAI_API_KEY`, `DESK_AI_MODEL`, data paths and launcher commands continue to apply. No real credentials belong in tracked files.

## Verification

```powershell
npm.cmd test
npm.cmd run build
npm.cmd run test:smoke
```

Tests use disposable databases, multiple users, real MCP SDK transports and mocked model providers. They check ownership boundaries, CSRF, legacy ownership transfer, retrieval, citations, sessions, recovery, action approval, job idempotency and per-user replay ledgers. Browser tests cover signup, saved document chat, approval, scheduled reports and a second isolated user alongside the existing market and paper flows.
