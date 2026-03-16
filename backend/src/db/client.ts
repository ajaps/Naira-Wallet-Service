import { Pool } from 'pg';
import dotenv from 'dotenv';

dotenv.config();

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/wallet_db',
});

pool.on('error', (err) => {
  console.error('Unexpected PostgreSQL client error', err);
});
