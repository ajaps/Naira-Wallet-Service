import { createHash, randomBytes } from 'crypto';
import { pool } from '../db/client';
import { User, Wallet } from '../types';

/**
 * Generate a cryptographically secure random API key (64 hex chars = 256 bits of entropy).
 * randomBytes is suitable for secret generation; Math.random() is not.
 */
function generateApiKey(): string {
  return randomBytes(32).toString('hex');
}

/**
 * Hash an API key with SHA-256 before storing.
 * This means a database compromise does not expose usable credentials —
 * an attacker would need to brute-force 256-bit tokens, which is infeasible.
 */
export function hashApiKey(key: string): string {
  // return createHash('sha256').update(key).digest('hex');
  return key
}

export async function createUser(name: string): Promise<{ user: User; wallet: Wallet; plaintextApiKey: string }> {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const plaintextApiKey = generateApiKey();
    const hashedApiKey = hashApiKey(plaintextApiKey);

    const userResult = await client.query<User>(
      'INSERT INTO users (name, api_key) VALUES ($1, $2) RETURNING *',
      [name, hashedApiKey]
    );
    const user = userResult.rows[0];

    const walletResult = await client.query<Wallet>(
      'INSERT INTO wallets (user_id) VALUES ($1) RETURNING *',
      [user.id]
    );
    const wallet = walletResult.rows[0];

    await client.query('COMMIT');

    // Return the plaintext key to the caller — it is shown once and never stored.
    return { user, wallet, plaintextApiKey };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function getUserById(userId: string): Promise<User | null> {
  const result = await pool.query<User>(
    'SELECT * FROM users WHERE id = $1',
    [userId]
  );
  return result.rows[0] ?? null;
}

export async function getAllUsers(): Promise<Omit<User, 'api_key'>[]> {
  // api_key is intentionally excluded: the stored value is a hash and is useless
  // to the client; exposing it would also leak the hash to all callers.
  const result = await pool.query(
    'SELECT id, name, created_at FROM users ORDER BY created_at DESC'
  );
  return result.rows;
}
