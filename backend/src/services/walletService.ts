import { PoolClient } from 'pg';
import { pool } from '../db/client';
import { Transaction } from '../types';
import { NotFoundError, UnprocessableError, ValidationError } from '../errors';

interface BalanceResult {
  wallet_id: string;
  balance: string;
}

interface WalletRow {
  id: string;
  user_id: string;
}

interface TransactionHistoryRow {
  id: string;
  type: string;
  amount: string;
  entry_amount: string;
  from_user_id: string | null;
  to_user_id: string | null;
  from_user_name: string | null;
  to_user_name: string | null;
  created_at: Date;
}

export async function getBalance(userId: string): Promise<BalanceResult> {
  const result = await pool.query<BalanceResult>(
    `SELECT w.id AS wallet_id, COALESCE(SUM(le.amount), 0)::text AS balance
     FROM wallets w
     LEFT JOIN ledger_entries le ON le.wallet_id = w.id
     WHERE w.user_id = $1
     GROUP BY w.id`,
    [userId]
  );

  if (result.rows.length === 0) {
    throw new NotFoundError('Wallet not found');
  }

  return result.rows[0];
}

export async function deposit(
  userId: string,
  amount: number,
  idempotencyKey?: string
): Promise<Transaction> {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const walletResult = await client.query<WalletRow>(
      'SELECT id FROM wallets WHERE user_id = $1 FOR UPDATE',
      [userId]
    );

    if (walletResult.rows.length === 0) {
      throw new NotFoundError('Wallet not found');
    }

    const walletId = walletResult.rows[0].id;

    const txResult = await client.query<Transaction>(
      `INSERT INTO transactions (type, idempotency_key, reference_wallet_id, amount)
       VALUES ('deposit', $1, $2, $3)
       ON CONFLICT (idempotency_key, reference_wallet_id) DO NOTHING
       RETURNING *`,
      [idempotencyKey ?? null, walletId, amount]
    );

    if (txResult.rows.length === 0) {
      // Idempotent replay — return the original transaction without side effects
      const existing = await client.query<Transaction>(
        'SELECT * FROM transactions WHERE idempotency_key = $1 AND reference_wallet_id = $2',
        [idempotencyKey, walletId]
      );
      await client.query('ROLLBACK');
      return existing.rows[0];
    }

    const transaction = txResult.rows[0];

    await client.query(
      'INSERT INTO ledger_entries (transaction_id, wallet_id, amount) VALUES ($1, $2, $3)',
      [transaction.id, walletId, amount]
    );

    await client.query('COMMIT');
    return transaction;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// ---------------------------------------------------------------------------
// Transfer helpers — extracted to keep transfer() readable and testable
// ---------------------------------------------------------------------------

async function lockWalletsOrdered(
  client: PoolClient,
  fromUserId: string,
  toUserId: string
): Promise<{ fromWallet: WalletRow; toWallet: WalletRow }> {
  // Lock both wallets in UUID order to prevent deadlocks.
  // Two opposite-direction transfers (A→B and B→A) will always acquire
  // locks in the same sequence, so one waits rather than deadlocking.
  const result = await client.query<WalletRow>(
    `SELECT w.id, w.user_id
     FROM wallets w
     WHERE w.user_id = ANY($1::uuid[])
     ORDER BY w.id
     FOR UPDATE`,
    [[fromUserId, toUserId]]
  );

  if (result.rows.length !== 2) {
    throw new NotFoundError('One or both wallets not found');
  }

  const fromWallet = result.rows.find((r) => r.user_id === fromUserId);
  const toWallet = result.rows.find((r) => r.user_id === toUserId);

  if (!fromWallet || !toWallet) {
    throw new NotFoundError('One or both wallets not found');
  }

  return { fromWallet, toWallet };
}

async function assertSufficientBalance(
  client: PoolClient,
  walletId: string,
  amount: number
): Promise<void> {
  const result = await client.query<{ balance: string }>(
    'SELECT COALESCE(SUM(amount), 0) AS balance FROM ledger_entries WHERE wallet_id = $1',
    [walletId]
  );
  const balance = parseFloat(result.rows[0].balance);

  if (balance < amount) {
    throw new UnprocessableError('Insufficient balance');
  }
}

async function insertTransferWithIdempotency(
  client: PoolClient,
  fromWallet: WalletRow,
  toWallet: WalletRow,
  amount: number,
  idempotencyKey?: string
): Promise<Transaction | null> {
  // ON CONFLICT atomically handles concurrent requests with the same key.
  // NULL idempotency_key values are always distinct in PostgreSQL, so
  // requests without a key are never deduplicated.
  const result = await client.query<Transaction>(
    `INSERT INTO transactions (type, idempotency_key, reference_wallet_id, counter_wallet_id, amount)
     VALUES ('transfer', $1, $2, $3, $4)
     ON CONFLICT (idempotency_key, reference_wallet_id) DO NOTHING
     RETURNING *`,
    [idempotencyKey ?? null, fromWallet.id, toWallet.id, amount]
  );

  return result.rows[0] ?? null;
}

// ---------------------------------------------------------------------------

export async function transfer(
  fromUserId: string,
  toUserId: string,
  amount: number,
  idempotencyKey?: string
): Promise<Transaction> {
  if (fromUserId === toUserId) {
    throw new ValidationError('Cannot transfer to yourself');
  }

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const { fromWallet, toWallet } = await lockWalletsOrdered(client, fromUserId, toUserId);

    await assertSufficientBalance(client, fromWallet.id, amount);

    const transaction = await insertTransferWithIdempotency(
      client, fromWallet, toWallet, amount, idempotencyKey
    );

    if (!transaction) {
      // Idempotent replay — return the original without side effects
      const existing = await client.query<Transaction>(
        'SELECT * FROM transactions WHERE idempotency_key = $1 AND reference_wallet_id = $2',
        [idempotencyKey, fromWallet.id]
      );
      await client.query('ROLLBACK');
      return existing.rows[0];
    }

    await client.query(
      `INSERT INTO ledger_entries (transaction_id, wallet_id, amount)
       VALUES ($1, $2, $3), ($1, $4, $5)`,
      [transaction.id, fromWallet.id, -amount, toWallet.id, amount]
    );

    await client.query('COMMIT');
    return transaction;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function getTransactions(
  userId: string,
  limit = 50,
  before?: string
): Promise<TransactionHistoryRow[]> {
  const params: (string | number)[] = [userId, Math.min(limit, 100)];
  const cursorClause = before ? `AND t.created_at < $3` : '';
  if (before) params.push(before);

  const result = await pool.query<TransactionHistoryRow>(
    `SELECT
       t.id,
       t.type,
       t.amount,
       le.amount AS entry_amount,
       w_from.user_id AS from_user_id,
       w_to.user_id AS to_user_id,
       u_from.name AS from_user_name,
       u_to.name AS to_user_name,
       t.created_at
     FROM wallets w
     JOIN ledger_entries le ON le.wallet_id = w.id
     JOIN transactions t ON t.id = le.transaction_id
     LEFT JOIN wallets w_from ON w_from.id = t.reference_wallet_id
     LEFT JOIN wallets w_to ON w_to.id = t.counter_wallet_id
     LEFT JOIN users u_from ON u_from.id = w_from.user_id
     LEFT JOIN users u_to ON u_to.id = w_to.user_id
     WHERE w.user_id = $1
     ${cursorClause}
     ORDER BY t.created_at DESC
     LIMIT $2`,
    params
  );

  return result.rows;
}
