import { Request, Response, NextFunction } from 'express';
import { pool } from '../db/client';
import { hashApiKey } from '../services/userService';
import { User } from '../types';

export interface AuthRequest extends Request {
  user?: User;
}

// In-process auth cache keyed by hashed API key.
// Eliminates a DB round-trip on every authenticated request.
// For multi-instance deployments, replace with a Redis-backed cache.
const AUTH_CACHE_TTL_MS = 60_000;
const authCache = new Map<string, { user: User; expiresAt: number }>();

function getCachedUser(keyHash: string): User | null {
  const entry = authCache.get(keyHash);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    authCache.delete(keyHash);
    return null;
  }
  return entry.user;
}

function setCachedUser(keyHash: string, user: User): void {
  authCache.set(keyHash, { user, expiresAt: Date.now() + AUTH_CACHE_TTL_MS });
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
  const keyHash = hashApiKey(plaintextKey);

  const cached = getCachedUser(keyHash);
  if (cached) {
    req.user = cached;
    next();
    return;
  }

  try {
    const result = await pool.query<User>(
      'SELECT * FROM users WHERE api_key = $1',
      [keyHash]
    );

    if (result.rows.length === 0) {
      res.status(401).json({ success: false, error: 'Invalid API key' });
      return;
    }

    const user = result.rows[0];
    setCachedUser(keyHash, user);
    req.user = user;
    next();
  } catch (err) {
    console.error('Auth error:', err);
    res.status(500).json({ success: false, error: 'Authentication failed' });
  }
}
