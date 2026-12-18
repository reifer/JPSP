import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';

describe('Módulo Agenda & Eventos (Híbrido, RRULE, Vagas, Clonagem, Check-in Sync e Push)', () => {
  let igrejaAId: string;
  let adminGlobalToken: string;
  let adminAToken: string;
  let adminAPessoaId: string;
  let adminAUserId: string;
  let membroPessoaId: string;
  let membroUserId: string;

  let eventoGlobalId: string;
  let eventoClonadoId: string;
  let atividadeGlobalId: string;

  beforeAll(async () => {
    const igRes = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE slug = 'igreja-01' LIMIT 1`
    );
    igrejaAId = igRes.rows[0]!.id;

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

    const [lG, lA] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ email_login: 'admin@jovenspsp.org.br', senha: 'Admin@JPSP2026' }),
      request(app).post('/api/v1/auth/login').send({ email_login: 'admin.ag.a@teste.org', senha: 'Agenda@123' }),
    ]);
    adminGlobalToken = lG.body.access_token;
    adminAToken = lA.body.access_token;
  });

  afterAll(async () => {
    const allUsers = [adminAUserId, membroUserId];
    const allPessoas = [adminAPessoaId, membroPessoaId];
    await pool.query(`DELETE FROM notificacoes WHERE destinatario_usuario_id = ANY($1::uuid[])`, [allUsers]);
    if (eventoGlobalId || eventoClonadoId) {
      await pool.query(`DELETE FROM agenda_eventos WHERE id = ANY($1::uuid[])`, [
        [eventoGlobalId, eventoClonadoId].filter(Boolean),
      ]);
    }
    if (atividadeGlobalId) {
      await pool.query(`DELETE FROM agenda_atividades WHERE id = $1`, [atividadeGlobalId]);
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
});
