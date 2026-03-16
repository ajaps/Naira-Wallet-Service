import dotenv from 'dotenv';

// Load .env before reading any env vars. Safe to call multiple times.
dotenv.config();

/**
 * Central config module — reads process.env once at startup.
 *
 * Application code should import from here, never read process.env directly.
 * This makes configuration explicit, typed, and easy to override in tests.
 */
export const config = {
  port: parseInt(process.env.PORT ?? '3001', 10),

  db: {
    // Fail loudly at startup if DATABASE_URL is not set rather than silently
    // connecting to a default that may not exist or may be the wrong database.
    url: process.env.DATABASE_URL ?? (() => { throw new Error('DATABASE_URL environment variable is required'); })(),
  },

  cors: {
    // Comma-separated list of allowed origins in production.
    // Unset = all origins allowed (suitable for dev and API-only usage).
    allowedOrigins: process.env.ALLOWED_ORIGINS
      ? process.env.ALLOWED_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean)
      : null,
  },

  rateLimit: {
    // Set RATE_LIMIT_ENABLED=false to disable (e.g. in development or tests).
    // Defaults to enabled so production is safe without extra configuration.
    enabled: process.env.RATE_LIMIT_ENABLED !== 'false',

    global:     { windowMs: 15 * 60 * 1000, max: 200 },
    createUser: { windowMs: 60 * 60 * 1000, max: 10  },
    wallet:     { windowMs: 60 * 1000,       max: 60  },
  },
} as const;
