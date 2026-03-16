import { Pool } from 'pg';
import { config } from '../config';

export const pool = new Pool({
  connectionString: config.db.url,
});

pool.on('error', (err) => {
  console.error('Unexpected PostgreSQL client error', err);
});
