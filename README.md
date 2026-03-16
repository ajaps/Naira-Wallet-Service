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

The backend is a **standalone REST API** — it can be consumed by the React frontend, Postman, a mobile app, or any HTTP client. The frontend is not coupled to the backend.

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
api_key*       created_at        idempotency_key      wallet_id (FK)
created_at                       reference_wallet_id  amount  ← signed (+/-)
                                 counter_wallet_id    created_at
                                 amount
                                 created_at
```

\* `api_key` stores a SHA-256 hash — the plaintext is never persisted.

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

Clients may send an `Idempotency-Key` header. Before executing, the service checks whether a transaction with that key already exists. If so, it returns the original result without re-executing. This prevents duplicate submissions (e.g., a network retry that reaches the server twice).

### 5. Numeric Precision

All monetary amounts are stored as `NUMERIC(20, 8)` in PostgreSQL, which avoids floating-point rounding errors inherent to IEEE 754 doubles. The API accepts and returns amounts as strings to preserve full precision.

### 6. Duplicate Name Prevention

A `UNIQUE INDEX ON users (LOWER(name))` enforces case-insensitive uniqueness at the database level. "Emeka" and "emeka" are treated as the same user.

## Security

| Layer | Measure |
| --- | --- |
| **HTTP headers** | `helmet` sets `X-Content-Type-Options`, `X-Frame-Options`, `Strict-Transport-Security`, and more on every response |
| **Rate limiting** | Global: 200 req/15 min · Account creation: 10 req/hr · Wallet ops: 60 req/min. Enforced in production only; disabled in development and test. |
| **API key hashing** | ⚠️ Keys are currently stored in plaintext for development simplicity — see [Before Deploying to Production](#before-deploying-to-production). |
| **Payload cap** | `express.json({ limit: '10kb' })` rejects oversized request bodies |
| **CORS** | All origins allowed in development (Postman, mobile, etc.). In production, set `ALLOWED_ORIGINS` to restrict to known frontends. |
| **Input validation** | All request bodies validated with Zod schemas before reaching service logic |
| **Idempotency** | `Idempotency-Key` header + DB unique constraint prevents duplicate financial operations |

## Before Deploying to Production

The following shortcuts were made intentionally for development simplicity. Each should be addressed before a production release:

- **Hash API keys** — keys are currently stored in plaintext. Before deploying, store `SHA-256(key)` instead and compare using `crypto.timingSafeEqual`. A plaintext DB leak would expose all credentials directly.
- **Set `ALLOWED_ORIGINS`** — CORS currently allows all origins. Set the `ALLOWED_ORIGINS` env var to your frontend's domain.
- **Enable rate limiting** — set `RATE_LIMIT_ENABLED=true` (or remove the env var; it defaults to enabled). Back it with Redis (`rate-limit-redis`) so limits are shared across multiple API instances.
- **Use short-lived JWTs** — the current single API key per user has no expiry and cannot be rotated without deleting the user. Replace with JWT access tokens + refresh tokens.
- **Add HTTPS** — terminate TLS at the load balancer or reverse proxy. `helmet`'s `Strict-Transport-Security` header only has effect over HTTPS.

## Assumptions

1. **Currency**: Single-currency (NGN — Nigerian Naira). Multi-currency would require exchange rates and currency columns.
2. **Authentication**: One API key per user, issued at creation. Production would use short-lived JWTs with refresh tokens.
3. **Deposits**: No external payment gateway — deposits are trusted (e.g., called by a payment processor webhook).
4. **Amounts**: Amounts are in NGN (Nigerian Naira) with up to 8 decimal places. Negative balances are not permitted.
5. **User identity**: Users are identified by UUID. No email/password login in this version.

## How to Run Locally

### Prerequisites

- Node.js 18+
- Docker and Docker Compose (for PostgreSQL)

### 1. Start PostgreSQL(with or without docker)

With Docker
```bash
docker-compose up -d

Or

docker compose up -d
```

Without Docker(replace username in DATABASE_URL env with your os username)
```bash
 brew services start postgresql

 Or

 net start postgresql-x64-15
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
cd .. # if current directory is the backend folder
cd frontend
npm install
npm run dev        # starts on http://localhost:3000
```

### 4. Open the app

Navigate to [http://localhost:3000](http://localhost:3000).

**Quick start flow:**

1. Click **Create User** → enter a name → wallet is created and you are logged in automatically
2. Click **Deposit** → add funds to your wallet
3. Create a second user (open another browser tab or use Postman)
4. Click **Transfer** → send funds to the second user
5. Click **Balance** or **History** to verify

### Running tests

The test suite uses [Vitest](https://vitest.dev/) + [Supertest](https://github.com/ladjs/supertest) and runs against a real PostgreSQL database (no mocks).

```bash
cd backend
npm test
```

Rate limiting is automatically disabled during tests via the `RATE_LIMIT_ENABLED=false` environment variable (set in the `test` script in `package.json`).

**What the 17 tests cover:**

| Category | Scenarios |
| -------- | --------- |
| **Duplicate names** | Exact match, case-insensitive match, trimmed whitespace, different name succeeds |
| **Deposit accuracy** | Amount stored and returned matches exactly |
| **Transfer** | Funds conserved (sender debited, receiver credited), insufficient balance rejected, self-transfer rejected |
| **Idempotency** | Duplicate deposit key is a no-op, duplicate transfer key is a no-op |
| **Atomicity** | Mid-transaction failure rolls back completely — no partial state committed |
| **Concurrency** | 10 simultaneous overdraft attempts — only one succeeds; 100 concurrent deposits all land correctly; bidirectional transfers don't deadlock; sequential drain to zero |

To run in watch mode during development:

```bash
cd backend
npx vitest
```

## Using the API directly (Postman / curl / mobile)

The backend is a standalone REST API on `http://localhost:3001`. Rate limiting is disabled in development so you can test freely.

**Authentication flow:**

```bash
# 1. Create a user — the response contains your API key (shown once)
curl -X POST http://localhost:3001/users \
  -H "Content-Type: application/json" \
  -d '{"name": "Emeka Okafor"}'

# Response:
# { "data": { "user": { "id": "...", "name": "Emeka Okafor", "api_key": "<plaintext-key>" } } }

# 2. Use the key as a Bearer token on all subsequent requests
curl http://localhost:3001/wallet/<user_id>/balance \
  -H "Authorization: Bearer <plaintext-key>"
```

### API Reference

| Method | Endpoint | Auth | Description |
| ------ | -------- | ---- | ----------- |
| `POST` | `/users` | — | Create user + wallet |
| `GET` | `/users` | — | List all users |
| `POST` | `/wallet/deposit` | ✓ | Deposit funds |
| `POST` | `/wallet/transfer` | ✓ | Transfer between users |
| `GET` | `/wallet/:user_id/balance` | ✓ | Get current balance |
| `GET` | `/wallet/:user_id/transactions` | ✓ | Get transaction history |

**Optional header for deposit and transfer:**

```
Idempotency-Key: <unique-string>
```

### Request / Response examples

#### POST /users

```json
// Request
{ "name": "Emeka Okafor" }

// Response 201
{
  "success": true,
  "data": {
    "user": { "id": "...", "name": "Emeka Okafor", "api_key": "<save this>" },
    "wallet": { "id": "...", "created_at": "..." }
  }
}
```

#### POST /wallet/deposit

```json
// Request  (Authorization: Bearer <api_key>)
{ "user_id": "...", "amount": 5000 }

// Response 201
{ "success": true, "data": { "id": "...", "type": "deposit", "amount": "5000.00000000", ... } }
```

#### POST /wallet/transfer

```json
// Request  (Authorization: Bearer <api_key>)
{ "from_user_id": "...", "to_user_id": "...", "amount": 1000 }

// Response 201
{ "success": true, "data": { "id": "...", "type": "transfer", "amount": "1000.00000000", ... } }
```

#### GET /wallet/:user_id/balance

```json
// Response 200
{ "success": true, "data": { "wallet_id": "...", "balance": "4000.00000000", "user_id": "..." } }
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
- **Rate limiting at scale**: Use Redis-backed rate limiting (e.g., `rate-limit-redis`) to share counters across multiple API instances.

### Infrastructure

- **Multi-AZ deployment**: Primary database in multiple availability zones with automatic failover (e.g., Amazon RDS Multi-AZ).
- **CDN**: Serve the frontend from a CDN (CloudFront/Cloudflare).
- **Auto-scaling**: App servers scale horizontally based on CPU/request-rate metrics.

### Monitoring and Observability

- **Structured logging**: JSON logs with correlation IDs (trace each request end-to-end).
- **Metrics**: Track `p50/p95/p99` latency for deposit/transfer endpoints, error rates, queue depths.
- **Alerts**: Page on-call if transfer error rate > 0.1% or p99 latency > 2s.
- **Reconciliation job**: Nightly job that verifies `SUM(ledger_entries)` matches expected totals and flags discrepancies for investigation.
