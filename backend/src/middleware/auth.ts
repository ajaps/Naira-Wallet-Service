import { Request, Response, NextFunction } from 'express';
import { timingSafeEqual } from 'crypto';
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
  const incomingHash = hashApiKey(plaintextKey);

  try {
    const result = await pool.query<User>(
      'SELECT * FROM users WHERE api_key = $1',
      [incomingHash]
    );

    if (result.rows.length === 0) {
      res.status(401).json({ success: false, error: 'Invalid API key' });
      return;
    }

    // Use constant-time comparison to prevent timing attacks.
    // Even though the DB lookup already filters by hash, this guards against
    // any future code path where hashes are compared directly in application code.
    const storedHash = result.rows[0].api_key;
    const storedBuf = Buffer.from(storedHash, 'utf8');
    const incomingBuf = Buffer.from(incomingHash, 'utf8');

    if (storedBuf.length !== incomingBuf.length || !timingSafeEqual(storedBuf, incomingBuf)) {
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
