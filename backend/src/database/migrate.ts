import fs from 'node:fs';
import path from 'node:path';
import { pool, withTransaction } from '../config/database';

async function runMigrations(): Promise<void> {
  const migrationsDir = path.resolve(__dirname, 'migrations');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename VARCHAR(255) PRIMARY KEY,
      executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const files = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql'))
    .sort();

  const appliedResult = await pool.query<{ filename: string }>(
    'SELECT filename FROM schema_migrations'
  );
  const applied = new Set(appliedResult.rows.map((row) => row.filename));

  const baseTableRes = await pool.query<{ exists: string | null }>(
    `SELECT to_regclass('public.usuarios') AS exists`
  );
  const baseSchemaAlreadyExists = Boolean(baseTableRes.rows[0]?.exists);

  for (const file of files) {
    if (applied.has(file)) {
      console.log(`[migrate] Ignorada (já aplicada): ${file}`);
      continue;
    }

    if (file === '001_init_global_schema.sql' && baseSchemaAlreadyExists) {
      await pool.query(
        'INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING',
        [file]
      );
      console.log(`[migrate] Schema base já existente — marcada como aplicada: ${file}`);
      continue;
    }

    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    await withTransaction(async (client) => {
      await client.query(sql);
      await client.query(
        'INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING',
        [file]
      );
    });
    console.log(`[migrate] Aplicada com sucesso: ${file}`);
  }
}

runMigrations()
  .then(() => {
    console.log('[migrate] Concluído.');
  })
  .catch((error) => {
    console.error('[migrate] Erro ao executar migrations:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
