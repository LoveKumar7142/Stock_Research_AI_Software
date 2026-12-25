# Data Contracts and State Machines

Companion to [architecture v1](README.md). These schemas describe implementation constraints and examples; they are not yet database migrations or an OpenAPI implementation.

## 1. Temporal and identity contract

Every external record must identify provider, instrument/entity, event time, received time, first-available time and ingestion version. Use timezone-aware UTC internally, rendering exchange-local time at the UI. Store corrections as new versions with effective/recorded timestamps.

For a historical decision at time `t`, use only versions whose availability to the simulated system is `<= t`. A publication timestamp alone is insufficient when a provider delivered a story later. Revised fundamentals and corrected bars must not silently replace the data used by an earlier forecast. Production training manifests specify both source-availability and system-observation assumptions; limitations in historical first-seen data must be declared.

Identifiers:

- `instrument_id`: stable internal ID, distinct from symbol, ISIN and a broker's mutable token.
- `account_id`, `environment`, `book_id`: mandatory on every trading record. Valid books initially are INTRADAY and INVESTMENT.
- `decision_id`: immutable snapshot and lineage root.
- `intent_id`: one logical trade action; generated once and persisted.
- `attempt_id`: one explicitly authorized external request attempt. A network timeout does not authorize a replacement attempt.
- `broker_order_id` and `broker_trade_id`: external references scoped by broker/account/session as required by provider uniqueness rules.
- `event_id`, `correlation_id`, `causation_id`: event deduplication and trace context.

Money uses `NUMERIC` or integer minor units with an explicit currency. Prices use exact decimal values and exchange tick validation. Quantities are integer units/lots. Features and prediction calculations may use floats, but they cannot directly debit funds or bypass checked rounding.

## 2. Data ownership and stores

| Data group | Core entities | Owner and storage |
| --- | --- | --- |
| Reference | instruments, broker mappings, calendars, bands, corporate actions, universe membership | Data process; effective-dated PostgreSQL records |
| Market history | raw batches, bars, gaps, feature snapshots, dataset manifests | Data process; immutable Parquet objects, manifest rows in PostgreSQL |
| Latest market | quote, event/arrival time, feed generation, session | Data/inference memory; rebuilt after restart; never order truth |
| Research | article metadata, event clusters, evidence spans, candidate reports | Research worker; PostgreSQL metadata and permitted source objects |
| Models | model versions, feature contracts, calibration, evaluation and promotion | Training creates draft; owner-controlled promotion; database plus private objects |
| Decisions | profile versions, outlooks, forecasts, rankings, policy versions | Prediction/decision process; immutable PostgreSQL rows |
| Account control | broker sessions, writer epoch, live activation, halt generation, risk config | Gateway/control authority; PostgreSQL and secret references |
| Trading | proposals, intents, reservations, attempts, broker orders, fills, ledger and reconciliation | Gateway only mutates financial state; PostgreSQL |
| Work/audit | jobs, outbox, inbox dedupe, audit events, alert receipts | Scoped roles and append-only app permissions |

Object keys are immutable and content-addressed or versioned. Commit a manifest only after object upload and hash verification. Failed uploads create no usable dataset; orphaned objects can be garbage-collected. S3 consistency does not create a transaction across an object and PostgreSQL, so the manifest is the publication boundary. [S3 consistency](https://docs.aws.amazon.com/AmazonS3/latest/userguide/Welcome.html).

Example prefixes: `market/provider/exchange/date/batch-hash.parquet`, `datasets/manifest-id/`, `models/model-version/`, `research/source-id/content-hash/`, `audit/date/`. Keep paper/live trading data in separate databases/buckets and IAM boundaries.

## 3. Forecast contract

Illustrative payload; values are schematic and not market forecasts. Monetary values are decimal strings.

```json
{
  "schema_version": "1",
  "decision_id": "decision-opaque-id",
  "environment": "paper",
  "instrument_id": "instrument-opaque-id",
  "profile_version": "profile-v3",
  "as_of": "2026-12-08T04:30:00Z",
  "available_data_cutoff": "2026-12-08T04:29:59Z",
  "forecast_type": "TARGET_BEFORE_STOP_OR_SESSION_END",
  "horizon_end": "2026-12-08T10:00:00Z",
  "expires_at": "2026-12-08T04:31:00Z",
  "model_bundle": "bundle-reviewed-v1",
  "feature_manifest": "manifest-hash",
  "research_report_id": "report-opaque-id",
  "research_policy_version": "research-v1",
  "probability": null,
  "calibration_status": "UNVALIDATED",
  "entry_range": {"lower": "200.00", "upper": "201.00"},
  "target": "204.00",
  "planned_stop": "198.00",
  "currency": "INR",
  "quantity": null,
  "net_scenarios": [],
  "status": "WAIT",
  "reason_codes": ["CALIBRATION_NOT_APPROVED"]
}
```

Session times are examples for the assumed market, not a hardcoded calendar. `quantity` and net scenarios require a permitted account simulation or final risk sizing; they can remain unavailable. A research report includes cited evidence IDs, contradictory findings, extraction/model versions, source cutoff and expiry. Each numerical probability must reference an approved label and calibration report. Evidence freshness rules vary by event/strategy; one universal news TTL is insufficient.

## 4. Order intent and risk contract

An intent proposal contains account/environment/book, decision lineage, instrument, side, purpose, order/product policy, quantity bounds, price bounds, expiry, stop/target policy and expected account/config generations. Purposes are OPEN, REDUCE, PROTECT, CANCEL or AMEND; the last two reference an existing order. Browser clients cannot directly set a broker order ID or claim that risk passed.

The gateway creates a `risk_decision` with PASS/BLOCK, rule version, quote snapshot and age, broker-state generation, funds/exposure/P&L before and after reservations, and reason codes. PASS is limited to the recorded bounds and validity interval. A later quantity increase or more expensive limit invalidates it.

For a BUY, reserve notional at the maximum allowed executable limit plus charges. For a SELL, reserve actual sellable quantity and account for all existing sell orders, holdings authorizations, settlement restrictions and manual broker activity. No assumption of reduce-only semantics is allowed unless the broker has verified support.

`intent_id` has a unique constraint per environment/account. `attempt_id` is unique; external tags are a short, collision-checked correlation encoding where supported. A tag is not a broker idempotency key. Maintain a durable full-ID mapping and never rely on the broker echoing arbitrary-length UUIDs.

Broker capability contract, confirmed before live use:

| Capability | Required adapter decision |
| --- | --- |
| Static IP/algo tags/limits | Registered egress, account eligibility, all order-message limits and credentials |
| Order support | Allowed LIMIT/stop variants, price protection, tick/lot/bands, product and session rules |
| Idempotency | Document native support if any; otherwise use UNKNOWN reconciliation with no blind replay |
| Order updates | Verified websocket/webhook/polling method, authenticity and loss recovery |
| Query history | Order/trade retention, session boundary and ability to resolve a timeout |
| Holdings exits | Settlement, eDIS/DDPI or other authorization; unattended exit eligibility |
| Protective lifecycle | Server-held duration, session persistence, partial-fill behavior and gap handling |
| Atomic exits | Verified OCO/reduce-only support or the conservative synthetic policy below |

Reservation release is explicit: an undispatched expired intent can release its reservation transactionally; a dispatched/unknown intent cannot release it just because its forecast expired. Reconcile filled notional and unfilled quantity against the reservation. Cancellation releases only the definitely cancelled remainder, allowing for late executions and fees. Book limits also roll up to the same account-level cap.

Use a balanced internal financial journal for cash, fees, asset cost and realized proceeds with immutable postings and compensating corrections. Quantity/lot movements are a separate checked subledger. Reservations are encumbrances, not realized cash expenditure. Broker funds, executions, holdings and contract-note charges are external reconciliation sources; do not silently edit postings to make totals agree. Corporate actions, dividends, deposits and withdrawals are explicit events. Intraday/long-term reporting must reconcile to account totals without double-counting the same holdings or income.

## 5. State machines

Intent states:

```mermaid
stateDiagram-v2
    [*] --> PROPOSED
    PROPOSED --> BLOCKED: risk rule fails
    PROPOSED --> EXPIRED: deadline passed
    PROPOSED --> APPROVED: reserve capital atomically
    APPROVED --> EXPIRED: not dispatched before expiry
    APPROVED --> DISPATCHING: durable send attempt
    DISPATCHING --> ACKNOWLEDGED: broker order identified
    DISPATCHING --> REJECTED: definitive rejection
    DISPATCHING --> UNKNOWN: timeout or crash
    UNKNOWN --> ACKNOWLEDGED: reconciliation identifies order
    UNKNOWN --> NOT_ACCEPTED: authoritative evidence
    ACKNOWLEDGED --> CLOSED: terminal broker state and fills reconciled
```

`ACKNOWLEDGED` links to an independent broker-order lifecycle: pending/open, partially filled, filled, cancel requested, cancelled or rejected. Cancel requested is not cancelled. A terminal cancellation can coexist with partial fills; the remaining position still needs protection. Late fills received after a cancel request are processed from deduplicated executions. Unknown or stale `DISPATCHING` is not requeued as a fresh submission.

`NOT_ACCEPTED` requires reliable broker-specific evidence, not simply absence from one poll. If absence cannot be established, leave UNKNOWN and quarantine. A replacement after definitive resolution is a new reviewed action with a new attempt/lineage and fresh risk checks, never an invisible retry.

Independent health dimensions:

| Dimension | States |
| --- | --- |
| Account entry permission | DISARMED, READY, HALTED |
| Broker synchronization | SYNCING, SYNCED, UNKNOWN |
| Protection per position | REQUIRED, REQUESTED, VERIFIED, DEGRADED |
| Feed | CONNECTING, FRESH, STALE, GAPPED, CLOSED_SESSION |

READY does not override STALE/UNKNOWN/DEGRADED. A rejected stop changes protection state, not the fact that a position exists. Return to READY requires reconciliation and explicit recovery policy; not every transient event requires a new human approval, but daily-loss/unknown-writer incidents do.

## 6. Partial fills, stop/target races and book allocation

Deduplicate each fill using the strongest broker execution identifier. Update cumulative filled quantity monotonically while retaining corrections as explicit compensating events. Do not derive fills by summing repeated cumulative order updates. On conflicting updates, reconcile order history/tradebook rather than force an arbitrary status sequence.

After each confirmed fill, calculate uncovered quantity. Submit or amend a broker-held protective exit only for the verified filled quantity, incorporating outstanding protection. Measure the time between fill and VERIFIED protection. There is an unavoidable exposure window if the broker cannot attach atomic protection. A proposed two-second alarm is not a guaranteed protection or fill SLA.

For v1 without verified atomic OCO/reduce-only support, keep one broker-held stop and evaluate profit-taking locally. On a target: cancel the stop, confirm cancellation and any late fills, reconcile remaining sellable quantity, then submit the target exit. If cancellation is unknown, do not submit a competing sell. During the cancellation/replacement gap the position is temporarily unprotected; alert and bound the operation, without pretending that the bound guarantees an exit. A protective-stop fill wins over a pending target intention. If this trade-off is unacceptable, choose a broker with certified atomic exit capability before live rollout.

Trailing-stop changes tighten protection only under the approved policy and broker rate limits; failed amendments retain the previously verified order state until reconciled.

Broker positions/holdings may net strategies. Initially assign one economic instrument/ISIN exclusively to one book at a time, including its exchange mappings. A second book cannot open it until the first book's orders/positions are cleared and reconciled. This avoids pretending the broker maintains separate holdings for strategies. Future overlapping allocations require a tested lot ledger and sell-allocation policy. Unknown/manual trades block new entries until imported or resolved; automatic unrequested liquidation of manual holdings is prohibited.

## 7. Transactions, jobs and replay

Use database jobs for research/retrieval/backfills with `available_at`, deadline, attempts, leased-until, heartbeat and terminal reason. Claim jobs with `FOR UPDATE SKIP LOCKED`; leased jobs can be retried only when their operations are idempotent. This pattern is suitable for a queue-like workload, not a globally consistent market snapshot. [PostgreSQL SELECT locking](https://www.postgresql.org/docs/18/sql-select.html).

Business-state transitions and outbox rows commit together. Consumers maintain an inbox uniqueness key and commit their effects/checkpoint atomically. A wake-up notification is optional; polling the durable table is the fallback. Retry backoff has maximum attempts and dead-letter review. Expired research cannot produce a tradable report.

Trading attempts have a different retry policy from research jobs: side effects are not redelivered merely because a worker lease expired. Only the active gateway dispatches them and resolves stale attempts. Do not claim end-to-end exactly-once delivery. The achievable contract is durable intent plus idempotent internal effects, single-writer dispatch and conservative external reconciliation.

Lock order: account control/risk → instrument allocation → reservations/order aggregates. Retry aborted database transactions only before broker calls, with bounded jitter. Retrying a transaction after a serialization failure does not authorize replaying an external side effect. [PostgreSQL isolation](https://www.postgresql.org/docs/18/transaction-iso.html).

## 8. Control APIs

| Endpoint concept | Contract |
| --- | --- |
| `POST /profiles` | Create immutable profile version; validate ranges and horizon |
| `POST /research-runs` | Idempotent run request; return run ID, not a trading acknowledgement |
| `GET /runs/{id}` | Initial/revised candidates, evidence, forecasts and health |
| `GET /portfolio` | Reconciled broker positions, book allocations, mark freshness and P&L |
| `POST /live-activations` | Owner MFA/session check, approved bundles/config, readiness, explicit capped activation |
| `POST /controls/halt` | Persist halt generation and block new dispatch; show in-flight requests separately |
| `POST /controls/cancel-entries` | Authorized cancel requests with per-order completion status |
| `POST /controls/liquidate` | Explicit close-only plan for owned/selected exposure; no guarantee of fill |
| `GET /operations/{id}` | Progress/failures for emergency and long-running commands |
| `GET /audit/{decision_id}` | Versioned lineage, risk decisions, attempts and executions |

State-changing API requests require owner authorization, schema validation, a unique command/idempotency key and optimistic config version. Reusing a key with a different payload returns conflict. Responses distinguish command accepted, gateway-applied, broker-acknowledged and actually filled. The API must not show a kill action as effective until its durable state is visible to the gateway; already in-flight network requests remain a reconciliation concern.

Broker login uses the official redirect/authorization flow. A dedicated credential callback handler exchanges the short-lived authorization result and writes the resulting session to the secret store; no research/API response exposes it. Restrict handler IAM to the necessary secret path, validate redirect state, and ensure only the gateway role can read/decrypt the live session. Authentication/refresh procedures are broker-specific and may require owner MFA; neither scheduled jobs nor UI automation may bypass it.

## 9. Retention and audit

Proposed defaults, subject to provider rights and jurisdiction: 7 days hot raw ticks then compact/archive or delete; minute/daily features according to training coverage; 90 days operational logs; decision, order, fill and configuration evidence according to an agreed financial-record policy. Keep hashes/metadata only when full article retention is prohibited. Licence expiry may require removal from retrieval and derived datasets; maintain deletion lineage.

App roles cannot update/delete audit history. Export checksummed audit batches to a separate restricted bucket; stronger retention locks are an additional configured control, not a claim that database rows are tamper-proof. Record administrative access and backup restore actions. Secret values and full brokerage tokens never enter payloads or audit exports.
