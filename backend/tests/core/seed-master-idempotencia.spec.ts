import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcrypt';
import { afterAll, describe, expect, it } from 'vitest';
import { pool } from '../../src/config/database';

const MIGRATION_PATH = path.resolve(
  __dirname,
  '../../src/database/migrations/021_padronizar_email_master_gaaj.sql'
);

describe('Migration 021 — Idempotência do e-mail master (gaaj@iprsm.com.br -> gaaj.iprsm@gmail.com)', () => {
  const createdPessoaIds: string[] = [];
  const createdUsuarioIds: string[] = [];

  afterAll(async () => {
    if (createdUsuarioIds.length > 0) {
      await pool.query(`DELETE FROM usuarios WHERE id = ANY($1::uuid[])`, [createdUsuarioIds]);
    }
    if (createdPessoaIds.length > 0) {
      await pool.query(`DELETE FROM pessoas WHERE id = ANY($1::uuid[])`, [createdPessoaIds]);
    }
    await pool.end();
  });

  it('migra gaaj@iprsm.com.br para gaaj.iprsm@gmail.com quando não há conflito e é idempotente ao reexecutar', async () => {
    const sql = fs.readFileSync(MIGRATION_PATH, 'utf8');
    const hash = await bcrypt.hash('SeedTest@123', 10);

    // Garante que não há resíduos prévios para este teste
    const existingTarget = await pool.query<{ id: string; pessoa_id: string | null }>(
      `SELECT id, pessoa_id FROM usuarios WHERE LOWER(TRIM(email_login)) = 'gaaj.iprsm@gmail.com' LIMIT 1`
    );

    if (existingTarget.rowCount === 0) {
      const pRes = await pool.query<{ id: string }>(
        `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
         VALUES (NULL, 'Master Legado Teste', 'gaaj@iprsm.com.br', 'NAO_INFORMADO', 'ATIVO', TRUE)
         RETURNING id`
      );
      const pId = pRes.rows[0]!.id;
      createdPessoaIds.push(pId);

      const uRes = await pool.query<{ id: string }>(
        `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, precisa_trocar_senha)
         VALUES ($1, 'gaaj@iprsm.com.br', $2, TRUE, FALSE)
         RETURNING id`,
        [pId, hash]
      );
      const uId = uRes.rows[0]!.id;
      createdUsuarioIds.push(uId);

      await pool.query(sql);

      const after1 = await pool.query<{ email_login: string; email: string }>(
        `SELECT u.email_login, p.email
         FROM usuarios u
         INNER JOIN pessoas p ON p.id = u.pessoa_id
         WHERE u.id = $1`,
        [uId]
      );
      expect(after1.rows[0]?.email_login).toBe('gaaj.iprsm@gmail.com');
      expect(after1.rows[0]?.email).toBe('gaaj.iprsm@gmail.com');

      // Reexecução idempotente: não falha e mantém gaaj.iprsm@gmail.com
      await expect(pool.query(sql)).resolves.toBeDefined();
    } else {
      // Se gaaj.iprsm@gmail.com já existe no banco, a migração não falha em reexecução
      await expect(pool.query(sql)).resolves.toBeDefined();
    }
  });

  it('não falha por UNIQUE se tanto o legado quanto o destino já existirem simultaneamente', async () => {
    const sql = fs.readFileSync(MIGRATION_PATH, 'utf8');
    const hash = await bcrypt.hash('SeedTest@123', 10);

    const existingTarget = await pool.query<{ id: string }>(
      `SELECT id FROM usuarios WHERE LOWER(TRIM(email_login)) = 'gaaj.iprsm@gmail.com' LIMIT 1`
    );
    if (existingTarget.rowCount === 0) {
      const pTarget = await pool.query<{ id: string }>(
        `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
         VALUES (NULL, 'Master Destino', 'gaaj.iprsm@gmail.com', 'NAO_INFORMADO', 'ATIVO', TRUE)
         RETURNING id`
      );
      createdPessoaIds.push(pTarget.rows[0]!.id);
      const uTarget = await pool.query<{ id: string }>(
        `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, precisa_trocar_senha)
         VALUES ($1, 'gaaj.iprsm@gmail.com', $2, TRUE, FALSE)
         RETURNING id`,
        [pTarget.rows[0]!.id, hash]
      );
      createdUsuarioIds.push(uTarget.rows[0]!.id);
    }

    const pLegacy = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES (NULL, 'Master Legado Conflito', 'gaaj@iprsm.com.br', 'NAO_INFORMADO', 'ATIVO', TRUE)
       RETURNING id`
    );
    createdPessoaIds.push(pLegacy.rows[0]!.id);
    const uLegacy = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, precisa_trocar_senha)
       VALUES ($1, 'gaaj@iprsm.com.br', $2, TRUE, FALSE)
       RETURNING id`,
      [pLegacy.rows[0]!.id, hash]
    );
    createdUsuarioIds.push(uLegacy.rows[0]!.id);

    await expect(pool.query(sql)).resolves.toBeDefined();
  });
});
