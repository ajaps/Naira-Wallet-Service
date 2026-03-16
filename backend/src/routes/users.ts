import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { createUser, getAllUsers } from '../services/userService';

const router = Router();

const CreateUserSchema = z.object({
  name: z.string().min(1, 'Name is required').max(255, 'Name too long').trim(),
});

router.post('/', async (req: Request, res: Response): Promise<void> => {
  const parsed = CreateUserSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      success: false,
      error: parsed.error.errors[0].message,
    });
    return;
  }

  try {
    const { user, wallet } = await createUser(parsed.data.name);

    res.status(201).json({
      success: true,
      data: {
        user: {
          id: user.id,
          name: user.name,
          api_key: user.api_key,
        },
        wallet: {
          id: wallet.id,
          created_at: wallet.created_at,
        },
      },
    });
  } catch (err: any) {
    // PostgreSQL unique violation
    if (err.code === '23505') {
      res.status(409).json({ success: false, error: 'A user with that name already exists' });
      return;
    }
    console.error('Create user error:', err);
    res.status(500).json({ success: false, error: 'Failed to create user' });
  }
});

router.get('/', async (_req: Request, res: Response): Promise<void> => {
  try {
    const users = await getAllUsers();
    res.json({ success: true, data: users });
  } catch (err) {
    console.error('Get users error:', err);
    res.status(500).json({ success: false, error: 'Failed to fetch users' });
  }
});

export default router;
