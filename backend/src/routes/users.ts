import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { createUser, getAllUsers } from '../services/userService';
import { ValidationError } from '../errors';

const router = Router();

const CreateUserSchema = z.object({
  name: z.string().min(1, 'Name is required').max(255, 'Name too long').trim(),
});

router.post('/', async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  const parsed = CreateUserSchema.safeParse(req.body);

  if (!parsed.success) {
    next(new ValidationError(parsed.error.errors[0].message));
    return;
  }

  try {
    const { user, wallet, plaintextApiKey } = await createUser(parsed.data.name);

    res.status(201).json({
      success: true,
      data: {
        user: {
          id: user.id,
          name: user.name,
          // Return the plaintext key exactly once. It is never stored in the DB;
          // only its SHA-256 hash is persisted.
          api_key: plaintextApiKey,
        },
        wallet: {
          id: wallet.id,
          created_at: wallet.created_at,
        },
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/', async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const users = await getAllUsers();
    res.json({ success: true, data: users });
  } catch (err) {
    next(err);
  }
});

export default router;
