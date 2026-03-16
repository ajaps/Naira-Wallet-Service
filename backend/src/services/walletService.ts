import { pool } from '../db/client';
import { Transaction } from '../types';
import { NotFoundError, UnprocessableError, ValidationError } from '../errors';

interface BalanceResult {
  wallet_id: string;
  balance: string;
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
  // Balance is always derived from ledger entries — never stored directly.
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

    // Idempotency check: return existing result if key already used
    if (idempotencyKey) {
      const existing = await client.query<Transaction>(
        'SELECT * FROM transactions WHERE idempotency_key = $1',
        [idempotencyKey]
      );
      if (existing.rows.length > 0) {
        await client.query('ROLLBACK');
        return existing.rows[0];
      }
    }

    // Lock the wallet row to prevent concurrent modifications
    const walletResult = await client.query(
      'SELECT id FROM wallets WHERE user_id = $1 FOR UPDATE',
      [userId]
    );

    if (walletResult.rows.length === 0) {
      throw new NotFoundError('Wallet not found');
    }

    const walletId: string = walletResult.rows[0].id;

    // Record the transaction
    const txResult = await client.query<Transaction>(
      `INSERT INTO transactions (type, idempotency_key, reference_wallet_id, amount)
       VALUES ('deposit', $1, $2, $3)
       RETURNING *`,
      [idempotencyKey ?? null, walletId, amount]
    );
    const transaction = txResult.rows[0];

    // Create ledger entry (credit)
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

    // Idempotency check
    if (idempotencyKey) {
      const existing = await client.query<Transaction>(
        'SELECT * FROM transactions WHERE idempotency_key = $1',
        [idempotencyKey]
      );
      if (existing.rows.length > 0) {
        await client.query('ROLLBACK');
        return existing.rows[0];
      }
    }

    // Lock BOTH wallets in a consistent order (by wallet UUID) to prevent deadlocks.
    // If two concurrent transfers involve the same pair of wallets but in opposite
    // directions, ordering by ID ensures they both acquire locks in the same sequence,
    // so one will wait rather than deadlock.
    const walletResult = await client.query(
      `SELECT w.id, w.user_id
       FROM wallets w
       WHERE w.user_id = ANY($1::uuid[])
       ORDER BY w.id
       FOR UPDATE`,
      [[fromUserId, toUserId]]
    );

    if (walletResult.rows.length !== 2) {
      throw new NotFoundError('One or both wallets not found');
    }

    const fromWallet = walletResult.rows.find((r) => r.user_id === fromUserId);
    const toWallet = walletResult.rows.find((r) => r.user_id === toUserId);

    if (!fromWallet || !toWallet) {
      throw new NotFoundError('One or both wallets not found');
    }

    // Derive sender balance from ledger (source of truth)
    const balanceResult = await client.query(
      'SELECT COALESCE(SUM(amount), 0) AS balance FROM ledger_entries WHERE wallet_id = $1',
      [fromWallet.id]
    );
    const balance = parseFloat(balanceResult.rows[0].balance);

    if (balance < amount) {
      throw new UnprocessableError('Insufficient balance');
    }

    // Record the transaction
    const txResult = await client.query<Transaction>(
      `INSERT INTO transactions (type, idempotency_key, reference_wallet_id, counter_wallet_id, amount)
       VALUES ('transfer', $1, $2, $3, $4)
       RETURNING *`,
      [idempotencyKey ?? null, fromWallet.id, toWallet.id, amount]
    );
    const transaction = txResult.rows[0];

    // Two ledger entries: debit sender, credit receiver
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

export async function getTransactions(userId: string): Promise<TransactionHistoryRow[]> {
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
     ORDER BY t.created_at DESC`,
    [userId]
  );

  return result.rows;
}
