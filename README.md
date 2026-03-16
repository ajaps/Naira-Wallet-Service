# NairaWallet

A full-stack Nigerian fintech wallet service built with Node.js (TypeScript), PostgreSQL, and React. Supports NGN deposits, peer-to-peer transfers, and transaction history.

## System Architecture

```
┌─────────────────┐     HTTP      ┌──────────────────────┐     SQL     ┌──────────────┐
│  React Frontend │ ────────────► │  Express REST API     │ ──────────► │  PostgreSQL  │
│  (Vite, port    │               │  (Node.js/TypeScript, │             │  (ledger-    │
│   3000)         │               │   port 3001)          │             │   based)     │
└─────────────────┘               └──────────────────────┘             └──────────────┘
```

### Backend Layers

- **Routes** — Input validation (Zod), auth enforcement, HTTP response formatting
- **Services** — Business logic, transaction management, locking strategy
- **DB** — PostgreSQL connection pool (node-postgres)

### Data Model

```
users          wallets           transactions         ledger_entries
─────────      ───────           ────────────         ──────────────
id (PK)        id (PK)           id (PK)              id (PK)
name           user_id (FK)      type                 transaction_id (FK)
api_key        created_at        idempotency_key      wallet_id (FK)
created_at                       reference_wallet_id  amount  ← signed (+/-)
                                 counter_wallet_id    created_at
                                 amount
                                 created_at
```

**Key invariant**: Wallet balance = `SUM(ledger_entries.amount) WHERE wallet_id = ?`. The balance is never stored — always derived.

## Key Design Decisions

### 1. Double-Entry Ledger

Balances are derived from ledger entries, never stored directly. Each transaction produces immutable ledger rows:
- **Deposit**: one credit entry (+amount) for the receiving wallet
- **Transfer**: one debit entry (-amount) for the sender, one credit entry (+amount) for the receiver

This means the audit trail is complete and self-consistent. Re-computing the balance at any point in time is always possible.

### 2. Pessimistic Locking for Concurrency

Transfers use `SELECT FOR UPDATE` to lock wallet rows before reading the balance or writing ledger entries. To prevent deadlocks when two concurrent transfers involve the same pair of wallets (in opposite directions), wallets are always locked in ascending UUID order:

```sql
SELECT id, user_id FROM wallets
WHERE user_id = ANY($1::uuid[])
ORDER BY id          -- consistent lock ordering prevents deadlocks
FOR UPDATE
```

This ensures two conflicting transactions acquire locks in the same sequence, so one blocks and waits rather than deadlocking.

### 3. ACID Transactions

Every deposit and transfer runs inside a PostgreSQL transaction (`BEGIN`/`COMMIT`/`ROLLBACK`). If anything fails mid-operation (network error, constraint violation, insufficient funds), the entire transaction rolls back — no partial state is committed.

### 4. Idempotency Keys

Clients may send an `Idempotency-Key` header. Before executing, the service checks whether a transaction with that key already exists. If so, it returns the original result without re-executing. This prevents duplicate submissions (e.g., network retry that reaches the server twice).

### 5. API Key Authentication

On user creation, a 64-character random API key is generated and returned (shown once). Clients include it as `Authorization: Bearer <api_key>` on all wallet operations. This is a simplified approach appropriate for a take-home project; production would use short-lived JWTs with refresh tokens.

### 6. Numeric Precision

All monetary amounts are stored as `NUMERIC(20, 8)` in PostgreSQL, which avoids floating-point rounding errors inherent to IEEE 754 doubles. The API accepts and returns amounts as strings to preserve full precision.

## Assumptions

1. **Currency**: Single-currency (NGN — Nigerian Naira). Multi-currency would require exchange rates and currency columns.
2. **Authentication**: One API key per user, issued at creation. Production would use OAuth/JWT.
3. **Deposits**: No external payment gateway — deposits are trusted (e.g., called by a payment processor webhook).
4. **Amounts**: Amounts are in NGN (Nigerian Naira) with up to 8 decimal places. Negative balances are not permitted.
5. **User identity**: Users are identified by UUID. No email/password login in this version.

## How to Run Locally

### Prerequisites

- Node.js 18+
- Docker and Docker Compose (for PostgreSQL)

### 1. Start PostgreSQL

```bash
docker-compose up -d
```

### 2. Set up the backend

```bash
cd backend
cp .env.example .env
npm install
npm run migrate    # creates tables
npm run dev        # starts on http://localhost:3001
```

### 3. Set up the frontend

```bash
cd frontend
npm install
npm run dev        # starts on http://localhost:3000
```

### 4. Open the app

Navigate to [http://localhost:3000](http://localhost:3000).

**Quick start flow:**
1. Click **Create User** → enter a name → wallet is created and you're logged in
2. Click **Deposit** → add funds to your wallet
3. Create a second user in another browser tab
4. Click **Transfer** → send funds to the second user
5. Click **Balance** or **History** to verify

### API Reference

All wallet endpoints require `Authorization: Bearer <api_key>`.

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/users` | Create user + wallet |
| `GET` | `/users` | List all users |
| `POST` | `/wallet/deposit` | Deposit funds |
| `POST` | `/wallet/transfer` | Transfer between users |
| `GET` | `/wallet/:user_id/balance` | Get current balance |
| `GET` | `/wallet/:user_id/transactions` | Get transaction history |

**Optional header for all POST wallet endpoints:**
```
Idempotency-Key: <unique-string>
```

## Scaling to 10 Million Transactions Per Day

10M transactions/day ≈ **116 TPS on average**, with peaks likely 5–10× higher (~600–1200 TPS). Here's how I'd scale this system:

### Database

- **Read replicas**: Direct balance and history reads to PostgreSQL read replicas. Writes (deposits, transfers) go to the primary.
- **Partitioning**: Partition `ledger_entries` by `created_at` (monthly ranges). Older partitions can be archived to cold storage.
- **Materialized balance cache**: For high-read scenarios, maintain a `wallet_balances` table updated by triggers or asynchronously. Reads become O(1) instead of a full SUM. The ledger remains the source of truth for reconciliation.
- **Connection pooling**: Use PgBouncer in transaction mode to multiplex thousands of app connections onto a smaller pool of PostgreSQL connections.

### Application Layer

- **Horizontal scaling**: Run multiple stateless API instances behind a load balancer (e.g., AWS ALB). Each instance connects to the database via PgBouncer.
- **Optimistic locking for deposits**: Since deposits don't require cross-wallet coordination, they can use an optimistic approach (version counter) instead of pessimistic locking, reducing contention.

### Asynchronous Processing

- **Message queue (Kafka/SQS)**: For non-time-critical operations (notifications, audit logging, analytics), publish events to a queue and process them asynchronously. Transfers themselves stay synchronous for immediate consistency guarantees.
- **Idempotent workers**: Background consumers process ledger entries for reporting/aggregation.

### Caching

- **Redis for balance cache**: Cache computed balances with a short TTL (e.g., 1–2 seconds) or invalidate on write. Acceptable for display purposes; ledger is always the authoritative source.
- **Rate limiting**: Use Redis to enforce per-user rate limits on transfer/deposit endpoints.

### Infrastructure

- **Multi-AZ deployment**: Primary database in multiple availability zones with automatic failover (e.g., Amazon RDS Multi-AZ).
- **CDN**: Serve the frontend from a CDN (CloudFront/Cloudflare).
- **Auto-scaling**: App servers scale horizontally based on CPU/request-rate metrics.

### Monitoring and Observability

- **Structured logging**: JSON logs with correlation IDs (trace each request end-to-end).
- **Metrics**: Track `p50/p95/p99` latency for deposit/transfer endpoints, error rates, queue depths.
- **Alerts**: Page on-call if transfer error rate > 0.1% or p99 latency > 2s.
- **Reconciliation job**: Nightly job that verifies `SUM(ledger_entries)` matches expected totals and flags discrepancies for investigation.
