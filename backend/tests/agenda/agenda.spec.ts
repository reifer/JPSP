import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';

describe('Módulo Agenda & Eventos (Híbrido, RRULE, Vagas, Clonagem, Check-in Sync e Push)', () => {
  let igrejaAId: string;
  let igrejaBId: string;
  let adminGlobalToken: string;
  let adminAToken: string;
  let adminBToken: string;
  let adminAPessoaId: string;
  let adminAUserId: string;
  let adminBPessoaId: string;
  let adminBUserId: string;
  let membroPessoaId: string;
  let membroUserId: string;

  let eventoGlobalId: string;
  let eventoClonadoId: string;
  let atividadeGlobalId: string;
  const createdAtividadeIds: string[] = [];

  beforeAll(async () => {
    const igRes = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE slug IN ('igreja-01', 'igreja-02') ORDER BY slug ASC`
    );
    igrejaAId = igRes.rows[0]!.id;
    igrejaBId = igRes.rows[1]!.id;

    const senhaHash = await bcrypt.hash('Agenda@123', 10);

    const pA = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES ($1, 'Admin Agenda A', 'admin.ag.a@teste.org', 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
      [igrejaAId]
    );
    adminAPessoaId = pA.rows[0]!.id;
    const uA = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo) VALUES ($1, 'admin.ag.a@teste.org', $2, TRUE) RETURNING id`,
      [adminAPessoaId, senhaHash]
    );
    adminAUserId = uA.rows[0]!.id;
    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo) SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = 'ADMIN_LOCAL'`,
      [adminAUserId, igrejaAId]
    );

    const pB = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES ($1, 'Admin Agenda B', 'admin.ag.b@teste.org', 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
      [igrejaBId]
    );
    adminBPessoaId = pB.rows[0]!.id;
    const uB = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo) VALUES ($1, 'admin.ag.b@teste.org', $2, TRUE) RETURNING id`,
      [adminBPessoaId, senhaHash]
    );
    adminBUserId = uB.rows[0]!.id;
    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo) SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = 'ADMIN_LOCAL'`,
      [adminBUserId, igrejaBId]
    );

    const pM = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES ($1, 'Membro Agenda A', 'membro.ag.a@teste.org', 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
      [igrejaAId]
    );
    membroPessoaId = pM.rows[0]!.id;
    const uM = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo) VALUES ($1, 'membro.ag.a@teste.org', $2, TRUE) RETURNING id`,
      [membroPessoaId, senhaHash]
    );
    membroUserId = uM.rows[0]!.id;
    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo) SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = 'MEMBRO'`,
      [membroUserId, igrejaAId]
    );

    const [lG, lA, lB] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ email_login: 'admin@jovenspsp.org.br', senha: 'Admin@JPSP2026' }),
      request(app).post('/api/v1/auth/login').send({ email_login: 'admin.ag.a@teste.org', senha: 'Agenda@123' }),
      request(app).post('/api/v1/auth/login').send({ email_login: 'admin.ag.b@teste.org', senha: 'Agenda@123' }),
    ]);
    adminGlobalToken = lG.body.access_token;
    adminAToken = lA.body.access_token;
    adminBToken = lB.body.access_token;
  });

  afterAll(async () => {
    const allUsers = [adminAUserId, adminBUserId, membroUserId];
    const allPessoas = [adminAPessoaId, adminBPessoaId, membroPessoaId];
    const allAtividades = [atividadeGlobalId, ...createdAtividadeIds].filter(Boolean);
    await pool.query(`DELETE FROM audit_logs WHERE usuario_id = ANY($1::uuid[])`, [allUsers]);
    await pool.query(`DELETE FROM notificacoes WHERE destinatario_usuario_id = ANY($1::uuid[])`, [allUsers]);
    if (eventoGlobalId || eventoClonadoId) {
      await pool.query(`DELETE FROM agenda_eventos WHERE id = ANY($1::uuid[])`, [
        [eventoGlobalId, eventoClonadoId].filter(Boolean),
      ]);
    }
    if (allAtividades.length > 0) {
      await pool.query(`DELETE FROM agenda_atividades WHERE id = ANY($1::uuid[])`, [allAtividades]);
    }
    await pool.query(`DELETE FROM usuario_papeis WHERE usuario_id = ANY($1::uuid[])`, [allUsers]);
    await pool.query(`DELETE FROM usuarios WHERE id = ANY($1::uuid[])`, [allUsers]);
    await pool.query(`DELETE FROM pessoas WHERE id = ANY($1::uuid[])`, [allPessoas]);
    await pool.end();
  });

  it('deve expandir RRULE com exceção de cancelamento e bloquear mutação local em atividade PRESBITERIO', async () => {
    const ativRes = await request(app)
      .post('/api/v1/agenda/atividades')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO')
      .send({
        titulo: 'Culto Semanal Presbitério',
        inicio_em: '2026-12-01T19:30:00.000Z',
        fim_em: '2026-12-01T21:00:00.000Z',
        rrule: 'FREQ=WEEKLY;COUNT=3',
        escopo: 'PRESBITERIO',
      });
    expect(ativRes.status).toBe(201);
    atividadeGlobalId = ativRes.body.data.id;

    // Cancelar a 2ª ocorrência (2026-12-08)
    const excRes = await request(app)
      .patch(`/api/v1/agenda/atividades/${atividadeGlobalId}`)
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO')
      .send({
        excecao_data_original: '2026-12-08T19:30:00.000Z',
        cancelar_ocorrencia: true,
      });
    expect(excRes.status).toBe(200);

    // ADMIN_LOCAL lê atividade global no calendário (2 ocorrências restantes)
    const calRes = await request(app)
      .get('/api/v1/agenda/calendario?inicio=2026-12-01T00:00:00.000Z&fim=2026-12-31T23:59:59.000Z')
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(calRes.status).toBe(200);
    const ocorrencias = calRes.body.data.filter((i: { id: string }) => i.id === atividadeGlobalId);
    expect(ocorrencias.length).toBe(2);

    // ADMIN_LOCAL recebe 403 ao tentar excluir atividade PRESBITERIO
    const delLocal = await request(app)
      .delete(`/api/v1/agenda/atividades/${atividadeGlobalId}`)
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(delLocal.status).toBe(403);
  });

  it('deve controlar vagas/lista de espera, clonar evento, fazer check-in online (409) e sync offline idempotente', async () => {
    // Cria evento global como RASCUNHO (não deve notificar)
    const createEv = await request(app)
      .post('/api/v1/agenda/eventos')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO')
      .send({
        titulo: 'Peniel 2026',
        inicio_em: '2026-12-20T09:00:00.000Z',
        limite_vagas: 1,
        status: 'RASCUNHO',
        escopo: 'PRESBITERIO',
      });
    expect(createEv.status).toBe(201);
    eventoGlobalId = createEv.body.data.id;

    // Publica evento global -> dispara notificação NOVO_EVENTO_GLOBAL
    const pubEv = await request(app)
      .patch(`/api/v1/agenda/eventos/${eventoGlobalId}`)
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO')
      .send({ status: 'PUBLICADO' });
    expect(pubEv.status).toBe(200);

    // Clonar evento -> nasce como RASCUNHO
    const cloneRes = await request(app)
      .post(`/api/v1/agenda/eventos/${eventoGlobalId}/duplicar`)
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO');
    expect(cloneRes.status).toBe(201);
    expect(cloneRes.body.data.status).toBe('RASCUNHO');
    expect(cloneRes.body.data.evento_origem_id).toBe(eventoGlobalId);
    eventoClonadoId = cloneRes.body.data.id;

    // 1ª inscrição -> CONFIRMADA; 2ª inscrição -> LISTA_ESPERA
    const inscRes = await request(app)
      .post(`/api/v1/agenda/eventos/${eventoGlobalId}/inscricoes`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ pessoa_ids: [adminAPessoaId, membroPessoaId] });
    expect(inscRes.status).toBe(201);
    expect(inscRes.body.data[0].status_inscricao).toBe('CONFIRMADA');
    expect(inscRes.body.data[1].status_inscricao).toBe('LISTA_ESPERA');

    const codigo1 = inscRes.body.data[0].codigo_checkin as string;
    const codigo2 = inscRes.body.data[1].codigo_checkin as string;

    // Check-in online 1x -> 200; 2x -> 409
    const ck1 = await request(app)
      .post(`/api/v1/agenda/eventos/${eventoGlobalId}/checkin`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ codigo_checkin: codigo1 });
    expect(ck1.status).toBe(200);

    const ckDup = await request(app)
      .post(`/api/v1/agenda/eventos/${eventoGlobalId}/checkin`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ codigo_checkin: codigo1 });
    expect(ckDup.status).toBe(409);

    // Sync offline idempotente
    const syncRes = await request(app)
      .post(`/api/v1/agenda/eventos/${eventoGlobalId}/checkin/sync`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        registros: [
          { codigo_checkin: codigo1, checkin_em: '2026-12-20T09:15:00.000Z' },
          { codigo_checkin: codigo2, checkin_em: '2026-12-20T09:16:00.000Z' },
        ],
      });
    expect(syncRes.status).toBe(200);
    expect(syncRes.body.data.processados).toBe(1);
    expect(syncRes.body.data.ja_realizados).toBe(1);
  });

  it('deve gerar feed público .ics válido', async () => {
    const icsRes = await request(app).get('/api/v1/public/igreja-01/agenda.ics');
    expect(icsRes.status).toBe(200);
    expect(icsRes.text).toContain('BEGIN:VCALENDAR');
  });

  it('deve criar atividade pontual com descricao e rrule ausente ou vazio, e rejeitar rrule inválido', async () => {
    const resSemRrule = await request(app)
      .post('/api/v1/agenda/atividades')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        titulo: 'Culto de Encerramento',
        inicio_em: '2026-12-20T19:00:00.000Z',
        fim_em: '2026-12-20T21:00:00.000Z',
        descricao: 'Ultimo culto do GAAJ do ano.',
      });
    expect(resSemRrule.status).toBe(201);
    createdAtividadeIds.push(resSemRrule.body.data.id as string);
    expect(resSemRrule.body.data.descricao).toBe('Ultimo culto do GAAJ do ano.');
    expect(resSemRrule.body.data.rrule).toBeNull();

    const resRruleVazio = await request(app)
      .post('/api/v1/agenda/atividades')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        titulo: 'Reunião Pontual',
        inicio_em: '2026-12-21T19:00:00.000Z',
        fim_em: '2026-12-21T20:00:00.000Z',
        descricao: 'Reunião sem recorrência',
        rrule: '',
      });
    expect(resRruleVazio.status).toBe(201);
    createdAtividadeIds.push(resRruleVazio.body.data.id as string);
    expect(resRruleVazio.body.data.rrule).toBeNull();

    const resRruleInvalido = await request(app)
      .post('/api/v1/agenda/atividades')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        titulo: 'Atividade Inválida',
        inicio_em: '2026-12-22T19:00:00.000Z',
        fim_em: '2026-12-22T20:00:00.000Z',
        rrule: 'Ultimo culto do GAAJ do ano.',
      });
    expect(resRruleInvalido.status).toBe(400);
    expect(JSON.stringify(resRruleInvalido.body)).toContain('INVALID_RRULE');
  });

  it('API-04: PATCH /agenda/atividades/:id deve persistir alterações no banco, validar datas/escopo/tenant e gravar audit_logs', async () => {
    const createRes = await request(app)
      .post('/api/v1/agenda/atividades')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        titulo: 'Ensaio Original',
        inicio_em: '2026-12-10T19:00:00.000Z',
        fim_em: '2026-12-10T20:30:00.000Z',
        local: 'Salão 1',
        descricao: 'Descrição inicial',
      });
    expect(createRes.status).toBe(201);
    const ativId = createRes.body.data.id as string;
    createdAtividadeIds.push(ativId);

    // 1. Atualização real de campos + persistência verificada no retorno, banco, calendário e audit_logs
    const patchRes = await request(app)
      .patch(`/api/v1/agenda/atividades/${ativId}`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        titulo: 'Ensaio Atualizado',
        inicio_em: '2026-12-11T19:30:00.000Z',
        fim_em: '2026-12-11T21:00:00.000Z',
        local: 'Auditório Principal',
        descricao: 'Descrição revisada',
        rrule: 'FREQ=WEEKLY;COUNT=2',
      });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.titulo).toBe('Ensaio Atualizado');
    expect(patchRes.body.data.local).toBe('Auditório Principal');
    expect(patchRes.body.data.descricao).toBe('Descrição revisada');
    expect(patchRes.body.data.rrule).toBe('FREQ=WEEKLY;COUNT=2');

    const dbRow = await pool.query<{
      titulo: string;
      local: string | null;
      descricao: string | null;
      rrule: string | null;
    }>(`SELECT titulo, local, descricao, rrule FROM agenda_atividades WHERE id = $1`, [ativId]);
    expect(dbRow.rows[0]?.titulo).toBe('Ensaio Atualizado');
    expect(dbRow.rows[0]?.local).toBe('Auditório Principal');
    expect(dbRow.rows[0]?.descricao).toBe('Descrição revisada');
    expect(dbRow.rows[0]?.rrule).toBe('FREQ=WEEKLY;COUNT=2');

    const auditRes = await pool.query<{ acao: string }>(
      `SELECT acao FROM audit_logs WHERE entidade = 'agenda_atividades' AND entidade_id = $1 AND acao = 'UPDATE'`,
      [ativId]
    );
    expect(auditRes.rowCount).toBeGreaterThanOrEqual(1);

    // 2. Limpar campos anuláveis (rrule: '' e local: null) e verificar reflexo no calendário
    const clearRes = await request(app)
      .patch(`/api/v1/agenda/atividades/${ativId}`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ rrule: '', local: null });
    expect(clearRes.status).toBe(200);
    expect(clearRes.body.data.rrule).toBeNull();
    expect(clearRes.body.data.local).toBeNull();

    const calAfter = await request(app)
      .get('/api/v1/agenda/calendario?inicio=2026-12-01T00:00:00.000Z&fim=2026-12-31T23:59:59.000Z')
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(calAfter.status).toBe(200);
    const updatedInCal = calAfter.body.data.filter((i: { id: string }) => i.id === ativId);
    expect(updatedInCal).toHaveLength(1);
    expect(updatedInCal[0].titulo).toBe('Ensaio Atualizado');
    expect(updatedInCal[0].local).toBeNull();

    // 3. Rejeitar fim_em < inicio_em contra valores efetivos -> 400
    const badDateRes = await request(app)
      .patch(`/api/v1/agenda/atividades/${ativId}`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ fim_em: '2026-12-11T18:00:00.000Z' });
    expect(badDateRes.status).toBe(400);

    // 4. Rejeitar ADMIN_LOCAL de outra igreja (cross-tenant -> 403)
    const crossTenantRes = await request(app)
      .patch(`/api/v1/agenda/atividades/${ativId}`)
      .set('Authorization', `Bearer ${adminBToken}`)
      .send({ titulo: 'Tentativa Cross Tenant' });
    expect(crossTenantRes.status).toBe(403);
    expect(crossTenantRes.body.error).toBe('FORBIDDEN_TENANT');

    // 5. Rejeitar ADMIN_LOCAL tentando editar atividade PRESBITERIO -> 403
    const localEditGlobal = await request(app)
      .patch(`/api/v1/agenda/atividades/${atividadeGlobalId}`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ titulo: 'Tentativa Editar Global' });
    expect(localEditGlobal.status).toBe(403);
    expect(localEditGlobal.body.error).toBe('FORBIDDEN_SCOPE');
  });

  it('PR-02 (API-02): fecha BOLA/IDOR em inscrições, cancelamento, check-in e libera leitura operacional para LIDER_CELULA', async () => {
    const ts = Date.now();
    const senhaHash = await bcrypt.hash('AgendaPr02@123', 10);

    // Login do membro A já criado no beforeAll
    const membroALogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email_login: 'membro.ag.a@teste.org', senha: 'Agenda@123' });
    expect(membroALogin.status).toBe(200);
    const membroAToken = membroALogin.body.access_token as string;

    // Criar LIDER_CELULA na Igreja A
    const celRes = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome) VALUES ($1, $2) RETURNING id`,
      [igrejaAId, `Celula Agenda PR02 ${ts}`]
    );
    const celulaAId = celRes.rows[0]!.id;

    const pLider = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES ($1, 'Lider Agenda A', $2, 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
      [igrejaAId, `lider.ag.a.${ts}@teste.org`]
    );
    const liderPessoaId = pLider.rows[0]!.id;
    const uLider = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo)
       VALUES ($1, $2, $3, TRUE) RETURNING id`,
      [liderPessoaId, `lider.ag.a.${ts}@teste.org`, senhaHash]
    );
    const liderUserId = uLider.rows[0]!.id;
    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, celula_id, ativo)
       SELECT $1, id, $2, $3, TRUE FROM papeis WHERE codigo = 'LIDER_CELULA'`,
      [liderUserId, igrejaAId, celulaAId]
    );
    const liderLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email_login: `lider.ag.a.${ts}@teste.org`, senha: 'AgendaPr02@123' });
    expect(liderLogin.status).toBe(200);
    const liderAToken = liderLogin.body.access_token as string;

    // Criar evento LOCAL RASCUNHO na Igreja A e evento LOCAL PUBLICADO na Igreja B
    const evRascunhoA = await request(app)
      .post('/api/v1/agenda/eventos')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        titulo: `Evento Rascunho A ${ts}`,
        inicio_em: '2026-12-25T10:00:00.000Z',
        status: 'RASCUNHO',
        escopo: 'LOCAL',
      });
    expect(evRascunhoA.status).toBe(201);
    const evRascunhoAId = evRascunhoA.body.data.id as string;

    const evLocalB = await request(app)
      .post('/api/v1/agenda/eventos')
      .set('Authorization', `Bearer ${adminBToken}`)
      .send({
        titulo: `Evento Local B ${ts}`,
        inicio_em: '2026-12-26T10:00:00.000Z',
        status: 'PUBLICADO',
        escopo: 'LOCAL',
      });
    expect(evLocalB.status).toBe(201);
    const evLocalBId = evLocalB.body.data.id as string;

    // Inscrição legítima na Igreja B (no evento local B e no evento global)
    const inscLocalBRes = await request(app)
      .post(`/api/v1/agenda/eventos/${evLocalBId}/inscricoes`)
      .set('Authorization', `Bearer ${adminBToken}`)
      .send({ pessoa_ids: [adminBPessoaId] });
    expect(inscLocalBRes.status).toBe(201);
    const inscLocalB = inscLocalBRes.body.data[0];

    const inscGlobalBRes = await request(app)
      .post(`/api/v1/agenda/eventos/${eventoGlobalId}/inscricoes`)
      .set('Authorization', `Bearer ${adminBToken}`)
      .send({ pessoa_ids: [adminBPessoaId] });
    expect(inscGlobalBRes.status).toBe(201);
    const inscGlobalB = inscGlobalBRes.body.data[0];

    try {
      // 1. Inscrição em evento RASCUNHO -> 403 EVENT_NOT_PUBLISHED
      const inscRascunho = await request(app)
        .post(`/api/v1/agenda/eventos/${evRascunhoAId}/inscricoes`)
        .set('Authorization', `Bearer ${membroAToken}`)
        .send({ pessoa_ids: [membroPessoaId] });
      expect(inscRascunho.status).toBe(403);
      expect(inscRascunho.body.error).toBe('EVENT_NOT_PUBLISHED');

      // 2. Inscrição em evento LOCAL de outra igreja -> 403 FORBIDDEN_TENANT
      const inscCrossEv = await request(app)
        .post(`/api/v1/agenda/eventos/${evLocalBId}/inscricoes`)
        .set('Authorization', `Bearer ${adminAToken}`)
        .send({ pessoa_ids: [adminAPessoaId] });
      expect(inscCrossEv.status).toBe(403);
      expect(inscCrossEv.body.error).toBe('FORBIDDEN_TENANT');

      // 3. MEMBRO tentando inscrever terceiro ou visitante -> 403 FORBIDDEN_ROLE
      const membroInscTerceiro = await request(app)
        .post(`/api/v1/agenda/eventos/${eventoGlobalId}/inscricoes`)
        .set('Authorization', `Bearer ${membroAToken}`)
        .send({ pessoa_ids: [adminAPessoaId] });
      expect(membroInscTerceiro.status).toBe(403);
      expect(membroInscTerceiro.body.error).toBe('FORBIDDEN_ROLE');

      const membroInscVisitante = await request(app)
        .post(`/api/v1/agenda/eventos/${eventoGlobalId}/inscricoes`)
        .set('Authorization', `Bearer ${membroAToken}`)
        .send({ visitante_nome: 'Visitante Indevido' });
      expect(membroInscVisitante.status).toBe(403);
      expect(membroInscVisitante.body.error).toBe('FORBIDDEN_ROLE');

      // 4. ADMIN_LOCAL A tentando inscrever pessoa de outra igreja -> 403 FORBIDDEN_TENANT
      const adminInscCrossPessoa = await request(app)
        .post(`/api/v1/agenda/eventos/${eventoGlobalId}/inscricoes`)
        .set('Authorization', `Bearer ${adminAToken}`)
        .send({ pessoa_ids: [adminBPessoaId] });
      expect(adminInscCrossPessoa.status).toBe(403);
      expect(adminInscCrossPessoa.body.error).toBe('FORBIDDEN_TENANT');

      // 5. Cancelamento cross-tenant e de terceiros -> 403
      const membroCancelOutro = await request(app)
        .patch(`/api/v1/agenda/eventos/${eventoGlobalId}/inscricoes/${inscGlobalB.id}/cancelar`)
        .set('Authorization', `Bearer ${membroAToken}`);
      expect(membroCancelOutro.status).toBe(403);

      const adminACancelB = await request(app)
        .patch(`/api/v1/agenda/eventos/${eventoGlobalId}/inscricoes/${inscGlobalB.id}/cancelar`)
        .set('Authorization', `Bearer ${adminAToken}`);
      expect(adminACancelB.status).toBe(403);
      expect(adminACancelB.body.error).toBe('FORBIDDEN_TENANT');

      // Cancelar própria inscrição pelo MEMBRO funciona (200)
      const evPubA = await request(app)
        .patch(`/api/v1/agenda/eventos/${evRascunhoAId}`)
        .set('Authorization', `Bearer ${adminAToken}`)
        .send({ status: 'PUBLICADO' });
      expect(evPubA.status).toBe(200);

      const selfInsc = await request(app)
        .post(`/api/v1/agenda/eventos/${evRascunhoAId}/inscricoes`)
        .set('Authorization', `Bearer ${membroAToken}`)
        .send({ pessoa_ids: [membroPessoaId] });
      expect(selfInsc.status).toBe(201);

      const selfCancel = await request(app)
        .patch(`/api/v1/agenda/eventos/${evRascunhoAId}/inscricoes/${selfInsc.body.data[0].id}/cancelar`)
        .set('Authorization', `Bearer ${membroAToken}`);
      expect(selfCancel.status).toBe(200);

      // 6. Check-in online e sync cross-tenant -> 403 FORBIDDEN_TENANT
      const ckCrossEv = await request(app)
        .post(`/api/v1/agenda/eventos/${evLocalBId}/checkin`)
        .set('Authorization', `Bearer ${adminAToken}`)
        .send({ codigo_checkin: inscLocalB.codigo_checkin });
      expect(ckCrossEv.status).toBe(403);
      expect(ckCrossEv.body.error).toBe('FORBIDDEN_TENANT');

      const ckCrossInsc = await request(app)
        .post(`/api/v1/agenda/eventos/${eventoGlobalId}/checkin`)
        .set('Authorization', `Bearer ${liderAToken}`)
        .send({ codigo_checkin: inscGlobalB.codigo_checkin });
      expect(ckCrossInsc.status).toBe(403);
      expect(ckCrossInsc.body.error).toBe('FORBIDDEN_TENANT');

      const ckSyncCross = await request(app)
        .post(`/api/v1/agenda/eventos/${eventoGlobalId}/checkin/sync`)
        .set('Authorization', `Bearer ${adminAToken}`)
        .send({
          registros: [{ codigo_checkin: inscGlobalB.codigo_checkin, checkin_em: new Date().toISOString() }],
        });
      expect(ckSyncCross.status).toBe(403);
      expect(ckSyncCross.body.error).toBe('FORBIDDEN_TENANT');

      // 7. LIDER_CELULA lê projeção operacional de inscritos do seu tenant (sem dados financeiros/PII)
      const liderListInsc = await request(app)
        .get(`/api/v1/agenda/eventos/${eventoGlobalId}/inscricoes`)
        .set('Authorization', `Bearer ${liderAToken}`);
      expect(liderListInsc.status).toBe(200);
      expect(liderListInsc.body.data.length).toBeGreaterThanOrEqual(1);
      for (const item of liderListInsc.body.data as Array<Record<string, unknown>>) {
        expect(item.igreja_id).toBe(igrejaAId);
        expect(item.transacao_financeira_id).toBeUndefined();
        expect(item.email).toBeUndefined();
        expect(item.telefone).toBeUndefined();
      }
    } finally {
      await pool.query(`DELETE FROM agenda_evento_inscricoes WHERE evento_id = ANY($1::uuid[])`, [
        [evRascunhoAId, evLocalBId],
      ]);
      await pool.query(`DELETE FROM agenda_evento_inscricoes WHERE id = $1`, [inscGlobalB.id]);
      await pool.query(`DELETE FROM agenda_eventos WHERE id = ANY($1::uuid[])`, [
        [evRascunhoAId, evLocalBId],
      ]);
      await pool.query(`DELETE FROM audit_logs WHERE usuario_id = $1`, [liderUserId]);
      await pool.query(`DELETE FROM usuario_papeis WHERE usuario_id = $1`, [liderUserId]);
      await pool.query(`DELETE FROM usuarios WHERE id = $1`, [liderUserId]);
      await pool.query(`DELETE FROM pessoas WHERE id = $1`, [liderPessoaId]);
      await pool.query(`DELETE FROM celulas WHERE id = $1`, [celulaAId]);
    }
  });
});
