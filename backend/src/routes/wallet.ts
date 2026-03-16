import { Router, Response } from 'express';
import { z } from 'zod';
import { authenticate, AuthRequest } from '../middleware/auth';
import {
  getBalance,
  deposit,
  transfer,
  getTransactions,
} from '../services/walletService';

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

router.post('/deposit', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  const parsed = DepositSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ success: false, error: parsed.error.errors[0].message });
    return;
  }

  const { user_id, amount } = parsed.data;

  // Ensure authenticated user can only deposit to their own wallet
  if (req.user?.id !== user_id) {
    res.status(403).json({ success: false, error: 'Cannot deposit to another user\'s wallet' });
    return;
  }

  const idempotencyKey = req.headers['idempotency-key'] as string | undefined;

  try {
    const transaction = await deposit(user_id, amount, idempotencyKey);
    res.status(201).json({ success: true, data: transaction });
  } catch (err: any) {
    console.error('Deposit error:', err);
    if (err.message === 'Wallet not found') {
      res.status(404).json({ success: false, error: err.message });
    } else {
      res.status(500).json({ success: false, error: 'Deposit failed' });
    }
  }
});

router.post('/transfer', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  const parsed = TransferSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ success: false, error: parsed.error.errors[0].message });
    return;
  }

  const { from_user_id, to_user_id, amount } = parsed.data;

  // Ensure authenticated user is the sender
  if (req.user?.id !== from_user_id) {
    res.status(403).json({ success: false, error: 'Cannot transfer from another user\'s wallet' });
    return;
  }

  const idempotencyKey = req.headers['idempotency-key'] as string | undefined;

  try {
    const transaction = await transfer(from_user_id, to_user_id, amount, idempotencyKey);
    res.status(201).json({ success: true, data: transaction });
  } catch (err: any) {
    console.error('Transfer error:', err);
    if (err.message === 'Insufficient balance') {
      res.status(422).json({ success: false, error: err.message });
    } else if (err.message === 'Wallet not found' || err.message === 'One or both wallets not found') {
      res.status(404).json({ success: false, error: err.message });
    } else if (err.message === 'Cannot transfer to yourself') {
      res.status(400).json({ success: false, error: err.message });
    } else {
      res.status(500).json({ success: false, error: 'Transfer failed' });
    }
  }
});

router.get('/:user_id/balance', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  const { user_id } = req.params;

  if (req.user?.id !== user_id) {
    res.status(403).json({ success: false, error: 'Cannot view another user\'s balance' });
    return;
  }

  try {
    const { balance, wallet_id } = await getBalance(user_id);
    res.json({ success: true, data: { wallet_id, balance, user_id } });
  } catch (err: any) {
    if (err.message === 'Wallet not found') {
      res.status(404).json({ success: false, error: err.message });
    } else {
      res.status(500).json({ success: false, error: 'Failed to fetch balance' });
    }
  }
});

router.get('/:user_id/transactions', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  const { user_id } = req.params;

  if (req.user?.id !== user_id) {
    res.status(403).json({ success: false, error: 'Cannot view another user\'s transactions' });
    return;
  }

  try {
    const transactions = await getTransactions(user_id);
    res.json({ success: true, data: transactions });
  } catch (err) {
    console.error('Get transactions error:', err);
    res.status(500).json({ success: false, error: 'Failed to fetch transactions' });
  }
});

export default router;
