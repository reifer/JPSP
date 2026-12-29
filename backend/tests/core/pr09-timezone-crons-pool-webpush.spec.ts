import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';
import { startAgendaLembretesCronJob } from '../../src/modules/agenda/jobs/agenda-lembretes.cron';
import { getIgrejaExtraData } from '../../src/modules/dashboard/repositories/dashboard.repository';
import { resolvePeriodo } from '../../src/modules/dashboard/services/dashboard.service';
import {
  runAcompanhamentosAtrasoJob,
  startAcompanhamentosCronJob,
} from '../../src/modules/ensino/jobs/acompanhamento-atraso.cron';
import {
  runEstudosNaoLidosJob,
  startEstudosNaoLidosCronJob,
} from '../../src/modules/ensino/jobs/estudos-nao-lidos.cron';
import { prepararReunioesParaEstudo } from '../../src/modules/ensino/repositories/estudo.repository';
import {
  runCelulaHealthJob,
  startCelulaHealthCronJob,
} from '../../src/modules/grupos/jobs/celula-health.cron';
import { startReunioesPendentesCronJob } from '../../src/modules/grupos/jobs/reunioes-pendentes.cron';
import { NotificationService } from '../../src/modules/notificacoes/services/notification.service';
import { isValidWebPushEndpoint } from '../../src/modules/notificacoes/utils/push-endpoint.validator';
import { startAniversariantesCronJob } from '../../src/modules/pessoas/jobs/aniversariantes.cron';
import { shiftIsoDate, todaySaoPauloISO } from '../../src/shared/utils/timezone';

describe('PR-09 [P1] — Timezone America/Sao_Paulo, Crons, Pool PostgreSQL e Web Push', () => {
  const ts = Date.now();
  let presbiterioId: string;
  let igrejaId: string;
  let celulaAtivaId: string;
  let celulaArquivadaId: string;
  let adminPessoaId: string;
  let adminUsuarioId: string;
  let adminToken: string;
  let liderPessoaId: string;
  let liderUsuarioId: string;
  let liderToken: string;
  let membroPessoaId: string;
  let membroUsuarioId: string;
  let membroArquivadoPessoaId: string;
  let membroEvasaoAtivoPessoaId: string;
  let aniv29DezPessoaId: string;
  let aniv02JanPessoaId: string;
  let anivForaPessoaId: string;
  let acompanhamentoId: string;
  let estudoLocalGeralId: string;
  let eventoPublicadoId: string;
  let eventoDeleteId: string;
  const createdPessoaIds: string[] = [];
  const createdUsuarioIds: string[] = [];
  const createdCelulaIds: string[] = [];
  const createdEventoIds: string[] = [];

  beforeAll(async () => {
    const igRes = await pool.query<{ id: string; presbiterio_id: string }>(
      `SELECT id, presbiterio_id FROM igrejas_locais WHERE slug = 'igreja-01' LIMIT 1`
    );
    igrejaId = igRes.rows[0]!.id;
    presbiterioId = igRes.rows[0]!.presbiterio_id;

    const senhaHash = await bcrypt.hash('Pr09@123456', 10);

    const createUser = async (
      nome: string,
      email: string,
      papel: 'ADMIN_LOCAL' | 'LIDER_CELULA' | 'MEMBRO',
      celulaId?: string | null
    ) => {
      const pRes = await pool.query<{ id: string }>(
        `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
         VALUES ($1, $2, $3, 'NAO_INFORMADO', 'ATIVO', TRUE)
         RETURNING id`,
        [igrejaId, nome, email]
      );
      const pessoaId = pRes.rows[0]!.id;
      createdPessoaIds.push(pessoaId);

      const uRes = await pool.query<{ id: string }>(
        `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, precisa_trocar_senha, primeiro_acesso_concluido)
         VALUES ($1, $2, $3, TRUE, FALSE, TRUE)
         RETURNING id`,
        [pessoaId, email, senhaHash]
      );
      const usuarioId = uRes.rows[0]!.id;
      createdUsuarioIds.push(usuarioId);

      await pool.query(
        `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, celula_id, ativo)
         SELECT $1, id, $2, $3, TRUE FROM papeis WHERE codigo = $4`,
        [usuarioId, igrejaId, celulaId ?? null, papel]
      );

      const login = await request(app).post('/api/v1/auth/login').send({
        email_login: email,
        senha: 'Pr09@123456',
      });

      return { pessoaId, usuarioId, token: login.body.access_token as string };
    };

    const celAtivaRes = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome, status) VALUES ($1, $2, 'ATIVO') RETURNING id`,
      [igrejaId, `Grupo PR09 Ativo ${ts}`]
    );
    celulaAtivaId = celAtivaRes.rows[0]!.id;
    createdCelulaIds.push(celulaAtivaId);

    const celArqRes = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome, status, deleted_at) VALUES ($1, $2, 'ARQUIVADO', NOW()) RETURNING id`,
      [igrejaId, `Grupo PR09 Arquivado ${ts}`]
    );
    celulaArquivadaId = celArqRes.rows[0]!.id;
    createdCelulaIds.push(celulaArquivadaId);

    const admin = await createUser('Admin PR09', `admin.pr09.${ts}@teste.org`, 'ADMIN_LOCAL');
    adminPessoaId = admin.pessoaId;
    adminUsuarioId = admin.usuarioId;
    adminToken = admin.token;

    const lider = await createUser(
      'Lider PR09',
      `lider.pr09.${ts}@teste.org`,
      'LIDER_CELULA',
      celulaAtivaId
    );
    liderPessoaId = lider.pessoaId;
    liderUsuarioId = lider.usuarioId;
    liderToken = lider.token;

    await pool.query(
      `INSERT INTO celula_membros (igreja_id, celula_id, pessoa_id, funcao, ativo)
       VALUES ($1, $2, $3, 'LIDER', TRUE)`,
      [igrejaId, celulaAtivaId, liderPessoaId]
    );

    const membro = await createUser('Membro PR09', `membro.pr09.${ts}@teste.org`, 'MEMBRO');
    membroPessoaId = membro.pessoaId;
    membroUsuarioId = membro.usuarioId;

    // Pessoas de aniversário na virada de ano (28/12 -> 04/01)
    const mkAniv = async (nome: string, nascimento: string) => {
      const r = await pool.query<{ id: string }>(
        `INSERT INTO pessoas (igreja_id, nome_completo, data_nascimento, status, lgpd_consent)
         VALUES ($1, $2, $3::date, 'ATIVO', TRUE) RETURNING id`,
        [igrejaId, nome, nascimento]
      );
      createdPessoaIds.push(r.rows[0]!.id);
      return r.rows[0]!.id;
    };
    aniv29DezPessoaId = await mkAniv(`Aniv 29Dez ${ts}`, '2000-12-29');
    aniv02JanPessoaId = await mkAniv(`Aniv 02Jan ${ts}`, '2001-01-02');
    anivForaPessoaId = await mkAniv(`Aniv Fora ${ts}`, '2001-01-15');
  });

  afterAll(async () => {
    if (acompanhamentoId) {
      await pool.query(`DELETE FROM ensino_acompanhamentos WHERE id = $1`, [acompanhamentoId]);
    }
    if (estudoLocalGeralId) {
      await pool.query(`DELETE FROM ensino_estudo_leituras WHERE estudo_id = $1`, [
        estudoLocalGeralId,
      ]);
      await pool.query(`DELETE FROM notificacoes WHERE entidade_origem_id = $1`, [
        estudoLocalGeralId,
      ]);
      await pool.query(`DELETE FROM ensino_estudos WHERE id = $1`, [estudoLocalGeralId]);
    }
    if (createdEventoIds.length > 0) {
      await pool.query(`DELETE FROM notificacoes WHERE entidade_origem_id = ANY($1::uuid[])`, [
        createdEventoIds,
      ]);
      await pool.query(`DELETE FROM agenda_evento_inscricoes WHERE evento_id = ANY($1::uuid[])`, [
        createdEventoIds,
      ]);
      await pool.query(`DELETE FROM agenda_eventos WHERE id = ANY($1::uuid[])`, [createdEventoIds]);
    }
    if (createdCelulaIds.length > 0) {
      await pool.query(
        `DELETE FROM celula_reuniao_presencas WHERE reuniao_id IN (SELECT id FROM celula_reunioes WHERE celula_id = ANY($1::uuid[]))`,
        [createdCelulaIds]
      );
      await pool.query(`DELETE FROM celula_reunioes WHERE celula_id = ANY($1::uuid[])`, [
        createdCelulaIds,
      ]);
      await pool.query(`DELETE FROM celula_membros WHERE celula_id = ANY($1::uuid[])`, [
        createdCelulaIds,
      ]);
    }
    if (createdUsuarioIds.length > 0) {
      await pool.query(`DELETE FROM notificacoes WHERE destinatario_usuario_id = ANY($1::uuid[])`, [
        createdUsuarioIds,
      ]);
      await pool.query(`DELETE FROM push_subscriptions WHERE usuario_id = ANY($1::uuid[])`, [
        createdUsuarioIds,
      ]);
      await pool.query(`DELETE FROM usuario_papeis WHERE usuario_id = ANY($1::uuid[])`, [
        createdUsuarioIds,
      ]);
      await pool.query(`DELETE FROM usuarios WHERE id = ANY($1::uuid[])`, [createdUsuarioIds]);
    }
    if (createdPessoaIds.length > 0) {
      await pool.query(`DELETE FROM notificacoes WHERE entidade_origem_id = ANY($1::uuid[])`, [
        createdPessoaIds,
      ]);
      await pool.query(`DELETE FROM pessoas WHERE id = ANY($1::uuid[])`, [createdPessoaIds]);
    }
    if (createdCelulaIds.length > 0) {
      await pool.query(`DELETE FROM celulas WHERE id = ANY($1::uuid[])`, [createdCelulaIds]);
    }
  });

  it('DB-06 & API-22: pool usa America/Sao_Paulo, registra handler de erro e evita virada UTC às 23:30 BRT', async () => {
    const tzRes = await pool.query<{ TimeZone: string }>('SHOW TIME ZONE');
    expect(tzRes.rows[0]?.TimeZone).toBe('America/Sao_Paulo');
    expect(pool.listenerCount('error')).toBeGreaterThanOrEqual(1);

    // 2026-12-29T02:30:00Z == 2026-12-28 23:30:00 BRT
    const lateNightBrt = new Date('2026-12-29T02:30:00.000Z');
    expect(todaySaoPauloISO(lateNightBrt)).toBe('2026-12-28');
    expect(shiftIsoDate('2026-12-28', 5)).toBe('2027-01-02');

    const periodo = resolvePeriodo({ periodo: '30d' }, lateNightBrt);
    expect(periodo.data_fim).toBe('2026-12-28');
    expect(periodo.data_inicio).toBe('2026-11-28');

    // Acompanhamento com data_limite = 2026-12-28 NÃO pode virar ATRASADO às 23:30 BRT de 28/12
    const acRes = await pool.query<{ id: string }>(
      `INSERT INTO ensino_acompanhamentos (igreja_id, titulo, status, data_limite, progresso_percentual)
       VALUES ($1, $2, 'EM_ANDAMENTO', '2026-12-28'::date, 10)
       RETURNING id`,
      [igrejaId, `Acompanhamento PR09 ${ts}`]
    );
    acompanhamentoId = acRes.rows[0]!.id;

    await runAcompanhamentosAtrasoJob(lateNightBrt);
    const checkStillOpen = await pool.query<{ status: string }>(
      `SELECT status FROM ensino_acompanhamentos WHERE id = $1`,
      [acompanhamentoId]
    );
    expect(checkStillOpen.rows[0]?.status).toBe('EM_ANDAMENTO');

    // Às 00:30 BRT de 29/12 (03:30 UTC), deve virar ATRASADO
    await runAcompanhamentosAtrasoJob(new Date('2026-12-29T03:30:00.000Z'));
    const checkLate = await pool.query<{ status: string }>(
      `SELECT status FROM ensino_acompanhamentos WHERE id = $1`,
      [acompanhamentoId]
    );
    expect(checkLate.rows[0]?.status).toBe('ATRASADO');
  });

  it('DB-06: aniversariantes dos próximos 7 dias tratam virada de ano (28/12 -> 04/01)', async () => {
    const extra = await getIgrejaExtraData({
      igrejaId,
      dataInicio: '2026-12-01',
      dataFim: '2026-12-28',
      referenceDate: '2026-12-28',
    });

    const ids = (extra.aniversariantes_7d as Array<{ id: string }>).map((r) => r.id);
    expect(ids).toContain(aniv29DezPessoaId);
    expect(ids).toContain(aniv02JanPessoaId);
    expect(ids).not.toContain(anivForaPessoaId);
    expect(ids.indexOf(aniv29DezPessoaId)).toBeLessThan(ids.indexOf(aniv02JanPessoaId));
  });

  it('DB-18: prepararReunioesParaEstudo futuro não polui ultima_reuniao_em; criação/edição recalcula', async () => {
    const estRes = await pool.query<{ id: string }>(
      `INSERT INTO ensino_estudos (escopo, igreja_id, titulo, criado_por_usuario_id)
       VALUES ('LOCAL', $1, $2, $3)
       RETURNING id`,
      [igrejaId, `Estudo Futuro PR09 ${ts}`, adminUsuarioId]
    );
    estudoLocalGeralId = estRes.rows[0]!.id;

    await pool.query(
      `UPDATE celulas SET ultima_reuniao_em = '2026-12-01T00:00:00-03:00'::timestamptz WHERE id = $1`,
      [celulaAtivaId]
    );

    await prepararReunioesParaEstudo({
      estudoId: estudoLocalGeralId,
      titulo: 'Encontro Futuro',
      datas: ['2027-02-10'],
      grupos: [{ id: celulaAtivaId, igreja_id: igrejaId }],
      usuarioId: adminUsuarioId,
    });

    // Reunião futura pré-criada sem nota/presença não deve alterar ultima_reuniao_em
    const beforeCheck = await pool.query<{ ultima_iso: string }>(
      `SELECT (ultima_reuniao_em AT TIME ZONE 'America/Sao_Paulo')::date::text AS ultima_iso
       FROM celulas WHERE id = $1`,
      [celulaAtivaId]
    );
    expect(beforeCheck.rows[0]?.ultima_iso).toBe('2026-12-01');

    // Criar reunião efetivamente realizada em 2026-12-10 -> atualiza ultima_reuniao_em
    const reuRes = await request(app)
      .post(`/api/v1/celulas/${celulaAtivaId}/reunioes`)
      .set('Authorization', `Bearer ${liderToken}`)
      .send({
        data_reuniao: '2026-12-10',
        tema: 'Realizada',
        qtd_visitantes: 0,
        presencas: [{ pessoa_id: liderPessoaId, presente: true }],
        recepcao_descricao: 'Ok',
        recepcao_nota: 9,
        quebra_gelo_descricao: 'Ok',
        quebra_gelo_nota: 9,
        musica_descricao: 'Ok',
        musica_nota: 9,
        mensagem_descricao: 'Ok',
        mensagem_nota: 9,
        comunhao_descricao: 'Ok',
        comunhao_nota: 9,
        avaliacao_grupo_nota: 9,
        avaliacao_lider_nota: 9,
        nota_geral: 9,
        observacoes: 'Ok',
      });
    expect(reuRes.status).toBe(201);
    const reuId = reuRes.body.data.id as string;

    // Alterar data_reuniao para 2026-12-05 -> recalcula para 2026-12-05
    const patchRes = await request(app)
      .patch(`/api/v1/celulas/${celulaAtivaId}/reunioes/${reuId}`)
      .set('Authorization', `Bearer ${liderToken}`)
      .send({ data_reuniao: '2026-12-05' });
    expect(patchRes.status).toBe(200);

    const afterPatch = await pool.query<{ ultima_iso: string }>(
      `SELECT (ultima_reuniao_em AT TIME ZONE 'America/Sao_Paulo')::date::text AS ultima_iso
       FROM celulas WHERE id = $1`,
      [celulaAtivaId]
    );
    expect(afterPatch.rows[0]?.ultima_iso).toBe('2026-12-05');
  });

  it('API-09: estudos-nao-lidos notifica estudo LOCAL geral sem duplicar; celula-health ignora arquivados; 6 crons expõem .stop()', async () => {
    const svc = new NotificationService(vi.fn().mockResolvedValue({}));

    // estudoLocalGeralId tem escopo = 'LOCAL', presbiterio_id = NULL, grupo_ids = []
    const [r1, r2] = await Promise.all([
      runEstudosNaoLidosJob(new Date('2026-12-28T14:00:00.000Z'), svc),
      runEstudosNaoLidosJob(new Date('2026-12-28T14:00:00.000Z'), svc),
    ]);
    expect(r1.notificacoesEnviadas + r2.notificacoesEnviadas).toBeGreaterThanOrEqual(1);

    const notifsEstudo = await pool.query(
      `SELECT id FROM notificacoes
       WHERE tipo = 'NOVO_ESTUDO'
         AND entidade_origem_id = $1
         AND destinatario_usuario_id = $2`,
      [estudoLocalGeralId, liderUsuarioId]
    );
    expect(notifsEstudo.rowCount).toBe(1);

    // Evasão: membro arquivado e grupo arquivado NÃO devem gerar alerta; membro ativo deve gerar
    const pArq = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, status, deleted_at, lgpd_consent)
       VALUES ($1, $2, 'INATIVO', NOW(), TRUE) RETURNING id`,
      [igrejaId, `Membro Arquivado PR09 ${ts}`]
    );
    membroArquivadoPessoaId = pArq.rows[0]!.id;
    createdPessoaIds.push(membroArquivadoPessoaId);

    const pAtv = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, status, lgpd_consent)
       VALUES ($1, $2, 'ATIVO', TRUE) RETURNING id`,
      [igrejaId, `Membro Evasao Ativo PR09 ${ts}`]
    );
    membroEvasaoAtivoPessoaId = pAtv.rows[0]!.id;
    createdPessoaIds.push(membroEvasaoAtivoPessoaId);

    await pool.query(
      `INSERT INTO celula_membros (igreja_id, celula_id, pessoa_id, funcao, ativo)
       VALUES ($1, $2, $3, 'MEMBRO', TRUE), ($1, $2, $4, 'MEMBRO', TRUE)`,
      [igrejaId, celulaAtivaId, membroArquivadoPessoaId, membroEvasaoAtivoPessoaId]
    );

    for (const dt of ['2026-12-01', '2026-12-08', '2026-12-15']) {
      const rr = await pool.query<{ id: string }>(
        `INSERT INTO celula_reunioes (igreja_id, celula_id, data_reuniao)
         VALUES ($1, $2, $3::date) RETURNING id`,
        [igrejaId, celulaAtivaId, dt]
      );
      await pool.query(
        `INSERT INTO celula_reuniao_presencas (reuniao_id, pessoa_id, presente)
         VALUES ($1, $2, FALSE), ($1, $3, FALSE)`,
        [rr.rows[0]!.id, membroArquivadoPessoaId, membroEvasaoAtivoPessoaId]
      );
    }

    await runCelulaHealthJob(new Date('2026-12-28T15:00:00.000Z'), svc);

    const notifArq = await pool.query(
      `SELECT 1 FROM notificacoes WHERE tipo = 'ALERTA_EVASAO' AND entidade_origem_id = $1`,
      [membroArquivadoPessoaId]
    );
    const notifAtv = await pool.query(
      `SELECT 1 FROM notificacoes WHERE tipo = 'ALERTA_EVASAO' AND entidade_origem_id = $1`,
      [membroEvasaoAtivoPessoaId]
    );
    expect(notifArq.rowCount).toBe(0);
    expect(notifAtv.rowCount).toBeGreaterThanOrEqual(1);

    // Todos os 6 crons retornam ScheduledTask com .stop()
    const tasks = [
      startAniversariantesCronJob(),
      startCelulaHealthCronJob(),
      startReunioesPendentesCronJob(),
      startAcompanhamentosCronJob(),
      startEstudosNaoLidosCronJob(),
      startAgendaLembretesCronJob(),
    ];
    try {
      for (const task of tasks) {
        expect(typeof task.stop).toBe('function');
      }
    } finally {
      await Promise.all(tasks.map((t) => Promise.resolve(t.stop())));
    }
  });

  it('API-16: arquivar/excluir evento PUBLICADO notifica cancelamento (incluindo inscritos) e syncReunioesOffline sem nota_geral não dispara push prematuro', async () => {
    const ev1 = await request(app)
      .post('/api/v1/agenda/eventos')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        titulo: `Retiro PR09 Arquivar ${ts}`,
        inicio_em: '2027-03-10T22:00:00.000Z',
        status: 'PUBLICADO',
      });
    expect(ev1.status).toBe(201);
    eventoPublicadoId = ev1.body.data.id as string;
    createdEventoIds.push(eventoPublicadoId);

    // Inscrever membro comum
    await pool.query(
      `INSERT INTO agenda_evento_inscricoes (evento_id, igreja_id, pessoa_id, status_inscricao, codigo_checkin)
       VALUES ($1, $2, $3, 'CONFIRMADA', $4)`,
      [eventoPublicadoId, igrejaId, membroPessoaId, `CHK-PR09-${ts}`]
    );

    const patchEv = await request(app)
      .patch(`/api/v1/agenda/eventos/${eventoPublicadoId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'ARQUIVADO' });
    expect(patchEv.status).toBe(200);

    const cancelNotif = await pool.query<{ mensagem: string }>(
      `SELECT mensagem FROM notificacoes
       WHERE entidade_origem = 'agenda_eventos'
         AND entidade_origem_id = $1
         AND destinatario_usuario_id = $2
         AND mensagem LIKE '%Evento cancelado.%'`,
      [eventoPublicadoId, membroUsuarioId]
    );
    expect(cancelNotif.rowCount).toBeGreaterThanOrEqual(1);

    // Delete de evento PUBLICADO também notifica cancelamento
    const ev2 = await request(app)
      .post('/api/v1/agenda/eventos')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        titulo: `Retiro PR09 Delete ${ts}`,
        inicio_em: '2027-03-20T22:00:00.000Z',
        status: 'PUBLICADO',
      });
    expect(ev2.status).toBe(201);
    eventoDeleteId = ev2.body.data.id as string;
    createdEventoIds.push(eventoDeleteId);

    const delEv = await request(app)
      .delete(`/api/v1/agenda/eventos/${eventoDeleteId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delEv.status).toBe(200);

    const delNotif = await pool.query(
      `SELECT 1 FROM notificacoes
       WHERE entidade_origem = 'agenda_eventos'
         AND entidade_origem_id = $1
         AND mensagem LIKE '%Evento cancelado.%'`,
      [eventoDeleteId]
    );
    expect(delNotif.rowCount).toBeGreaterThanOrEqual(1);

    // syncReunioesOffline sem nota_geral não dispara push prematuro nem preenche relatorio_notificado_em
    const localId = crypto.randomUUID();
    const syncRes = await request(app)
      .post(`/api/v1/celulas/${celulaAtivaId}/reunioes/sync`)
      .set('Authorization', `Bearer ${liderToken}`)
      .send({
        reunioes: [
          {
            local_id: localId,
            data_reuniao: '2026-12-18',
            tema: 'Offline sem nota',
            qtd_visitantes: 0,
            presencas: [{ pessoa_id: liderPessoaId, presente: true }],
            criado_em: new Date().toISOString(),
          },
        ],
      });
    expect(syncRes.status).toBe(200);
    const syncedReuniaoId = syncRes.body.data.resultados[0].reuniao_id as string;

    const checkNotif = await pool.query(
      `SELECT 1 FROM notificacoes WHERE tipo = 'RELATORIO_CELULA' AND entidade_origem_id = $1`,
      [syncedReuniaoId]
    );
    expect(checkNotif.rowCount).toBe(0);
    const checkCol = await pool.query<{ relatorio_notificado_em: Date | null }>(
      `SELECT relatorio_notificado_em FROM celula_reunioes WHERE id = $1`,
      [syncedReuniaoId]
    );
    expect(checkCol.rows[0]?.relatorio_notificado_em).toBeNull();
  });

  it('SEC-08: bloqueia SSRF e hosts fora da allowlist HTTPS em push/subscribe', async () => {
    const blockedEndpoints = [
      'http://fcm.googleapis.com/fcm/send/insecure',
      'https://localhost/push',
      'https://127.0.0.1/push',
      'https://169.254.169.254/latest/meta-data/',
      'https://10.0.0.1/internal',
      'https://[::1]/push',
      'https://evil.example.com/push',
      'https://fcm.googleapis.com.evil.com/push',
    ];

    for (const endpoint of blockedEndpoints) {
      expect(isValidWebPushEndpoint(endpoint)).toBe(false);
      const res = await request(app)
        .post('/api/v1/notificacoes/push/subscribe')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          endpoint,
          keys: { p256dh: 'BOr6_test_p256dh_key_1234567890', auth: 'test_auth_key_123456' },
        });
      expect(res.status, `endpoint ${endpoint} deveria retornar 400`).toBe(400);
    }

    const validEndpoint = `https://fcm.googleapis.com/fcm/send/pr09-valid-${ts}`;
    expect(isValidWebPushEndpoint(validEndpoint)).toBe(true);
    const okRes = await request(app)
      .post('/api/v1/notificacoes/push/subscribe')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        endpoint: validEndpoint,
        keys: { p256dh: 'BOr6_test_p256dh_key_1234567890', auth: 'test_auth_key_123456' },
      });
    expect(okRes.status).toBe(201);
  });

  it('API-17: respeita concorrência, timeout, auto-desativação após falhas e marca push_enviado por destinatário', async () => {
    const endpointOk = `https://fcm.googleapis.com/fcm/send/pr09-ok-${ts}`;
    const endpointFail = `https://updates.push.services.mozilla.com/wpush/v2/pr09-fail-${ts}`;

    await pool.query(
      `INSERT INTO push_subscriptions (usuario_id, igreja_id, endpoint, p256dh, auth, ativo, falhas_consecutivas)
       VALUES
         ($1, $3, $4, 'p256dh-ok-123456', 'auth-ok-123456', TRUE, 0),
         ($2, $3, $5, 'p256dh-fail-123456', 'auth-fail-123456', TRUE, 4)`,
      [liderUsuarioId, membroUsuarioId, igrejaId, endpointOk, endpointFail]
    );

    let active = 0;
    let maxActive = 0;

    const svc = new NotificationService(
      async (sub) => {
        active++;
        maxActive = Math.max(maxActive, active);
        try {
          await new Promise((r) => setTimeout(r, 25));
          if (sub.endpoint === endpointFail) {
            throw new Error('500 Remote error');
          }
          return { ok: true };
        } finally {
          active--;
        }
      },
      { concurrency: 1, timeoutMs: 500, maxConsecutiveFailures: 5 }
    );

    const entidadeId = crypto.randomUUID();
    const res = await svc.notificarUsuarios({
      presbiterioId,
      igrejaId,
      atorUsuarioId: null,
      destinatarioUsuarioIds: [liderUsuarioId, membroUsuarioId],
      tipo: 'SISTEMA',
      titulo: 'Teste API-17',
      mensagem: 'Entrega parcial',
      urlDestino: '/',
      entidadeOrigem: 'sistema',
      entidadeOrigemId: entidadeId,
    });

    expect(maxActive).toBe(1);
    expect(res.criadas).toBe(2);
    expect(res.pushesEnviados).toBe(1);

    // Somente o destinatário com sucesso (lider) deve ter push_enviado = TRUE
    const notifFlags = await pool.query<{ destinatario_usuario_id: string; push_enviado: boolean }>(
      `SELECT destinatario_usuario_id, push_enviado
       FROM notificacoes WHERE entidade_origem_id = $1`,
      [entidadeId]
    );
    const flagMap = new Map(notifFlags.rows.map((r) => [r.destinatario_usuario_id, r.push_enviado]));
    expect(flagMap.get(liderUsuarioId)).toBe(true);
    expect(flagMap.get(membroUsuarioId)).toBe(false);

    // Assinatura que atingiu 5 falhas consecutivas deve ser auto-desativada
    const failSub = await pool.query<{ ativo: boolean; falhas_consecutivas: number }>(
      `SELECT ativo, falhas_consecutivas FROM push_subscriptions WHERE endpoint = $1`,
      [endpointFail]
    );
    expect(failSub.rows[0]?.ativo).toBe(false);
    expect(failSub.rows[0]?.falhas_consecutivas).toBe(5);
  });
});
