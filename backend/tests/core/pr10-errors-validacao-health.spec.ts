import bcrypt from 'bcrypt';
import { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/app';
import * as db from '../../src/config/database';
import { pool } from '../../src/config/database';
import { errorHandler } from '../../src/shared/errors/AppError';
import { resetForgotPasswordRateLimit } from '../../src/modules/auth/forgot-password-rate-limit';
import { resetLoginRateLimit } from '../../src/modules/auth/login-rate-limit';

function createMockRes() {
  const state: { statusCode: number; body: Record<string, unknown> | null } = {
    statusCode: 200,
    body: null,
  };
  const res = {
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    json(payload: Record<string, unknown>) {
      state.body = payload;
      return res;
    },
  } as unknown as Response;
  return { res, state };
}

describe('PR-10 [P1] — Erros HTTP, Health genérico, Rate-Limit 429, validateDto e PATCH anuláveis', () => {
  let adminToken = '';
  let adminGlobalToken = '';
  let presbiterioId = '';
  let igrejaId = '';
  let adminPessoaId = '';
  let adminUsuarioId = '';
  let globalPessoaId = '';
  let globalUsuarioId = '';
  let celulaId = '';
  let membroPessoaId = '';
  let membroVinculoId = '';
  let escolaId = '';
  let turmaId = '';
  let acompId = '';
  let muralId = '';
  let celulaCatId = '';
  let globalEscolaId = '';
  const ts = Date.now();

  beforeAll(async () => {
    resetLoginRateLimit();
    const igRes = await pool.query<{ id: string; presbiterio_id: string }>(
      `SELECT id, presbiterio_id FROM igrejas_locais WHERE slug = 'igreja-01' LIMIT 1`
    );
    igrejaId = igRes.rows[0]!.id;
    presbiterioId = igRes.rows[0]!.presbiterio_id;

    const senhaHash = await bcrypt.hash('Pr10@123456', 10);

    // Usuário ADMIN_LOCAL dedicado
    const adminEmail = `admin.local.pr10.${ts}@teste.org`;
    const apRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, status, lgpd_consent)
       VALUES ($1, 'Admin Local PR10', $2, 'ATIVO', TRUE) RETURNING id`,
      [igrejaId, adminEmail]
    );
    adminPessoaId = apRes.rows[0]!.id;

    const auRes = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, precisa_trocar_senha, primeiro_acesso_concluido)
       VALUES ($1, $2, $3, TRUE, FALSE, TRUE) RETURNING id`,
      [adminPessoaId, adminEmail, senhaHash]
    );
    adminUsuarioId = auRes.rows[0]!.id;

    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo)
       SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = 'ADMIN_LOCAL'`,
      [adminUsuarioId, igrejaId]
    );

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email_login: adminEmail, senha: 'Pr10@123456' });
    expect(loginRes.status).toBe(200);
    adminToken = loginRes.body.access_token;

    // Usuário ADMIN_GLOBAL dedicado para testar inferência de escopo em PRESBITERIO
    const globalEmail = `admin.global.pr10.${ts}@teste.org`;
    const gpRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, status, lgpd_consent)
       VALUES ($1, 'Admin Global PR10', $2, 'ATIVO', TRUE) RETURNING id`,
      [igrejaId, globalEmail]
    );
    globalPessoaId = gpRes.rows[0]!.id;

    const guRes = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, precisa_trocar_senha, primeiro_acesso_concluido)
       VALUES ($1, $2, $3, TRUE, FALSE, TRUE) RETURNING id`,
      [globalPessoaId, globalEmail, senhaHash]
    );
    globalUsuarioId = guRes.rows[0]!.id;

    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, presbiterio_id, igreja_id, ativo)
       SELECT $1, id, $2, NULL, TRUE FROM papeis WHERE codigo = 'ADMIN_GLOBAL'`,
      [globalUsuarioId, presbiterioId]
    );

    const globalLoginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email_login: globalEmail, senha: 'Pr10@123456' });
    expect(globalLoginRes.status).toBe(200);
    adminGlobalToken = globalLoginRes.body.access_token;

    const pRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, status, lgpd_consent)
       VALUES ($1, 'Membro PR10', $2, 'ATIVO', TRUE) RETURNING id`,
      [igrejaId, `membro.pr10.${ts}@teste.org`]
    );
    membroPessoaId = pRes.rows[0]!.id;

    const cRes = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome, dia_semana, perfil_genero, status)
       VALUES ($1, $2, 'QUARTA', 'AMBOS', 'ATIVO') RETURNING id`,
      [igrejaId, `Grupo PR10 ${ts}`]
    );
    celulaId = cRes.rows[0]!.id;

    const cmRes = await pool.query<{ id: string }>(
      `INSERT INTO celula_membros (igreja_id, celula_id, pessoa_id, funcao, ativo)
       VALUES ($1, $2, $3, 'MEMBRO', TRUE) RETURNING id`,
      [igrejaId, celulaId, membroPessoaId]
    );
    membroVinculoId = cmRes.rows[0]!.id;
  });

  afterAll(async () => {
    if (acompId) {
      await pool.query(`DELETE FROM ensino_acompanhamentos WHERE id = $1`, [acompId]);
    }
    if (turmaId) {
      await pool.query(`DELETE FROM ensino_turmas WHERE id = $1`, [turmaId]);
    }
    if (escolaId) {
      await pool.query(`DELETE FROM ensino_escolas WHERE id = $1`, [escolaId]);
    }
    if (globalEscolaId) {
      await pool.query(`DELETE FROM ensino_escolas WHERE id = $1`, [globalEscolaId]);
    }
    if (muralId) {
      await pool.query(`DELETE FROM agenda_murais WHERE id = $1`, [muralId]);
    }
    if (celulaCatId) {
      await pool.query(`DELETE FROM celula_categorias WHERE id = $1`, [celulaCatId]);
    }
    if (celulaId) {
      await pool.query(`DELETE FROM celulas WHERE id = $1`, [celulaId]);
    }
    if (membroPessoaId) {
      await pool.query(`DELETE FROM pessoas WHERE id = $1`, [membroPessoaId]);
    }
    if (adminUsuarioId) {
      await pool.query(`DELETE FROM usuarios WHERE id = $1`, [adminUsuarioId]);
    }
    if (adminPessoaId) {
      await pool.query(`DELETE FROM pessoas WHERE id = $1`, [adminPessoaId]);
    }
    if (globalUsuarioId) {
      await pool.query(`DELETE FROM usuarios WHERE id = $1`, [globalUsuarioId]);
    }
    if (globalPessoaId) {
      await pool.query(`DELETE FROM pessoas WHERE id = $1`, [globalPessoaId]);
    }
    await pool.query(`DELETE FROM auth_rate_limits WHERE escopo LIKE 'forgot_password:%' OR escopo LIKE 'login:%'`);
    resetForgotPasswordRateLimit();
    resetLoginRateLimit();
    await pool.end();
  });

  it('API-10 / DB-12 / SEC-12: trata 400 JSON inválido, 413 payload grande, 403 CORS, 404 JSON e códigos PG sem vazar detail', async () => {
    // 1. 400 JSON malformado
    const badJsonRes = await request(app)
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email_login": "quebrado"');
    expect(badJsonRes.status).toBe(400);
    expect(badJsonRes.body.error).toBe('INVALID_JSON');

    // 2. 413 Payload Too Large (> 2mb)
    const oversizedPayload = JSON.stringify({ email_login: 'a'.repeat(2_200_000) });
    const tooLargeRes = await request(app)
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send(oversizedPayload);
    expect(tooLargeRes.status).toBe(413);
    expect(tooLargeRes.body.error).toBe('PAYLOAD_TOO_LARGE');

    // 3. 404 JSON catch-all
    const notFoundRes = await request(app).get('/api/v1/rota-que-nao-existe-pr10');
    expect(notFoundRes.status).toBe(404);
    expect(notFoundRes.headers['content-type']).toMatch(/application\/json/i);
    expect(notFoundRes.body).toEqual({
      error: 'NOT_FOUND',
      message: 'Rota não encontrada.',
    });

    // 4. errorHandler unitário: CORS 403, PG 23505 sem detail, 23503 -> 409, 23514/22001 -> 400
    const next = vi.fn() as unknown as NextFunction;
    const req = {} as Request;

    const corsOut = createMockRes();
    errorHandler(new Error('Origem não permitida pelo CORS'), req, corsOut.res, next);
    expect(corsOut.state.statusCode).toBe(403);
    expect(corsOut.state.body?.error).toBe('CORS_FORBIDDEN');

    const dupOut = createMockRes();
    errorHandler(
      { code: '23505', detail: 'Key (cpf)=(12345678901) already exists.' },
      req,
      dupOut.res,
      next
    );
    expect(dupOut.state.statusCode).toBe(409);
    expect(dupOut.state.body?.error).toBe('CONFLICT');
    expect(dupOut.state.body?.details).toBeUndefined();
    expect(JSON.stringify(dupOut.state.body)).not.toContain('12345678901');

    const fkOut = createMockRes();
    errorHandler({ code: '23503', detail: 'Key still referenced' }, req, fkOut.res, next);
    expect(fkOut.state.statusCode).toBe(409);
    expect(fkOut.state.body?.error).toBe('CONFLICT');
    expect(fkOut.state.body?.details).toBeUndefined();

    const chkOut = createMockRes();
    errorHandler({ code: '23514', detail: 'chk_escopo_valido' }, req, chkOut.res, next);
    expect(chkOut.state.statusCode).toBe(400);
    expect(chkOut.state.body?.error).toBe('VALIDATION_ERROR');

    const lenOut = createMockRes();
    errorHandler({ code: '22001', detail: 'value too long' }, req, lenOut.res, next);
    expect(lenOut.state.statusCode).toBe(400);
    expect(lenOut.state.body?.error).toBe('VALIDATION_ERROR');

    // 5. Inferência de escopo PRESBITERIO para ADMIN_GLOBAL em createEscola omitindo escopo
    const escGlobalRes = await request(app)
      .post('/api/v1/ensino/escolas')
      .set({
        Authorization: `Bearer ${adminGlobalToken}`,
        'X-Context-Modo': 'PRESBITERIO',
      })
      .send({ nome: `Escola Global PR10 ${ts}` });
    expect(escGlobalRes.status).toBe(201);
    expect(escGlobalRes.body.data.escopo).toBe('PRESBITERIO');
    globalEscolaId = escGlobalRes.body.data.id;
  });

  it('SEC-15: /api/v1/health degradado retorna 503 genérico sem vazar detalhes internos do banco', async () => {
    const spy = vi
      .spyOn(db, 'checkDatabaseConnection')
      .mockRejectedValueOnce(new Error('connect ECONNREFUSED 10.0.0.42:5432 user=secret_admin'));
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const res = await request(app).get('/api/v1/health');
      expect(res.status).toBe(503);
      expect(res.body.status).toBe('error');
      expect(res.body.database).toBe('disconnected');
      expect(JSON.stringify(res.body)).not.toContain('ECONNREFUSED');
      expect(JSON.stringify(res.body)).not.toContain('10.0.0.42');
      expect(JSON.stringify(res.body)).not.toContain('secret_admin');
    } finally {
      spy.mockRestore();
      consoleSpy.mockRestore();
    }
  });

  it('API-10: envelope 429 padronizado com error string e Retry-After', async () => {
    resetForgotPasswordRateLimit();
    const email = `rl.pr10.${ts}@teste.org`;
    for (let i = 0; i < 5; i++) {
      await request(app).post('/api/v1/auth/forgot-password').send({ email });
    }
    const blocked = await request(app).post('/api/v1/auth/forgot-password').send({ email });
    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBeTruthy();
    expect(blocked.body.error).toBe('RATE_LIMIT_EXCEEDED');
    expect(typeof blocked.body.message).toBe('string');
  });

  it('API-14: validateDto em financeiro/agenda, 404 em reuniao inexistente e 400 em updateMembro vazio', async () => {
    const authHeaders = {
      Authorization: `Bearer ${adminToken}`,
      'X-Context-Modo': 'LOCAL',
      'X-Context-Igreja-Id': igrejaId,
    };

    // Agenda query inválida
    const evInvalid = await request(app)
      .get('/api/v1/agenda/eventos?status=INVALIDO')
      .set(authHeaders);
    expect(evInvalid.status).toBe(400);
    expect(evInvalid.body.error).toBe('VALIDATION_ERROR');

    // Feed ICS query inválida
    const icsInvalid = await request(app).get(
      '/api/v1/public/igreja-01/agenda.ics?categoria_id=nao-uuid'
    );
    expect(icsInvalid.status).toBe(400);
    expect(icsInvalid.body.error).toBe('VALIDATION_ERROR');

    // Financeiro params/query inválidos com ADMIN_LOCAL autenticado
    const finOrcInvalid = await request(app)
      .get('/api/v1/financeiro/orcamentos?ano_fiscal=abc')
      .set(authHeaders);
    expect(finOrcInvalid.status).toBe(400);
    expect(finOrcInvalid.body.error).toBe('VALIDATION_ERROR');

    const finContaInvalid = await request(app)
      .delete('/api/v1/financeiro/contas/nao-uuid')
      .set(authHeaders);
    expect(finContaInvalid.status).toBe(400);
    expect(finContaInvalid.body.error).toBe('VALIDATION_ERROR');

    const finVisaoInvalid = await request(app)
      .get('/api/v1/financeiro/visao-geral?janela=invalida')
      .set(authHeaders);
    expect(finVisaoInvalid.status).toBe(400);
    expect(finVisaoInvalid.body.error).toBe('VALIDATION_ERROR');

    // PATCH reunião inexistente -> 404 (nunca 200 { data: null })
    const reuniaoRes = await request(app)
      .patch(`/api/v1/celulas/${celulaId}/reunioes/00000000-0000-4000-8000-000000000099`)
      .set(authHeaders)
      .send({ tema: 'Teste 404' });
    expect(reuniaoRes.status).toBe(404);
    expect(reuniaoRes.body.error).toBe('NOT_FOUND');

    // PATCH membro com body vazio -> 400
    const membroEmptyRes = await request(app)
      .patch(`/api/v1/celulas/${celulaId}/membros/${membroVinculoId}`)
      .set(authHeaders)
      .send({});
    expect(membroEmptyRes.status).toBe(400);
    expect(membroEmptyRes.body.error).toBe('VALIDATION_ERROR');
  });

  it('API-15: PATCH limpa campos anuláveis com CASE WHEN e atualiza participantes em acompanhamento', async () => {
    const authHeaders = {
      Authorization: `Bearer ${adminToken}`,
      'X-Context-Modo': 'LOCAL',
      'X-Context-Igreja-Id': igrejaId,
    };

    // Escola: criar com descricao e limpar para null
    const escCreate = await request(app)
      .post('/api/v1/ensino/escolas')
      .set(authHeaders)
      .send({ nome: `Escola PR10 ${ts}`, descricao: 'Descricao inicial' });
    expect(escCreate.status).toBe(201);
    escolaId = escCreate.body.data.id;
    expect(escCreate.body.data.descricao).toBe('Descricao inicial');

    const escPatch = await request(app)
      .patch(`/api/v1/ensino/escolas/${escolaId}`)
      .set(authHeaders)
      .send({ descricao: null });
    expect(escPatch.status).toBe(200);
    expect(escPatch.body.data.descricao).toBeNull();

    // Turma: criar com descricao e limpar para null
    const turmaCreate = await request(app)
      .post('/api/v1/ensino/turmas')
      .set(authHeaders)
      .send({ escola_id: escolaId, nome: `Turma PR10 ${ts}`, descricao: 'Desc turma' });
    expect(turmaCreate.status).toBe(201);
    turmaId = turmaCreate.body.data.id;

    const turmaPatch = await request(app)
      .patch(`/api/v1/ensino/turmas/${turmaId}`)
      .set(authHeaders)
      .send({ descricao: null });
    expect(turmaPatch.status).toBe(200);
    expect(turmaPatch.body.data.descricao).toBeNull();

    // Categoria de grupo: limpar descricao para null
    const catCreate = await request(app)
      .post('/api/v1/celula-categorias')
      .set(authHeaders)
      .send({ nome: `Cat PR10 ${ts}`, descricao: 'Desc cat' });
    expect(catCreate.status).toBe(201);
    celulaCatId = catCreate.body.data.id;

    const catPatch = await request(app)
      .patch(`/api/v1/celula-categorias/${celulaCatId}`)
      .set(authHeaders)
      .send({ descricao: null });
    expect(catPatch.status).toBe(200);
    expect(catPatch.body.data.descricao).toBeNull();

    // Mural: limpar titulo e expira_em para null
    const muralCreate = await request(app)
      .post('/api/v1/agenda/murais')
      .set(authHeaders)
      .send({
        tipo_item: 'TEXTO',
        titulo: 'Titulo Inicial',
        conteudo_texto: 'Aviso PR10',
        expira_em: new Date(Date.now() + 86400_000).toISOString(),
      });
    expect(muralCreate.status).toBe(201);
    muralId = muralCreate.body.data.id;

    const muralPatch = await request(app)
      .patch(`/api/v1/agenda/murais/${muralId}`)
      .set(authHeaders)
      .send({ titulo: null, expira_em: null });
    expect(muralPatch.status).toBe(200);
    expect(muralPatch.body.data.titulo).toBeNull();
    expect(muralPatch.body.data.expira_em).toBeNull();

    // Acompanhamento: limpar celula_id e data_limite para null e sincronizar participantes
    const acompCreate = await request(app)
      .post('/api/v1/ensino/acompanhamentos')
      .set(authHeaders)
      .send({
        celula_id: celulaId,
        titulo: `Acomp PR10 ${ts}`,
        data_limite: '2026-12-31',
        participantes: [{ pessoa_id: membroPessoaId, papel: 'MEMBRO' }],
      });
    expect(acompCreate.status).toBe(201);
    acompId = acompCreate.body.data.id;

    const acompPatch = await request(app)
      .patch(`/api/v1/ensino/acompanhamentos/${acompId}`)
      .set(authHeaders)
      .send({
        celula_id: null,
        data_limite: null,
        participantes: [{ pessoa_id: membroPessoaId, papel: 'MEMBRO' }],
      });
    expect(acompPatch.status).toBe(200);
    expect(acompPatch.body.data.celula_id).toBeNull();
    expect(acompPatch.body.data.data_limite).toBeNull();
  });
});
