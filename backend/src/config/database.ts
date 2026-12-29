import { Pool, PoolClient } from 'pg';
import { env } from './env';

export const pool = new Pool({
  connectionString: env.DATABASE_URL,
  options: '-c timezone=America/Sao_Paulo',
  max: env.DB_POOL_MAX,
  idleTimeoutMillis: env.DB_IDLE_TIMEOUT_MS,
  connectionTimeoutMillis: env.DB_CONNECTION_TIMEOUT_MS,
  statement_timeout: env.DB_STATEMENT_TIMEOUT_MS,
});

pool.on('error', (err) => {
  console.error('[PostgreSQL Pool] Erro inesperado em cliente ocioso:', err);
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
