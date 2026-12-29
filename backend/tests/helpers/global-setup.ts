import bcrypt from 'bcrypt';
import { pool } from '../../src/config/database';

const TEST_ADMIN_EMAIL = 'admin@jovenspsp.org.br';
const TEST_ADMIN_PASS = 'Admin@JPSP2026';

const TEST_IGREJAS = [
  { slug: 'igreja-01', nome_igreja: 'Igreja Presbiteriana Central (Sede)', nome_juventude: 'Jovens PSP Central', cor_primaria: '#1E3A8A', bairro: 'Centro' },
  { slug: 'igreja-02', nome_igreja: 'Igreja Presbiteriana Vila Mariana', nome_juventude: 'Juventude Vila Mariana', cor_primaria: '#0F766E', bairro: 'Vila Mariana' },
  { slug: 'igreja-03', nome_igreja: 'Igreja Presbiteriana Pinheiros', nome_juventude: 'Jovens Pinheiros', cor_primaria: '#4338CA', bairro: 'Pinheiros' },
];

let createdUsuarioId: string | null = null;
let createdPessoaId: string | null = null;
const createdIgrejaIds: string[] = [];

export async function setup() {
  await pool.query(`
    DO $$
    BEGIN
      IF to_regclass('public.auth_rate_limits') IS NOT NULL THEN
        DELETE FROM auth_rate_limits;
      END IF;
    END $$;
  `);

  const presbRes = await pool.query<{ id: string }>(`SELECT id FROM presbiterios LIMIT 1`);
  if (!presbRes.rows[0]) return;
  const presbiterioId = presbRes.rows[0].id;

  for (const ig of TEST_IGREJAS) {
    const existingIg = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE slug = $1 LIMIT 1`,
      [ig.slug]
    );
    let igId: string;
    if (existingIg.rows[0]) {
      igId = existingIg.rows[0].id;
    } else {
      const ins = await pool.query<{ id: string }>(
        `INSERT INTO igrejas_locais (presbiterio_id, nome_igreja, nome_juventude, slug, cor_primaria, cidade, bairro)
         VALUES ($1, $2, $3, $4, $5, 'São Paulo', $6)
         RETURNING id`,
        [presbiterioId, ig.nome_igreja, ig.nome_juventude, ig.slug, ig.cor_primaria, ig.bairro]
      );
      igId = ins.rows[0]!.id;
      createdIgrejaIds.push(igId);

      await pool.query(
        `INSERT INTO financeiro_contas (escopo, presbiterio_id, igreja_id, nome, descricao, saldo_inicial)
         VALUES ('LOCAL', NULL, $1, 'Caixa Principal', 'Caixa principal de teste', 0.00)`,
        [igId]
      );
    }
  }

  const existing = await pool.query<{ id: string }>(
    `SELECT id FROM usuarios WHERE email_login = $1 LIMIT 1`,
    [TEST_ADMIN_EMAIL]
  );
  if (existing.rows[0]) return;

  const pRes = await pool.query<{ id: string }>(
    `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
     VALUES (NULL, 'Admin Teste Vitest', $1, 'NAO_INFORMADO', 'ATIVO', TRUE)
     RETURNING id`,
    [TEST_ADMIN_EMAIL]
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
  if (createdIgrejaIds.length > 0) {
    await pool.query(`DELETE FROM celulas WHERE igreja_id = ANY($1::uuid[])`, [createdIgrejaIds]);
    await pool.query(`DELETE FROM agenda_eventos WHERE igreja_id = ANY($1::uuid[])`, [createdIgrejaIds]);
    await pool.query(`DELETE FROM pessoas WHERE igreja_id = ANY($1::uuid[])`, [createdIgrejaIds]);
    await pool.query(`DELETE FROM financeiro_transacoes WHERE igreja_id = ANY($1::uuid[])`, [createdIgrejaIds]);
    await pool.query(`DELETE FROM financeiro_orcamentos WHERE igreja_id = ANY($1::uuid[])`, [createdIgrejaIds]);
    await pool.query(`DELETE FROM financeiro_contas WHERE igreja_id = ANY($1::uuid[])`, [createdIgrejaIds]);
    await pool.query(`DELETE FROM financeiro_categorias WHERE igreja_id = ANY($1::uuid[])`, [createdIgrejaIds]);
    await pool.query(`DELETE FROM financeiro_centros_custos WHERE igreja_id = ANY($1::uuid[])`, [createdIgrejaIds]);
    await pool.query(`DELETE FROM igrejas_locais WHERE id = ANY($1::uuid[])`, [createdIgrejaIds]);
  }
  await pool.end();
}
