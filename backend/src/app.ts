import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import usersRouter from './routes/users';
import walletRouter from './routes/wallet';

dotenv.config();

const app = express();

app.use(cors());
app.use(express.json());

app.use('/users', usersRouter);
app.use('/wallet', walletRouter);

app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

export default app;
