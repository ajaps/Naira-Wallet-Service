import { Request, Response, NextFunction } from 'express';
import { pool } from '../db/client';
import { hashApiKey } from '../services/userService';
import { User } from '../types';

export interface AuthRequest extends Request {
  user?: User;
}

export async function authenticate(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ success: false, error: 'Missing or invalid Authorization header' });
    return;
  }

  const plaintextKey = authHeader.slice(7);

  // Never compare plaintext keys against the database.
  // Hash the incoming key and compare hashes — the plaintext is never stored.
  const hashedKey = hashApiKey(plaintextKey);

  try {
    const result = await pool.query<User>(
      'SELECT * FROM users WHERE api_key = $1',
      [hashedKey]
    );

    if (result.rows.length === 0) {
      res.status(401).json({ success: false, error: 'Invalid API key' });
      return;
    }

    req.user = result.rows[0];
    next();
  } catch (err) {
    console.error('Auth error:', err);
    res.status(500).json({ success: false, error: 'Authentication failed' });
  }
}
