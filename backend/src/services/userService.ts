import { randomBytes, createHash } from 'crypto';
import { pool } from '../db/client';
import { User, Wallet } from '../types';

function generateApiKey(): string {
  return randomBytes(32).toString('hex');
}

export function hashApiKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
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
  const result = await pool.query(
    'SELECT id, name, created_at FROM users ORDER BY created_at DESC'
  );
  return result.rows;
}
