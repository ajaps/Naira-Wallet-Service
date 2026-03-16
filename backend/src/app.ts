import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { config } from './config';
import usersRouter from './routes/users';
import walletRouter from './routes/wallet';
import { errorHandler } from './middleware/errorHandler';

const app = express();

// ── Security headers ──────────────────────────────────────────────────────────
app.use(helmet());

// ── CORS ──────────────────────────────────────────────────────────────────────
// null = all origins allowed (development / direct API usage via Postman etc.)
// string[] = restrict to listed origins (production)
app.use(cors({
  origin: config.cors.allowedOrigins ?? true,
}));

// ── Body parsing ──────────────────────────────────────────────────────────────
app.use(express.json({ limit: '10kb' }));

// ── Rate limiting ─────────────────────────────────────────────────────────────
// Controlled via RATE_LIMIT_ENABLED env var — no NODE_ENV checks in app code.
const skip = () => !config.rateLimit.enabled;

const globalLimiter = rateLimit({
  ...config.rateLimit.global,
  skip,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many requests, please try again later' },
});

const createUserLimiter = rateLimit({
  ...config.rateLimit.createUser,
  skip,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many accounts created from this IP, try again later' },
});

const walletLimiter = rateLimit({
  ...config.rateLimit.wallet,
  skip,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many requests, please slow down' },
});

app.use(globalLimiter);

// ── Routes ────────────────────────────────────────────────────────────────────
app.use('/users', createUserLimiter, usersRouter);
app.use('/wallet', walletLimiter, walletRouter);

app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

// ── Central error handler ─────────────────────────────────────────────────────
// Must be registered LAST — after all routes.
app.use(errorHandler);

export default app;
