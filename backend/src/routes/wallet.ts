import { Router, Response, NextFunction } from 'express';
import { z } from 'zod';
import { authenticate, AuthRequest } from '../middleware/auth';
import {
  getBalance,
  deposit,
  transfer,
  getTransactions,
} from '../services/walletService';
import { ForbiddenError, ValidationError } from '../errors';

const router = Router();

const DepositSchema = z.object({
  user_id: z.string().uuid('user_id must be a valid UUID'),
  amount: z.number().positive('Amount must be positive').max(1_000_000, 'Amount too large'),
});

const TransferSchema = z.object({
  from_user_id: z.string().uuid('from_user_id must be a valid UUID'),
  to_user_id: z.string().uuid('to_user_id must be a valid UUID'),
  amount: z.number().positive('Amount must be positive').max(1_000_000, 'Amount too large'),
});

router.post('/deposit', authenticate, async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  const parsed = DepositSchema.safeParse(req.body);

  if (!parsed.success) {
    next(new ValidationError(parsed.error.errors[0].message));
    return;
  }

  const { user_id, amount } = parsed.data;

  if (req.user?.id !== user_id) {
    next(new ForbiddenError('Cannot deposit to another user\'s wallet'));
    return;
  }

  const idempotencyKey = req.headers['idempotency-key'] as string | undefined;

  try {
    const transaction = await deposit(user_id, amount, idempotencyKey);
    res.status(201).json({ success: true, data: transaction });
  } catch (err) {
    next(err);
  }
});

router.post('/transfer', authenticate, async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  const parsed = TransferSchema.safeParse(req.body);

  if (!parsed.success) {
    next(new ValidationError(parsed.error.errors[0].message));
    return;
  }

  const { from_user_id, to_user_id, amount } = parsed.data;

  if (req.user?.id !== from_user_id) {
    next(new ForbiddenError('Cannot transfer from another user\'s wallet'));
    return;
  }

  const idempotencyKey = req.headers['idempotency-key'] as string | undefined;

  try {
    const transaction = await transfer(from_user_id, to_user_id, amount, idempotencyKey);
    res.status(201).json({ success: true, data: transaction });
  } catch (err) {
    next(err);
  }
});

router.get('/:user_id/balance', authenticate, async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  const { user_id } = req.params;

  if (req.user?.id !== user_id) {
    next(new ForbiddenError('Cannot view another user\'s balance'));
    return;
  }

  try {
    const { balance, wallet_id } = await getBalance(user_id);
    res.json({ success: true, data: { wallet_id, balance, user_id } });
  } catch (err) {
    next(err);
  }
});

router.get('/:user_id/transactions', authenticate, async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  const { user_id } = req.params;

  if (req.user?.id !== user_id) {
    next(new ForbiddenError('Cannot view another user\'s transactions'));
    return;
  }

  const limit = Math.min(parseInt((req.query.limit as string) ?? '50', 10) || 50, 100);
  const before = req.query.before as string | undefined;

  try {
    const transactions = await getTransactions(user_id, limit, before);
    res.json({ success: true, data: transactions });
  } catch (err) {
    next(err);
  }
});

export default router;
