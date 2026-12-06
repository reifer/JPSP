import { Pool, PoolClient } from 'pg';
import { env } from './env';

export const pool = new Pool({
  connectionString: env.DATABASE_URL,
});

export async function checkDatabaseConnection(): Promise<string> {
  const result = await pool.query<{ now: Date }>('SELECT NOW() AS now');
  const row = result.rows[0];
  if (!row) {
    throw new Error('Falha ao consultar timestamp do PostgreSQL');
  }
  return row.now.toISOString();
}

export async function withTransaction<T>(
  callback: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
