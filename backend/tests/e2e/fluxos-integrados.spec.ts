import crypto from 'crypto';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';

describe('E2E — Fluxos Integrados Ponta a Ponta e Smoke Test (13 Igrejas)', () => {
  let igreja1Id: string;
  let igreja2Id: string;
  let allIgrejaIds: string[] = [];

  let adminGlobalToken: string;
  let admin1Token: string;

  const createdPessoaIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdCelulaIds: string[] = [];
  const createdEventoIds: string[] = [];
  const createdTransacaoIds: string[] = [];

  beforeAll(async () => {
    const igRes = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE deleted_at IS NULL ORDER BY slug ASC`
    );
    allIgrejaIds = igRes.rows.map((r) => r.id);
    igreja1Id = allIgrejaIds[0]!;
    igreja2Id = allIgrejaIds[1]!;

    const senhaHash = await bcrypt.hash('E2e@123456', 10);
    const pRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES ($1, 'Admin E2E Local', 'e2e.admin1@teste.org', 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
      [igreja1Id]
    );
    const pId = pRes.rows[0]!.id;
    createdPessoaIds.push(pId);

    const uRes = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo)
       VALUES ($1, 'e2e.admin1@teste.org', $2, TRUE) RETURNING id`,
      [pId, senhaHash]
    );
    const uId = uRes.rows[0]!.id;
    createdUserIds.push(uId);

    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo)
       SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = 'ADMIN_LOCAL'`,
      [uId, igreja1Id]
    );

    const [lG, l1] = await Promise.all([
      request(app)
        .post('/api/v1/auth/login')
        .send({ email_login: 'admin@jovenspsp.org.br', senha: 'Admin@JPSP2026' }),
      request(app)
        .post('/api/v1/auth/login')
        .send({ email_login: 'e2e.admin1@teste.org', senha: 'E2e@123456' }),
    ]);

    adminGlobalToken = lG.body.access_token;
    admin1Token = l1.body.access_token;
  });

  afterAll(async () => {
    if (createdTransacaoIds.length > 0) {
      await pool.query(`DELETE FROM financeiro_transacoes WHERE id = ANY($1::uuid[])`, [createdTransacaoIds]);
    }
    if (createdEventoIds.length > 0) {
      await pool.query(`DELETE FROM agenda_evento_inscricoes WHERE evento_id = ANY($1::uuid[])`, [createdEventoIds]);
      await pool.query(`DELETE FROM agenda_eventos WHERE id = ANY($1::uuid[])`, [createdEventoIds]);
    }
    if (createdCelulaIds.length > 0) {
      await pool.query(`DELETE FROM celula_membros WHERE celula_id = ANY($1::uuid[])`, [createdCelulaIds]);
      await pool.query(`DELETE FROM celulas WHERE id = ANY($1::uuid[])`, [createdCelulaIds]);
    }
    if (createdPessoaIds.length > 0) {
      await pool.query(`DELETE FROM pessoa_transferencias WHERE pessoa_id = ANY($1::uuid[])`, [createdPessoaIds]);
    }
    if (createdUserIds.length > 0) {
      await pool.query(`DELETE FROM audit_logs WHERE usuario_id = ANY($1::uuid[])`, [createdUserIds]);
      await pool.query(`DELETE FROM usuario_papeis WHERE usuario_id = ANY($1::uuid[])`, [createdUserIds]);
      await pool.query(`DELETE FROM usuarios WHERE id = ANY($1::uuid[])`, [createdUserIds]);
    }
    if (createdPessoaIds.length > 0) {
      await pool.query(`DELETE FROM pessoas WHERE id = ANY($1::uuid[])`, [createdPessoaIds]);
    }
    await pool.end();
  });

  it('Fluxo 1 e 2: Visitante pela célula -> revisão local -> transferência inter-igrejas sem perda de ID', async () => {
    const celRes = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome, status) VALUES ($1, 'Célula E2E', 'ATIVO') RETURNING id`,
      [igreja1Id]
    );
    const celulaId = celRes.rows[0]!.id;
    createdCelulaIds.push(celulaId);

    const visRes = await request(app)
      .post(`/api/v1/celulas/${celulaId}/visitantes`)
      .set('Authorization', `Bearer ${admin1Token}`)
      .send({
        nome_completo: 'Visitante E2E Integrado',
        telefone: '+5511999991122',
        genero: 'NAO_INFORMADO',
        lgpd_consent: true,
      });
    expect(visRes.status).toBe(201);
    const visitanteId = (visRes.body.data?.pessoa?.id ?? visRes.body.pessoa?.id) as string;
    createdPessoaIds.push(visitanteId);

    // Ativar visitante na igreja 1
    const ativarRes = await request(app)
      .patch(`/api/v1/pessoas/${visitanteId}`)
      .set('Authorization', `Bearer ${admin1Token}`)
      .send({ status: 'ATIVO' });
    expect(ativarRes.status).toBe(200);

    // Transferir para igreja 2 via ADMIN_GLOBAL
    const transfRes = await request(app)
      .post(`/api/v1/pessoas/${visitanteId}/transferir`)
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO')
      .send({
        igreja_destino_id: igreja2Id,
        motivo: 'Mudança de bairro E2E',
      });
    expect(transfRes.status).toBe(200);
    const pAfter = await pool.query<{ igreja_id: string }>(`SELECT igreja_id FROM pessoas WHERE id = $1`, [visitanteId]);
    expect(pAfter.rows[0]?.igreja_id).toBe(igreja2Id);
  });

  it('Fluxo 3 e 4: Evento global pago -> inscrição -> receita vinculada -> check-in offline -> consolidado financeiro', async () => {
    // Criar evento global pago
    const evRes = await request(app)
      .post('/api/v1/agenda/eventos')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO')
      .send({
        escopo: 'PRESBITERIO',
        titulo: 'Conferência E2E',
        inicio_em: '2026-12-20T09:00:00Z',
        fim_em: '2026-12-20T18:00:00Z',
        pago: true,
        valor_inscricao: 80.0,
        status: 'PUBLICADO',
      });
    expect(evRes.status).toBe(201);
    const eventoId = evRes.body.data.id as string;
    createdEventoIds.push(eventoId);

    // Inscrição local na Igreja 1
    const inscRes = await request(app)
      .post(`/api/v1/agenda/eventos/${eventoId}/inscricoes`)
      .set('Authorization', `Bearer ${admin1Token}`)
      .send({
        visitante_nome: 'Participante E2E',
        visitante_email: 'part.e2e@teste.org',
      });
    expect(inscRes.status).toBe(201);
    const inscricao = inscRes.body.data[0];

    // Registrar receita vinculada à inscrição
    const transRes = await request(app)
      .post('/api/v1/financeiro/transacoes')
      .set('Authorization', `Bearer ${admin1Token}`)
      .send({
        tipo: 'RECEITA',
        status: 'PAGO',
        descricao: 'Inscrição Conferência E2E',
        valor: 80.0,
        data_competencia: '2026-12-06',
        data_vencimento: '2026-12-06',
        data_pagamento: '2026-12-06',
        inscricao_evento_id: inscricao.id,
      });
    expect(transRes.status).toBe(201);
    createdTransacaoIds.push(transRes.body.data.id);

    // Check-in offline idempotente
    const checkinSync = await request(app)
      .post(`/api/v1/agenda/eventos/${eventoId}/checkin/sync`)
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO')
      .send({
        registros: [
          {
            local_id: crypto.randomUUID(),
            codigo_checkin: inscricao.codigo_checkin,
            checkin_em: new Date().toISOString(),
          },
        ],
      });
    expect(checkinSync.status).toBe(200);
    expect(checkinSync.body.data).toBeDefined();

    // Consolidado financeiro do Presbitério
    const consRes = await request(app)
      .get('/api/v1/financeiro/consolidado-presbiterio')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO');
    expect(consRes.status).toBe(200);
    expect(consRes.body.data.igrejas.length).toBeGreaterThanOrEqual(13);
  });

  it('Smoke Test (F8.5): Healthcheck e alternância do ADMIN_GLOBAL entre Presbitério e 13 igrejas', async () => {
    const health = await request(app).get('/api/v1/health');
    expect(health.status).toBe(200);
    expect(health.body.status).toBe('ok');
    expect(health.body.database).toBe('connected');

    const presbDash = await request(app)
      .get('/api/v1/dashboard/presbiterio?periodo=30d')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO');
    expect(presbDash.status).toBe(200);
    expect(presbDash.body.data.comparativo_igrejas.length).toBeGreaterThanOrEqual(13);

    // Alternar por todas as 13 igrejas (verificando tenantGuard + contexto)
    for (const igId of allIgrejaIds.slice(0, 13)) {
      const igDash = await request(app)
        .get('/api/v1/financeiro/visao-geral')
        .set('Authorization', `Bearer ${adminGlobalToken}`)
        .set('X-Context-Modo', 'LOCAL')
        .set('X-Context-Igreja-Id', igId);
      expect(igDash.status).toBe(200);
    }
  });
});
