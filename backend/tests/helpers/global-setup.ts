import bcrypt from 'bcrypt';
import { pool } from '../../src/config/database';

const TEST_ADMIN_EMAIL = 'admin@jovenspsp.org.br';
const TEST_ADMIN_PASS = 'Admin@JPSP2026';

let createdUsuarioId: string | null = null;
let createdPessoaId: string | null = null;

export async function setup() {
  const existing = await pool.query<{ id: string }>(
    `SELECT id FROM usuarios WHERE email_login = $1 LIMIT 1`,
    [TEST_ADMIN_EMAIL]
  );
  if (existing.rows[0]) {
    return;
  }

  const presbRes = await pool.query<{ id: string }>(`SELECT id FROM presbiterios LIMIT 1`);
  const igRes = await pool.query<{ id: string }>(
    `SELECT id FROM igrejas_locais WHERE slug = 'igreja-01' LIMIT 1`
  );
  if (!presbRes.rows[0] || !igRes.rows[0]) {
    return;
  }

  const presbiterioId = presbRes.rows[0].id;
  const igrejaId = igRes.rows[0].id;

  const pRes = await pool.query<{ id: string }>(
    `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
     VALUES ($1, 'Admin Teste Vitest', $2, 'NAO_INFORMADO', 'ATIVO', TRUE)
     RETURNING id`,
    [igrejaId, TEST_ADMIN_EMAIL]
  );
  createdPessoaId = pRes.rows[0]!.id;

  const senhaHash = await bcrypt.hash(TEST_ADMIN_PASS, 10);
  const uRes = await pool.query<{ id: string }>(
    `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, precisa_trocar_senha)
     VALUES ($1, $2, $3, TRUE, FALSE)
     RETURNING id`,
    [createdPessoaId, TEST_ADMIN_EMAIL, senhaHash]
  );
  createdUsuarioId = uRes.rows[0]!.id;

  await pool.query(
    `INSERT INTO usuario_papeis (usuario_id, papel_id, presbiterio_id, igreja_id, ativo)
     SELECT $1, id, $2, NULL, TRUE FROM papeis WHERE codigo = 'ADMIN_GLOBAL'`,
    [createdUsuarioId, presbiterioId]
  );
}

export async function teardown() {
  if (createdUsuarioId) {
    await pool.query(`DELETE FROM audit_logs WHERE usuario_id = $1`, [createdUsuarioId]);
    await pool.query(`DELETE FROM usuario_papeis WHERE usuario_id = $1`, [createdUsuarioId]);
    await pool.query(`DELETE FROM usuarios WHERE id = $1`, [createdUsuarioId]);
  }
  if (createdPessoaId) {
    await pool.query(`DELETE FROM pessoas WHERE id = $1`, [createdPessoaId]);
  }
  await pool.end();
}
