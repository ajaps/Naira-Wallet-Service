-- Drop the global unique constraint on idempotency_key and replace with a
-- per-wallet scoped constraint. This prevents cross-user key collisions where
-- two different users submitting the same key would incorrectly conflict.
ALTER TABLE transactions
  DROP CONSTRAINT IF EXISTS transactions_idempotency_key_key;

ALTER TABLE transactions
  ADD CONSTRAINT transactions_idempotency_key_wallet_unique
  UNIQUE (idempotency_key, reference_wallet_id);

-- Prevent zero-amount ledger entries, which would indicate a service bug
-- (e.g. a sign flip that accidentally credits both parties).
ALTER TABLE ledger_entries
  ADD CONSTRAINT ledger_entries_amount_nonzero
  CHECK (amount != 0);

-- Index to support ORDER BY t.created_at DESC in getTransactions efficiently.
CREATE INDEX IF NOT EXISTS idx_transactions_created_at
  ON transactions(created_at DESC);
