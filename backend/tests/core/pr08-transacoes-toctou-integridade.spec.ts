import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';
import * as estudoService from '../../src/modules/ensino/services/estudo.service';
import type { INotificationService } from '../../src/modules/notificacoes/services/notification.service';

describe('PR-08 (P1) — Integridade Transacional, TOCTOU, Unicidade email_login e Proteção de Histórico', () => {
  const ts = Date.now();
  let presbiterioId: string;
  let igrejaAId: string;
  let igrejaBId: string;
  let adminGlobalToken: string;
  let adminAToken: string;
  let adminAPessoaId: string;
  let adminAUserId: string;

  const createdIgrejaIds: string[] = [];
  const createdCelulaIds: string[] = [];
  const createdPessoaIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdEventoIds: string[] = [];
  const createdEstudoIds: string[] = [];
  const createdCatEstudoIds: string[] = [];
  const createdContaIds: string[] = [];
  const createdOrcamentoIds: string[] = [];
  const createdTransacaoIds: string[] = [];

  beforeAll(async () => {
    const presbRes = await pool.query<{ id: string }>(`SELECT id FROM presbiterios LIMIT 1`);
    presbiterioId = presbRes.rows[0]!.id;

    const igRes = await pool.query<{ id: string; slug: string }>(
      `SELECT id, slug FROM igrejas_locais WHERE slug IN ('igreja-01', 'igreja-02') ORDER BY slug ASC`
    );
    igrejaAId = igRes.rows[0]!.id;
    igrejaBId = igRes.rows[1]!.id;

    const gLogin = await request(app).post('/api/v1/auth/login').send({
      email_login: 'admin@jovenspsp.org.br',
      senha: 'Admin@JPSP2026',
    });
    expect(gLogin.status).toBe(200);
    adminGlobalToken = gLogin.body.access_token as string;

    const senhaHash = await bcrypt.hash('Pr08Admin@123', 10);
    const adminEmail = `pr08.admin.${ts}@teste.org`;
    const pRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, status, lgpd_consent)
       VALUES ($1, 'Admin PR08', $2, 'ATIVO', TRUE) RETURNING id`,
      [igrejaAId, adminEmail]
    );
    adminAPessoaId = pRes.rows[0]!.id;
    createdPessoaIds.push(adminAPessoaId);

    const uRes = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, precisa_trocar_senha, primeiro_acesso_concluido)
       VALUES ($1, $2, $3, TRUE, FALSE, TRUE) RETURNING id`,
      [adminAPessoaId, adminEmail, senhaHash]
    );
    adminAUserId = uRes.rows[0]!.id;
    createdUserIds.push(adminAUserId);

    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo)
       SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = 'ADMIN_LOCAL'`,
      [adminAUserId, igrejaAId]
    );

    const aLogin = await request(app).post('/api/v1/auth/login').send({
      email_login: adminEmail,
      senha: 'Pr08Admin@123',
    });
    expect(aLogin.status).toBe(200);
    adminAToken = aLogin.body.access_token as string;
  });

  afterAll(async () => {
    if (createdEstudoIds.length > 0) {
      await pool.query(`DELETE FROM celula_reunioes WHERE estudo_id = ANY($1::uuid[])`, [
        createdEstudoIds,
      ]);
      await pool.query(`DELETE FROM ensino_estudo_grupos WHERE estudo_id = ANY($1::uuid[])`, [
        createdEstudoIds,
      ]);
      await pool.query(`DELETE FROM ensino_estudos WHERE id = ANY($1::uuid[])`, [createdEstudoIds]);
    }
    if (createdCatEstudoIds.length > 0) {
      await pool.query(`DELETE FROM ensino_estudo_categorias WHERE id = ANY($1::uuid[])`, [
        createdCatEstudoIds,
      ]);
    }
    if (createdEventoIds.length > 0) {
      await pool.query(`DELETE FROM agenda_evento_inscricoes WHERE evento_id = ANY($1::uuid[])`, [
        createdEventoIds,
      ]);
      await pool.query(`DELETE FROM agenda_eventos WHERE id = ANY($1::uuid[])`, [createdEventoIds]);
    }
    if (createdOrcamentoIds.length > 0) {
      await pool.query(`DELETE FROM financeiro_orcamento_linhas WHERE orcamento_id = ANY($1::uuid[])`, [
        createdOrcamentoIds,
      ]);
      await pool.query(`DELETE FROM financeiro_orcamentos WHERE id = ANY($1::uuid[])`, [
        createdOrcamentoIds,
      ]);
    }
    if (createdTransacaoIds.length > 0) {
      await pool.query(`DELETE FROM financeiro_transacoes WHERE id = ANY($1::uuid[])`, [
        createdTransacaoIds,
      ]);
    }
    if (createdContaIds.length > 0) {
      await pool.query(`DELETE FROM financeiro_transacoes WHERE conta_id = ANY($1::uuid[])`, [
        createdContaIds,
      ]);
      await pool.query(`DELETE FROM financeiro_contas WHERE id = ANY($1::uuid[])`, [createdContaIds]);
    }
    if (createdCelulaIds.length > 0) {
      await pool.query(`DELETE FROM celula_reunioes WHERE celula_id = ANY($1::uuid[])`, [
        createdCelulaIds,
      ]);
      await pool.query(`DELETE FROM celula_membros WHERE celula_id = ANY($1::uuid[])`, [
        createdCelulaIds,
      ]);
      await pool.query(`DELETE FROM usuario_papeis WHERE celula_id = ANY($1::uuid[])`, [
        createdCelulaIds,
      ]);
      await pool.query(`DELETE FROM celulas WHERE id = ANY($1::uuid[])`, [createdCelulaIds]);
    }
    if (createdUserIds.length > 0) {
      await pool.query(`DELETE FROM audit_logs WHERE usuario_id = ANY($1::uuid[])`, [
        createdUserIds,
      ]);
      await pool.query(`DELETE FROM push_subscriptions WHERE usuario_id = ANY($1::uuid[])`, [
        createdUserIds,
      ]);
      await pool.query(`DELETE FROM usuario_papeis WHERE usuario_id = ANY($1::uuid[])`, [
        createdUserIds,
      ]);
      await pool.query(`DELETE FROM usuarios WHERE id = ANY($1::uuid[])`, [createdUserIds]);
    }
    if (createdPessoaIds.length > 0) {
      await pool.query(`DELETE FROM igreja_designacoes WHERE pessoa_id = ANY($1::uuid[])`, [
        createdPessoaIds,
      ]);
      await pool.query(`DELETE FROM pessoa_transferencias WHERE pessoa_id = ANY($1::uuid[])`, [
        createdPessoaIds,
      ]);
      await pool.query(`DELETE FROM celula_reuniao_presencas WHERE pessoa_id = ANY($1::uuid[])`, [
        createdPessoaIds,
      ]);
      await pool.query(`DELETE FROM celula_membros WHERE pessoa_id = ANY($1::uuid[])`, [
        createdPessoaIds,
      ]);
      await pool.query(`DELETE FROM pessoas WHERE id = ANY($1::uuid[])`, [createdPessoaIds]);
    }
    if (createdIgrejaIds.length > 0) {
      await pool.query(`DELETE FROM audit_logs WHERE igreja_id = ANY($1::uuid[])`, [
        createdIgrejaIds,
      ]);
      await pool.query(`DELETE FROM igreja_designacoes WHERE igreja_id = ANY($1::uuid[])`, [
        createdIgrejaIds,
      ]);
      await pool.query(`DELETE FROM push_subscriptions WHERE igreja_id = ANY($1::uuid[])`, [
        createdIgrejaIds,
      ]);
      await pool.query(`DELETE FROM usuario_papeis WHERE igreja_id = ANY($1::uuid[])`, [
        createdIgrejaIds,
      ]);
      await pool.query(`DELETE FROM celula_membros WHERE igreja_id = ANY($1::uuid[])`, [
        createdIgrejaIds,
      ]);
      await pool.query(`DELETE FROM celulas WHERE igreja_id = ANY($1::uuid[])`, [createdIgrejaIds]);
      await pool.query(`DELETE FROM usuarios WHERE pessoa_id IN (SELECT id FROM pessoas WHERE igreja_id = ANY($1::uuid[]))`, [
        createdIgrejaIds,
      ]);
      await pool.query(`DELETE FROM pessoas WHERE igreja_id = ANY($1::uuid[])`, [createdIgrejaIds]);
      await pool.query(`DELETE FROM igrejas_locais WHERE id = ANY($1::uuid[])`, [createdIgrejaIds]);
    }
  });

  it('DB-04: email_login VARCHAR(255), unicidade LOWER(TRIM), UNIQUE parcial em usuario_papeis e bloqueio de email=null com usuário vinculado', async () => {
    const localPart = `usuario.longo.${ts}.${'a'.repeat(185)}`;
    const longEmail = `${localPart}@exemplo-igreja.org`;
    expect(longEmail.length).toBeGreaterThan(200);
    expect(longEmail.length).toBeLessThanOrEqual(255);

    const createRes = await request(app)
      .post('/api/v1/pessoas')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        categoriaPessoa: 'MEMBRO',
        nomeCompleto: 'Pessoa Email Longo PR08',
        email: `  ${longEmail.toUpperCase()}  `,
        criarAcesso: true,
        perfilAcesso: 'MEMBRO',
        senhaInicial: 'SenhaLonga@123',
        lgpdConsent: true,
      });
    expect(createRes.status).toBe(201);
    const pessoaId = createRes.body.data.id as string;
    createdPessoaIds.push(pessoaId);

    const uRes = await pool.query<{ id: string; email_login: string }>(
      `SELECT id, email_login FROM usuarios WHERE pessoa_id = $1`,
      [pessoaId]
    );
    const userId = uRes.rows[0]!.id;
    createdUserIds.push(userId);
    expect(uRes.rows[0]!.email_login).toBe(longEmail);

    // Tentativa de limpar email = null em pessoa com usuário vinculado -> 400 EMAIL_REQUIRED_FOR_USER
    const clearEmailRes = await request(app)
      .patch(`/api/v1/pessoas/${pessoaId}`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ email: null });
    expect(clearEmailRes.status).toBe(400);
    expect(clearEmailRes.body.error).toBe('EMAIL_REQUIRED_FOR_USER');

    // Tentativa de violar UNIQUE funcional LOWER(TRIM(email_login)) diretamente no PostgreSQL -> 23505
    const p2Res = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, status, lgpd_consent)
       VALUES ($1, 'Pessoa Dup Email DB04', 'ATIVO', TRUE) RETURNING id`,
      [igrejaAId]
    );
    createdPessoaIds.push(p2Res.rows[0]!.id);
    await expect(
      pool.query(
        `INSERT INTO usuarios (pessoa_id, email_login, senha_hash)
         VALUES ($1, $2, 'hash-qualquer')`,
        [p2Res.rows[0]!.id, `  ${longEmail.toUpperCase()}  `]
      )
    ).rejects.toMatchObject({ code: '23505' });

    // Tentativa de inserir papel ativo duplicado em usuario_papeis -> 23505
    await expect(
      pool.query(
        `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo)
         SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = 'MEMBRO'`,
        [userId, igrejaAId]
      )
    ).rejects.toMatchObject({ code: '23505' });
  });

  it('DB-03: bloqueia hardDeletePessoa com 409 PERSON_HAS_OPERATIONAL_HISTORY preservando presenças e histórico', async () => {
    const pRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, status, lgpd_consent)
       VALUES ($1, 'Pessoa Com Historico PR08', 'ATIVO', TRUE) RETURNING id`,
      [igrejaAId]
    );
    const pessoaId = pRes.rows[0]!.id;
    createdPessoaIds.push(pessoaId);

    const celRes = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome, dia_semana, perfil_genero)
       VALUES ($1, 'Celula Historico PR08', 'TERCA', 'AMBOS') RETURNING id`,
      [igrejaAId]
    );
    const celulaId = celRes.rows[0]!.id;
    createdCelulaIds.push(celulaId);

    await pool.query(
      `INSERT INTO celula_membros (igreja_id, celula_id, pessoa_id, funcao, ativo)
       VALUES ($1, $2, $3, 'MEMBRO', TRUE)`,
      [igrejaAId, celulaId, pessoaId]
    );

    const reuRes = await pool.query<{ id: string }>(
      `INSERT INTO celula_reunioes (igreja_id, celula_id, data_reuniao, tema, qtd_visitantes)
       VALUES ($1, $2, '2026-12-01', 'Reuniao Historica PR08', 0) RETURNING id`,
      [igrejaAId, celulaId]
    );
    await pool.query(
      `INSERT INTO celula_reuniao_presencas (reuniao_id, pessoa_id, presente)
       VALUES ($1, $2, TRUE)`,
      [reuRes.rows[0]!.id, pessoaId]
    );

    const delRes = await request(app)
      .delete(`/api/v1/pessoas/${pessoaId}`)
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(delRes.status).toBe(409);
    expect(delRes.body.error).toBe('PERSON_HAS_OPERATIONAL_HISTORY');
    expect(delRes.body.details?.vinculos_historicos).toContain('celula_reuniao_presencas');

    // Registro e presença permanecem íntegros
    const presencaCheck = await pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM celula_reuniao_presencas WHERE pessoa_id = $1`,
      [pessoaId]
    );
    expect(Number(presencaCheck.rows[0]!.total)).toBe(1);
  });

  it('DB-10: soft-delete de pessoa/grupo/igreja encerra vínculos filhos, filtra total_membros e bloqueia tenantGuard', async () => {
    // 1. Criar igreja temporária com célula, usuário ADMIN_LOCAL e designação
    const igRes = await pool.query<{ id: string }>(
      `INSERT INTO igrejas_locais (presbiterio_id, nome_igreja, nome_juventude, slug, cor_primaria)
       VALUES ($1, 'Igreja SoftDelete PR08', 'Juventude SoftDelete PR08', $2, '#1E3A8A')
       RETURNING id`,
      [presbiterioId, `pr08-soft-${ts}`]
    );
    const softIgrejaId = igRes.rows[0]!.id;
    createdIgrejaIds.push(softIgrejaId);

    const celRes = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome, dia_semana, perfil_genero)
       VALUES ($1, 'Celula SoftDelete PR08', 'QUINTA', 'AMBOS') RETURNING id`,
      [softIgrejaId]
    );
    const softCelulaId = celRes.rows[0]!.id;
    createdCelulaIds.push(softCelulaId);

    const senhaHash = await bcrypt.hash('Soft@123456', 10);
    const pAdminRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, status, lgpd_consent)
       VALUES ($1, 'Admin SoftDelete', $2, 'ATIVO', TRUE) RETURNING id`,
      [softIgrejaId, `soft.admin.${ts}@teste.org`]
    );
    const softAdminPessoaId = pAdminRes.rows[0]!.id;
    createdPessoaIds.push(softAdminPessoaId);

    const uAdminRes = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, precisa_trocar_senha, primeiro_acesso_concluido)
       VALUES ($1, $2, $3, TRUE, FALSE, TRUE) RETURNING id`,
      [softAdminPessoaId, `soft.admin.${ts}@teste.org`, senhaHash]
    );
    const softAdminUserId = uAdminRes.rows[0]!.id;
    createdUserIds.push(softAdminUserId);

    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo)
       SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = 'ADMIN_LOCAL'`,
      [softAdminUserId, softIgrejaId]
    );
    await pool.query(
      `INSERT INTO igreja_designacoes (igreja_id, pessoa_id, tipo_designacao, ativo)
       VALUES ($1, $2, 'FINANCEIRO', TRUE)`,
      [softIgrejaId, softAdminPessoaId]
    );

    const pVisRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, status, lgpd_consent)
       VALUES ($1, 'Visitante SoftDelete', 'VISITANTE', TRUE) RETURNING id`,
      [softIgrejaId]
    );
    const visitanteId = pVisRes.rows[0]!.id;
    createdPessoaIds.push(visitanteId);

    await pool.query(
      `INSERT INTO celula_membros (igreja_id, celula_id, pessoa_id, funcao, ativo)
       VALUES ($1, $2, $3, 'LIDER', TRUE), ($1, $2, $4, 'VISITANTE', TRUE)`,
      [softIgrejaId, softCelulaId, softAdminPessoaId, visitanteId]
    );

    const softLogin = await request(app).post('/api/v1/auth/login').send({
      email_login: `soft.admin.${ts}@teste.org`,
      senha: 'Soft@123456',
    });
    expect(softLogin.status).toBe(200);
    const softAdminToken = softLogin.body.access_token as string;

    // Arquivar visitante -> reduz total_membros e restaura preservando status VISITANTE
    const archVis = await request(app)
      .patch(`/api/v1/pessoas/${visitanteId}/arquivar`)
      .set('Authorization', `Bearer ${softAdminToken}`)
      .send({ arquivar: true });
    expect(archVis.status).toBe(200);

    const celAfterArchVis = await request(app)
      .get(`/api/v1/celulas/${softCelulaId}`)
      .set('Authorization', `Bearer ${softAdminToken}`);
    expect(celAfterArchVis.status).toBe(200);
    expect(celAfterArchVis.body.data.total_membros).toBe(1);

    const restoreVis = await request(app)
      .patch(`/api/v1/pessoas/${visitanteId}/arquivar`)
      .set('Authorization', `Bearer ${softAdminToken}`)
      .send({ arquivar: false });
    expect(restoreVis.status).toBe(200);
    expect(restoreVis.body.data.status).toBe('VISITANTE');

    // softDeleteIgreja -> revoga vínculos e bloqueia tenantGuard imediatamente
    const delIg = await request(app)
      .delete(`/api/v1/igrejas/${softIgrejaId}`)
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO');
    expect(delIg.status).toBe(200);

    const guardAfterDel = await request(app)
      .get('/api/v1/pessoas')
      .set('Authorization', `Bearer ${softAdminToken}`);
    expect([401, 403]).toContain(guardAfterDel.status);

    // Mesmo se um papel ativo fosse reinserido manualmente para igreja arquivada, tenantGuard deve bloquear
    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo)
       SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = 'ADMIN_LOCAL'
       ON CONFLICT DO NOTHING`,
      [softAdminUserId, softIgrejaId]
    );
    await pool.query(
      `UPDATE usuarios SET versao_token = versao_token WHERE id = $1`,
      [softAdminUserId]
    );
    const reLogin = await request(app).post('/api/v1/auth/login').send({
      email_login: `soft.admin.${ts}@teste.org`,
      senha: 'Soft@123456',
    });
    expect(reLogin.status).toBe(403);
  });

  it('DB-05 (Promise.all): check-in concorrente, syncReunioesOffline concorrente e transferirCelula preservando histórico', async () => {
    // 1. Check-in concorrente (5 chamadas simultâneas -> exatamente 1 x 200 e 4 x 409)
    const evRes = await pool.query<{ id: string }>(
      `INSERT INTO agenda_eventos (escopo, igreja_id, titulo, inicio_em, status)
       VALUES ('LOCAL', $1, $2, NOW() + INTERVAL '3 days', 'PUBLICADO') RETURNING id`,
      [igrejaAId, `Evento Concorrencia PR08 ${ts}`]
    );
    const eventoId = evRes.rows[0]!.id;
    createdEventoIds.push(eventoId);

    const codigoCheckin = `PR08-${String(ts).slice(-6)}`;
    await pool.query(
      `INSERT INTO agenda_evento_inscricoes (evento_id, igreja_id, pessoa_id, status_inscricao, codigo_checkin)
       VALUES ($1, $2, $3, 'CONFIRMADA', $4)`,
      [eventoId, igrejaAId, adminAPessoaId, codigoCheckin]
    );

    const checkinResults = await Promise.all(
      Array.from({ length: 5 }, () =>
        request(app)
          .post(`/api/v1/agenda/eventos/${eventoId}/checkin`)
          .set('Authorization', `Bearer ${adminAToken}`)
          .send({ codigo_checkin: codigoCheckin })
      )
    );
    const status200 = checkinResults.filter((r) => r.status === 200);
    const status409 = checkinResults.filter((r) => r.status === 409);
    expect(status200).toHaveLength(1);
    expect(status409).toHaveLength(4);

    // 2. syncReunioesOffline concorrente (com pessoa arquivada ignorada sem erro 500/404)
    const celARes = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome, dia_semana, perfil_genero)
       VALUES ($1, $2, 'QUARTA', 'AMBOS') RETURNING id`,
      [igrejaAId, `Celula Sync A PR08 ${ts}`]
    );
    const celBRes = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome, dia_semana, perfil_genero)
       VALUES ($1, $2, 'SEXTA', 'AMBOS') RETURNING id`,
      [igrejaAId, `Celula Sync B PR08 ${ts}`]
    );
    const celAId = celARes.rows[0]!.id;
    const celBId = celBRes.rows[0]!.id;
    createdCelulaIds.push(celAId, celBId);

    const localId = crypto.randomUUID();
    const deletedMemberId = crypto.randomUUID();
    const syncPayload = {
      reunioes: [
        {
          local_id: localId,
          data_reuniao: '2026-12-10',
          tema: 'Sync Concorrente PR08',
          qtd_visitantes: 0,
          presencas: [
            { pessoa_id: adminAPessoaId, presente: true },
            { pessoa_id: deletedMemberId, presente: true },
          ],
          criado_em: new Date().toISOString(),
        },
      ],
    };

    const syncResponses = await Promise.all(
      Array.from({ length: 4 }, () =>
        request(app)
          .post(`/api/v1/celulas/${celAId}/reunioes/sync`)
          .set('Authorization', `Bearer ${adminAToken}`)
          .send(syncPayload)
      )
    );
    for (const r of syncResponses) {
      expect(r.status).toBe(200);
    }
    const totalSincronizadas = syncResponses.reduce(
      (sum, r) => sum + Number(r.body.data.sincronizadas),
      0
    );
    expect(totalSincronizadas).toBe(1);

    const dbReuCount = await pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM celula_reunioes WHERE offline_local_id = $1`,
      [localId]
    );
    expect(Number(dbReuCount.rows[0]!.total)).toBe(1);

    // 3. transferirCelula A -> B -> A preserva histórico inativo anterior
    const pTransfRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, status, lgpd_consent)
       VALUES ($1, 'Pessoa Transf Celula PR08', 'ATIVO', TRUE) RETURNING id`,
      [igrejaAId]
    );
    const pTransfId = pTransfRes.rows[0]!.id;
    createdPessoaIds.push(pTransfId);

    const t1 = await request(app)
      .post(`/api/v1/pessoas/${pTransfId}/transferir-celula`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ celula_destino_id: celAId, funcao: 'MEMBRO' });
    expect(t1.status).toBe(200);

    const t2 = await request(app)
      .post(`/api/v1/pessoas/${pTransfId}/transferir-celula`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ celula_destino_id: celBId, funcao: 'MEMBRO' });
    expect(t2.status).toBe(200);

    const t3 = await request(app)
      .post(`/api/v1/pessoas/${pTransfId}/transferir-celula`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ celula_destino_id: celAId, funcao: 'MEMBRO' });
    expect(t3.status).toBe(200);

    const historicoCelA = await pool.query<{ ativo: boolean }>(
      `SELECT ativo FROM celula_membros WHERE pessoa_id = $1 AND celula_id = $2 ORDER BY ativo ASC`,
      [pTransfId, celAId]
    );
    expect(historicoCelA.rows).toHaveLength(2);
    expect(historicoCelA.rows.map((r) => r.ativo)).toEqual([false, true]);
  });

  it('API-12: createEstudo valida categoria cross-tenant e dispara push somente pós-COMMIT; prepararReunioes concorrente não duplica', async () => {
    const catBRes = await pool.query<{ id: string }>(
      `INSERT INTO ensino_estudo_categorias (escopo, igreja_id, nome)
       VALUES ('LOCAL', $1, $2) RETURNING id`,
      [igrejaBId, `Cat Estudo B PR08 ${ts}`]
    );
    const catBId = catBRes.rows[0]!.id;
    createdCatEstudoIds.push(catBId);

    const crossCatRes = await request(app)
      .post('/api/v1/ensino/estudos')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ titulo: 'Estudo Cat Cross', categoria_id: catBId });
    expect(crossCatRes.status).toBe(403);

    const celRes = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome, dia_semana, perfil_genero)
       VALUES ($1, $2, 'SABADO', 'AMBOS') RETURNING id`,
      [igrejaAId, `Celula Estudo PR08 ${ts}`]
    );
    const celulaId = celRes.rows[0]!.id;
    createdCelulaIds.push(celulaId);

    let gruposVisiveisNoMomentoDoPush = -1;
    let reunioesVisiveisNoMomentoDoPush = -1;
    let resolvePush!: () => void;
    const pushDone = new Promise<void>((resolve) => {
      resolvePush = resolve;
    });
    const mockNotif = {
      notificarNovoEstudo: vi.fn().mockImplementation(async (params: { estudoId: string }) => {
        try {
          const [gRes, rRes] = await Promise.all([
            pool.query<{ total: string }>(
              `SELECT COUNT(*)::text AS total FROM ensino_estudo_grupos WHERE estudo_id = $1`,
              [params.estudoId]
            ),
            pool.query<{ total: string }>(
              `SELECT COUNT(*)::text AS total FROM celula_reunioes WHERE estudo_id = $1`,
              [params.estudoId]
            ),
          ]);
          gruposVisiveisNoMomentoDoPush = Number(gRes.rows[0]!.total);
          reunioesVisiveisNoMomentoDoPush = Number(rRes.rows[0]!.total);
        } finally {
          resolvePush();
        }
      }),
    } as unknown as INotificationService;

    const fakeReq = {
      activeRoles: ['ADMIN_LOCAL'],
      contextModo: 'LOCAL',
      tenantIgrejaId: igrejaAId,
      presbiterioId: null,
      user: { id: adminAUserId, pessoa_id: adminAPessoaId },
      ip: '127.0.0.1',
    } as unknown as Parameters<typeof estudoService.createEstudo>[0];

    const created = await estudoService.createEstudo(
      fakeReq,
      {
        titulo: `Estudo Transacional PR08 ${ts}`,
        datas_planejadas: ['2026-12-20'],
        grupo_ids: [celulaId],
        gerar_reunioes: true,
      },
      mockNotif
    );
    const estudoId = created.id as string;
    createdEstudoIds.push(estudoId);

    expect(mockNotif.notificarNovoEstudo).toHaveBeenCalledTimes(1);
    await pushDone;
    expect(gruposVisiveisNoMomentoDoPush).toBe(1);
    expect(reunioesVisiveisNoMomentoDoPush).toBe(1);

    // Concorrência em gerar_reunioes: true
    const patchCalls = await Promise.all(
      Array.from({ length: 4 }, () =>
        request(app)
          .patch(`/api/v1/ensino/estudos/${estudoId}`)
          .set('Authorization', `Bearer ${adminAToken}`)
          .send({
            datas_planejadas: ['2026-12-20', '2026-12-27'],
            grupo_ids: [celulaId],
            gerar_reunioes: true,
          })
      )
    );
    for (const r of patchCalls) {
      expect(r.status).toBe(200);
    }

    const reuCountRes = await pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM celula_reunioes WHERE estudo_id = $1`,
      [estudoId]
    );
    expect(Number(reuCountRes.rows[0]!.total)).toBe(2);
  });

  it('DB-15 / DB-16 (Promise.all): importação concorrente sem duplicar, upsert concorrente de orçamento e bloqueio de TRANSF_* em batchUpdateStatus', async () => {
    const c1Res = await request(app)
      .post('/api/v1/financeiro/contas')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ nome: `Conta 1 PR08 ${ts}`, saldo_inicial: 500 });
    const c2Res = await request(app)
      .post('/api/v1/financeiro/contas')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ nome: `Conta 2 PR08 ${ts}`, saldo_inicial: 100 });
    expect(c1Res.status).toBe(201);
    expect(c2Res.status).toBe(201);
    const conta1Id = c1Res.body.data.id as string;
    const conta2Id = c2Res.body.data.id as string;
    createdContaIds.push(conta1Id, conta2Id);

    // 1. Importação CSV concorrente (4 chamadas simultâneas -> exatamente 2 transações criadas)
    const csv = [
      'data;descricao;valor;tipo',
      `2026-12-11;Oferta Concorrente A ${ts};75,50;RECEITA`,
      `2026-12-12;Despesa Concorrente B ${ts};32,00;DESPESA`,
    ].join('\n');

    const importResults = await Promise.all(
      Array.from({ length: 4 }, () =>
        request(app)
          .post('/api/v1/financeiro/transacoes/importar')
          .set('Authorization', `Bearer ${adminAToken}`)
          .send({ formato: 'CSV', conteudo: csv, conta_id: conta1Id, confirmar: true })
      )
    );
    for (const r of importResults) {
      expect([200, 201]).toContain(r.status);
    }
    const somaImportados = importResults.reduce(
      (sum, r) => sum + Number(r.body.data.importados),
      0
    );
    expect(somaImportados).toBe(2);

    const dbImportCount = await pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM financeiro_transacoes WHERE conta_id = $1 AND deleted_at IS NULL`,
      [conta1Id]
    );
    expect(Number(dbImportCount.rows[0]!.total)).toBe(2);

    // 2. Upsert concorrente de linhas de orçamento (incluindo categoria/centro_custo NULL)
    const orcRes = await request(app)
      .post('/api/v1/financeiro/orcamentos')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ ano_fiscal: 2028, nome: `Orcamento PR08 ${ts}`, metodo_contabil: 'CAIXA' });
    expect(orcRes.status).toBe(201);
    const orcId = orcRes.body.data.id as string;
    createdOrcamentoIds.push(orcId);

    const orcResults = await Promise.all(
      Array.from({ length: 4 }, (_, i) =>
        request(app)
          .patch(`/api/v1/financeiro/orcamentos/${orcId}/linhas`)
          .set('Authorization', `Bearer ${adminAToken}`)
          .send({
            linhas: [
              { categoria_id: null, centro_custo_id: null, mes: 6, valor_planejado: 100 + i },
            ],
          })
      )
    );
    for (const r of orcResults) {
      expect(r.status).toBe(200);
    }
    const orcLinesCount = await pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM financeiro_orcamento_linhas WHERE orcamento_id = $1 AND mes = 6`,
      [orcId]
    );
    expect(Number(orcLinesCount.rows[0]!.total)).toBe(1);

    // 3. batchUpdateStatus bloqueia TRANSF_ENVIADA / TRANSF_RECEBIDA
    const transfRes = await request(app)
      .post('/api/v1/financeiro/transacoes/transferencia')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        conta_origem_id: conta1Id,
        conta_destino_id: conta2Id,
        valor: 50,
        data_transferencia: '2026-12-13',
        descricao: `Transferencia PR08 ${ts}`,
      });
    expect(transfRes.status).toBe(201);
    const enviadaId = transfRes.body.data.enviada.id as string;
    const recebidaId = transfRes.body.data.recebida.id as string;
    createdTransacaoIds.push(enviadaId, recebidaId);

    const batchRes = await request(app)
      .patch('/api/v1/financeiro/transacoes/lote/status')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ ids: [enviadaId], status: 'PENDENTE' });
    expect(batchRes.status).toBe(400);
    expect(batchRes.body.error).toBe('INVALID_OPERATION');

    // CHECK no PostgreSQL impede transacao_par_id = id
    await expect(
      pool.query(`UPDATE financeiro_transacoes SET transacao_par_id = id WHERE id = $1`, [enviadaId])
    ).rejects.toMatchObject({ code: '23514' });
  });
});
