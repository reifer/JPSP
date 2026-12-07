import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';

describe('Fase A10 — Seed Limpo, Nova Pessoa, Múltiplos Líderes e Isolamento Financeiro (T21–T25)', () => {
  let igreja1Id: string;
  let igreja2Id: string;
  let adminGlobalToken: string;
  let adminLocal1Token: string;
  let lider1AId: string;
  let lider1BId: string;
  let lider2Id: string;

  const createdUserIds: string[] = [];
  const createdPessoaIds: string[] = [];
  const createdCelulaIds: string[] = [];

  beforeAll(async () => {
    const igRes = await pool.query<{ id: string; slug: string }>(
      `SELECT id, slug FROM igrejas_locais WHERE slug IN ('igreja-01', 'igreja-02') ORDER BY slug ASC`
    );
    igreja1Id = igRes.rows[0]!.id;
    igreja2Id = igRes.rows[1]!.id;

    const presbRes = await pool.query<{ id: string }>(`SELECT id FROM presbiterios LIMIT 1`);
    const presbiterioId = presbRes.rows[0]!.id;

    const senhaHash = await bcrypt.hash('A10Teste@123', 10);
    const ts = Date.now();

    const createUser = async (
      nome: string,
      email: string,
      papel: 'ADMIN_GLOBAL' | 'ADMIN_LOCAL',
      igrejaId: string | null,
      presbId: string | null
    ) => {
      const pRes = await pool.query<{ id: string }>(
        `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
         VALUES ($1, $2, $3, 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
        [igrejaId, nome, email]
      );
      createdPessoaIds.push(pRes.rows[0]!.id);

      const uRes = await pool.query<{ id: string }>(
        `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, precisa_trocar_senha)
         VALUES ($1, $2, $3, TRUE, FALSE) RETURNING id`,
        [pRes.rows[0]!.id, email, senhaHash]
      );
      createdUserIds.push(uRes.rows[0]!.id);

      await pool.query(
        `INSERT INTO usuario_papeis (usuario_id, papel_id, presbiterio_id, igreja_id, ativo)
         SELECT $1, id, $2, $3, TRUE FROM papeis WHERE codigo = $4`,
        [uRes.rows[0]!.id, presbId, presbId ? null : igrejaId, papel]
      );

      const loginRes = await request(app).post('/api/v1/auth/login').send({
        email_login: email,
        senha: 'A10Teste@123',
      });
      expect(loginRes.status).toBe(200);
      return loginRes.body.access_token as string;
    };

    adminGlobalToken = await createUser(
      'Admin Global A10',
      `a10.global.${ts}@jovenspsp.org.br`,
      'ADMIN_GLOBAL',
      null,
      presbiterioId
    );
    adminLocal1Token = await createUser(
      'Admin Local A10',
      `a10.local1.${ts}@jovenspsp.org.br`,
      'ADMIN_LOCAL',
      igreja1Id,
      null
    );

    const createLider = async (nome: string, email: string, igrejaId: string) => {
      const res = await request(app)
        .post('/api/v1/pessoas')
        .set('Authorization', `Bearer ${adminGlobalToken}`)
        .set('X-Context-Modo', 'PRESBITERIO')
        .send({
          igrejaId,
          categoriaPessoa: 'LIDER',
          nomeCompleto: nome,
          email,
          lgpdConsent: true,
        });
      expect(res.status).toBe(201);
      createdPessoaIds.push(res.body.data.id);
      return res.body.data.id as string;
    };

    lider1AId = await createLider('Líder 1A A10', `a10.l1a.${ts}@jovenspsp.org.br`, igreja1Id);
    lider1BId = await createLider('Líder 1B A10', `a10.l1b.${ts}@jovenspsp.org.br`, igreja1Id);
    lider2Id = await createLider('Líder 2 A10', `a10.l2.${ts}@jovenspsp.org.br`, igreja2Id);
  });

  afterAll(async () => {
    if (createdCelulaIds.length > 0) {
      await pool.query(`DELETE FROM celulas WHERE id = ANY($1::uuid[])`, [createdCelulaIds]);
    }
    if (createdUserIds.length > 0) {
      await pool.query(`DELETE FROM audit_logs WHERE usuario_id = ANY($1::uuid[])`, [createdUserIds]);
      await pool.query(`DELETE FROM usuario_papeis WHERE usuario_id = ANY($1::uuid[])`, [createdUserIds]);
      await pool.query(`DELETE FROM usuarios WHERE id = ANY($1::uuid[])`, [createdUserIds]);
    }
    if (createdPessoaIds.length > 0) {
      await pool.query(
        `DELETE FROM usuario_papeis WHERE usuario_id IN (SELECT id FROM usuarios WHERE pessoa_id = ANY($1::uuid[]))`,
        [createdPessoaIds]
      );
      await pool.query(`DELETE FROM usuarios WHERE pessoa_id = ANY($1::uuid[])`, [createdPessoaIds]);
      await pool.query(`DELETE FROM pessoas WHERE id = ANY($1::uuid[])`, [createdPessoaIds]);
    }
  });

  it('T21: Banco possui exatamente 4 categorias padrão de pessoas e permite ADMIN_GLOBAL com igreja_id NULL', async () => {
    const cats = await pool.query<{ nome: string }>(
      `SELECT nome FROM pessoa_categorias WHERE escopo = 'PRESBITERIO' AND deleted_at IS NULL ORDER BY nome ASC`
    );
    expect(cats.rows.map((r) => r.nome)).toEqual(['Líder', 'Membro', 'Pastor', 'Tesoureiro']);
  });

  it('T22 & T23: Cria MEMBRO sem célula (201) e ADMIN_LOCAL cria TESOUREIRO_LOCAL (201) mas bloqueia ADMIN_LOCAL (403)', async () => {
    const ts = Date.now();
    const membroRes = await request(app)
      .post('/api/v1/pessoas')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({
        igrejaId: igreja1Id,
        categoriaPessoa: 'MEMBRO',
        nomeCompleto: 'Membro Sem Celula A10',
        lgpdConsent: true,
      });
    expect(membroRes.status).toBe(201);
    createdPessoaIds.push(membroRes.body.data.id);

    const tesRes = await request(app)
      .post('/api/v1/pessoas')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({
        igrejaId: igreja1Id,
        categoriaPessoa: 'TESOUREIRO',
        perfilAcesso: 'TESOUREIRO_LOCAL',
        criarAcesso: true,
        nomeCompleto: 'Tesoureiro A10',
        email: `a10.tes.${ts}@jovenspsp.org.br`,
        lgpdConsent: true,
      });
    expect(tesRes.status).toBe(201);
    createdPessoaIds.push(tesRes.body.data.id);

    const adminLocalAttempt = await request(app)
      .post('/api/v1/pessoas')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({
        igrejaId: igreja1Id,
        categoriaPessoa: 'PASTOR',
        perfilAcesso: 'ADMIN_LOCAL',
        criarAcesso: true,
        nomeCompleto: 'Admin Local Indevido A10',
        email: `a10.indevido.${ts}@jovenspsp.org.br`,
        lgpdConsent: true,
      });
    expect(adminLocalAttempt.status).toBe(403);
  });

  it('T24: Busca líderes por igreja + categoria=LIDER e cria célula com múltiplos liderIds', async () => {
    const searchRes = await request(app)
      .get(`/api/v1/pessoas?categoria=LIDER&igrejaId=${igreja1Id}`)
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO');
    expect(searchRes.status).toBe(200);
    const ids = (searchRes.body.data as Array<{ id: string }>).map((p) => p.id);
    expect(ids).toContain(lider1AId);
    expect(ids).toContain(lider1BId);
    expect(ids).not.toContain(lider2Id);

    const crossCel = await request(app)
      .post('/api/v1/celulas')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO')
      .send({
        igrejaId: igreja1Id,
        nome: 'Célula Cross A10',
        dia_semana: 'SEXTA',
        perfil_genero: 'AMBOS',
        liderIds: [lider1AId, lider2Id],
      });
    expect(crossCel.status).toBe(403);

    const okCel = await request(app)
      .post('/api/v1/celulas')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO')
      .send({
        igrejaId: igreja1Id,
        nome: 'Célula Multi Líderes A10',
        dia_semana: 'QUINTA',
        perfil_genero: 'AMBOS',
        liderIds: [lider1AId, lider1BId],
      });
    expect(okCel.status).toBe(201);
    createdCelulaIds.push(okCel.body.data.id);

    const detail = await request(app)
      .get(`/api/v1/celulas/${okCel.body.data.id}`)
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO');
    expect(detail.status).toBe(200);
    const lideres = (detail.body.data.membros as Array<{ pessoa_id: string; funcao: string }>).filter(
      (m) => m.funcao === 'LIDER'
    );
    expect(lideres.map((l) => l.pessoa_id).sort()).toEqual([lider1AId, lider1BId].sort());
  });

  it('T25: ADMIN_GLOBAL recebe 403 Forbidden em qualquer rota financeira, mesmo com igreja selecionada', async () => {
    const resPresb = await request(app)
      .get('/api/v1/financeiro/contas')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO');
    expect(resPresb.status).toBe(403);

    const resLocalCtx = await request(app)
      .get('/api/v1/financeiro/contas')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id);
    expect(resLocalCtx.status).toBe(403);

    const resAdminLocal = await request(app)
      .get('/api/v1/financeiro/contas')
      .set('Authorization', `Bearer ${adminLocal1Token}`);
    expect(resAdminLocal.status).toBe(200);
  });
});
