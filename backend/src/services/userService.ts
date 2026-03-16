import { v4 as uuidv4 } from 'uuid';
import { pool } from '../db/client';
import { User, Wallet } from '../types';

export async function createUser(name: string): Promise<{ user: User; wallet: Wallet }> {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const apiKey = uuidv4().replace(/-/g, '') + uuidv4().replace(/-/g, '');

    const userResult = await client.query<User>(
      'INSERT INTO users (name, api_key) VALUES ($1, $2) RETURNING *',
      [name, apiKey]
    );
    const user = userResult.rows[0];

    const walletResult = await client.query<Wallet>(
      'INSERT INTO wallets (user_id) VALUES ($1) RETURNING *',
      [user.id]
    );
    const wallet = walletResult.rows[0];

    await client.query('COMMIT');

    return { user, wallet };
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

export async function getAllUsers(): Promise<User[]> {
  const result = await pool.query<User>(
    'SELECT id, name, api_key, created_at FROM users ORDER BY created_at DESC'
  );
  return result.rows;
}
