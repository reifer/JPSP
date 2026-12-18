import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';
import { runEstudosNaoLidosJob } from '../../src/modules/ensino/jobs/estudos-nao-lidos.cron';
import { runReunioesPendentesJob } from '../../src/modules/grupos/jobs/reunioes-pendentes.cron';
import { runCelulaHealthJob } from '../../src/modules/grupos/jobs/celula-health.cron';
import { runAgendaLembretesJob } from '../../src/modules/agenda/jobs/agenda-lembretes.cron';
import { NotificationService } from '../../src/modules/notificacoes/services/notification.service';
import { runAniversariantesJob } from '../../src/modules/pessoas/jobs/aniversariantes.cron';

describe('Fase 6 — Notificações Web Push (Ensino 10h-13h, Reuniões e Aniversariantes)', () => {
  const ts = Date.now();
  let igrejaId = '';
  let celulaId = '';
  let liderPessoaId = '';
  let liderUsuarioId = '';
  let adminPessoaId = '';
  let adminUsuarioId = '';
  let liderToken = '';
  let adminGlobalToken = '';
  let estudoId = '';
  let reuniaoPreparadaId = '';
  let reuniaoPendenteId = '';
  let anivPessoaId = '';
  let eventoId = '';
  let celulaAlertaId = '';
  let membroId = '';

  beforeAll(async () => {
    const igRes = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE slug = 'igreja-01' LIMIT 1`
    );
    igrejaId = igRes.rows[0]!.id;

    const celRes = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome, dia_semana, perfil_genero)
       VALUES ($1, $2, 'SABADO', 'AMBOS') RETURNING id`,
      [igrejaId, `Grupo Push ${ts}`]
    );
    celulaId = celRes.rows[0]!.id;

    const emailLider = `lider.push.${ts}@lighthouse.org`;
    const pRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, status)
       VALUES ($1, 'Líder Push Teste', $2, 'ATIVO') RETURNING id`,
      [igrejaId, emailLider]
    );
    liderPessoaId = pRes.rows[0]!.id;

    const hash = await bcrypt.hash('Push@123456', 10);
    const uRes = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, precisa_trocar_senha)
       VALUES ($1, $2, $3, TRUE, FALSE) RETURNING id`,
      [liderPessoaId, emailLider, hash]
    );
    liderUsuarioId = uRes.rows[0]!.id;

    const papelLider = await pool.query<{ id: string }>(
      `SELECT id FROM papeis WHERE codigo = 'LIDER_CELULA' LIMIT 1`
    );
    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, celula_id, ativo)
       VALUES ($1, $2, $3, $4, TRUE)`,
      [liderUsuarioId, papelLider.rows[0]!.id, igrejaId, celulaId]
    );
    await pool.query(
      `INSERT INTO celula_membros (celula_id, pessoa_id, igreja_id, funcao, ativo)
       VALUES ($1, $2, $3, 'LIDER', TRUE)`,
      [celulaId, liderPessoaId, igrejaId]
    );

    const loginLider = await request(app).post('/api/v1/auth/login').send({
      email_login: emailLider,
      senha: 'Push@123456',
    });
    expect(loginLider.status).toBe(200);
    liderToken = loginLider.body.access_token;

    const emailAdmin = `admin.push.${ts}@lighthouse.org`;
    const pAdminRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, status)
       VALUES ($1, 'Admin Push Teste', $2, 'ATIVO') RETURNING id`,
      [igrejaId, emailAdmin]
    );
    adminPessoaId = pAdminRes.rows[0]!.id;

    const uAdminRes = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, precisa_trocar_senha)
       VALUES ($1, $2, $3, TRUE, FALSE) RETURNING id`,
      [adminPessoaId, emailAdmin, hash]
    );
    adminUsuarioId = uAdminRes.rows[0]!.id;

    const papelGlobal = await pool.query<{ id: string }>(
      `SELECT id FROM papeis WHERE codigo = 'ADMIN_GLOBAL' LIMIT 1`
    );
    const presbRes = await pool.query<{ id: string }>(`SELECT id FROM presbiterios LIMIT 1`);
    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, presbiterio_id, ativo)
       VALUES ($1, $2, $3, TRUE)`,
      [adminUsuarioId, papelGlobal.rows[0]!.id, presbRes.rows[0]!.id]
    );

    const adminLogin = await request(app).post('/api/v1/auth/login').send({
      email_login: emailAdmin,
      senha: 'Push@123456',
    });
    expect(adminLogin.status).toBe(200);
    adminGlobalToken = adminLogin.body.access_token;

    // Estudo vinculado ao grupo
    const estRes = await request(app)
      .post('/api/v1/ensino/estudos')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .send({
        titulo: `Estudo Push ${ts}`,
        grupo_ids: [celulaId],
        datas_planejadas: ['2026-12-19'],
        gerar_reunioes: true,
      });
    expect(estRes.status).toBe(201);
    estudoId = estRes.body.data.id;

    const reuRes = await pool.query<{ id: string }>(
      `SELECT id FROM celula_reunioes WHERE celula_id = $1 AND estudo_id = $2 LIMIT 1`,
      [celulaId, estudoId]
    );
    reuniaoPreparadaId = reuRes.rows[0]!.id;

    const pendRes = await pool.query<{ id: string }>(
      `INSERT INTO celula_reunioes (igreja_id, celula_id, data_reuniao, tema)
       VALUES ($1, $2, '2026-12-10', 'Reunião Pendente Push') RETURNING id`,
      [igrejaId, celulaId]
    );
    reuniaoPendenteId = pendRes.rows[0]!.id;

    // Aniversariante em 16/12
    const anivRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, data_nascimento, status)
       VALUES ($1, 'Aniversariante Push', '2000-12-16', 'ATIVO') RETURNING id`,
      [igrejaId]
    );
    anivPessoaId = anivRes.rows[0]!.id;
    await pool.query(
      `INSERT INTO celula_membros (celula_id, pessoa_id, igreja_id, funcao, ativo)
       VALUES ($1, $2, $3, 'MEMBRO', TRUE)`,
      [celulaId, anivPessoaId, igrejaId]
    );
  });

  afterAll(async () => {
    const origemIds = [
      estudoId,
      reuniaoPreparadaId,
      reuniaoPendenteId,
      anivPessoaId,
      eventoId,
      celulaAlertaId,
      membroId,
    ].filter(Boolean);
    if (origemIds.length > 0) {
      await pool.query(`DELETE FROM notificacoes WHERE entidade_origem_id = ANY($1::uuid[])`, [origemIds]);
    }
    if (eventoId) {
      await pool.query(`DELETE FROM agenda_eventos WHERE id = $1`, [eventoId]);
    }
    if (estudoId) {
      await pool.query(`DELETE FROM ensino_estudo_leituras WHERE estudo_id = $1`, [estudoId]);
      await pool.query(`DELETE FROM ensino_estudos WHERE id = $1`, [estudoId]);
    }
    const celulaIds = [celulaId, celulaAlertaId].filter(Boolean);
    if (celulaIds.length > 0) {
      await pool.query(`DELETE FROM celula_reunioes WHERE celula_id = ANY($1::uuid[])`, [celulaIds]);
      await pool.query(`DELETE FROM celula_membros WHERE celula_id = ANY($1::uuid[])`, [celulaIds]);
    }
    const userIds = [liderUsuarioId, adminUsuarioId].filter(Boolean);
    if (userIds.length > 0) {
      await pool.query(`DELETE FROM usuario_papeis WHERE usuario_id = ANY($1::uuid[])`, [userIds]);
      await pool.query(`DELETE FROM usuarios WHERE id = ANY($1::uuid[])`, [userIds]);
    }
    const pessoaIds = [liderPessoaId, adminPessoaId, anivPessoaId, membroId].filter(Boolean);
    if (pessoaIds.length > 0) {
      await pool.query(`DELETE FROM pessoas WHERE id = ANY($1::uuid[])`, [pessoaIds]);
    }
    if (celulaIds.length > 0) {
      await pool.query(`DELETE FROM celulas WHERE id = ANY($1::uuid[])`, [celulaIds]);
    }
    await pool.end();
  });

  it('Ensino: notifica apenas na janela 10h-13h BRT e para após marcar como lido', async () => {
    const pushMock = vi.fn().mockResolvedValue({});
    const svc = new NotificationService(pushMock);

    // 09:00 BRT (12:00 UTC) -> fora da janela
    const foraJanela = await runEstudosNaoLidosJob(new Date('2026-12-16T12:00:00Z'), svc);
    expect(foraJanela.notificacoesEnviadas).toBe(0);

    // 11:00 BRT (14:00 UTC) -> dentro da janela, envia 1 vez
    const naJanela = await runEstudosNaoLidosJob(new Date('2026-12-16T14:00:00Z'), svc);
    expect(naJanela.notificacoesEnviadas).toBeGreaterThanOrEqual(1);

    // Segunda execução no mesmo dia -> não duplica
    const mesmaJanela = await runEstudosNaoLidosJob(new Date('2026-12-16T15:00:00Z'), svc);
    expect(mesmaJanela.notificacoesEnviadas).toBe(0);

    // Marcar como lido
    const readRes = await request(app)
      .post(`/api/v1/ensino/estudos/${estudoId}/marcar-lido`)
      .set('Authorization', `Bearer ${liderToken}`);
    expect(readRes.status).toBe(200);
    expect(readRes.body.data.lido_pelo_usuario).toBe(true);

    // Dia seguinte -> não envia mais para quem já leu
    const diaSeguinte = await runEstudosNaoLidosJob(new Date('2026-12-17T14:00:00Z'), svc);
    const notifDiaSeguinte = await pool.query(
      `SELECT 1 FROM notificacoes
       WHERE destinatario_usuario_id = $1 AND entidade_origem_id = $2
         AND (created_at AT TIME ZONE 'America/Sao_Paulo')::date = '2026-12-17'`,
      [liderUsuarioId, estudoId]
    );
    expect(notifDiaSeguinte.rowCount).toBe(0);
    expect(diaSeguinte.estudosProcessados).toBeGreaterThanOrEqual(1);
  });

  it('Reunião finalizada via PATCH notifica ADMIN_GLOBAL com data DD/MM/YYYY sem D-1 e sem duplicar', async () => {
    const patchRes = await request(app)
      .patch(`/api/v1/celulas/${celulaId}/reunioes/${reuniaoPreparadaId}`)
      .set('Authorization', `Bearer ${liderToken}`)
      .send({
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
        observacoes: 'Tudo ótimo',
      });
    expect(patchRes.status).toBe(200);

    // Aguardar fire-and-forget curto
    await new Promise((r) => setTimeout(r, 150));

    const notifRes = await pool.query<{ mensagem: string }>(
      `SELECT mensagem FROM notificacoes
       WHERE tipo = 'RELATORIO_CELULA' AND entidade_origem_id = $1`,
      [reuniaoPreparadaId]
    );
    expect(notifRes.rowCount).toBeGreaterThanOrEqual(1);
    expect(notifRes.rows[0]!.mensagem).toContain('19/12/2026');
  });

  it('Reunião pendente notifica o líder uma vez por dia e Aniversariante respeita BRT sem duplicar', async () => {
    const svc = new NotificationService(vi.fn().mockResolvedValue({}));

    const pend1 = await runReunioesPendentesJob(new Date('2026-12-16T14:00:00Z'), svc);
    expect(pend1.notificacoesEnviadas).toBeGreaterThanOrEqual(1);

    const pend2 = await runReunioesPendentesJob(new Date('2026-12-16T16:00:00Z'), svc);
    expect(pend2.notificacoesEnviadas).toBe(0);

    const anivCount = await runAniversariantesJob(new Date('2026-12-16T11:00:00Z'), svc);
    expect(anivCount).toBeGreaterThanOrEqual(1);

    // Segunda execução no mesmo dia não duplica notificação
    await runAniversariantesJob(new Date('2026-12-16T12:00:00Z'), svc);
    const anivNotifs = await pool.query(
      `SELECT id FROM notificacoes
       WHERE tipo = 'ANIVERSARIANTE_DIA'
         AND entidade_origem_id = $1
         AND destinatario_usuario_id = $2
         AND (
           metadados->>'data_referencia' = '2026-12-16'
           OR (created_at AT TIME ZONE 'America/Sao_Paulo')::date = '2026-12-16'
         )`,
      [anivPessoaId, liderUsuarioId]
    );
    expect(anivNotifs.rowCount).toBe(1);
  });

  it('Agenda: runAgendaLembretesJob notifica evento publicado de amanhã sem duplicar no mesmo dia', async () => {
    const pushMock = vi.fn().mockResolvedValue({});
    const svc = new NotificationService(pushMock);

    const presRes = await pool.query<{ presbiterio_id: string }>(
      `SELECT presbiterio_id FROM igrejas_locais WHERE id = $1`,
      [igrejaId]
    );
    const presbiterioId = presRes.rows[0]!.presbiterio_id;

    const eventoRes = await pool.query<{ id: string }>(
      `INSERT INTO agenda_eventos (
         escopo, presbiterio_id, igreja_id, titulo, inicio_em, status
       ) VALUES (
         'LOCAL', $1, $2, $3, '2026-12-17T20:00:00-03:00', 'PUBLICADO'
       ) RETURNING id`,
      [presbiterioId, igrejaId, `Culto Teste Lembrete ${ts}`]
    );
    eventoId = eventoRes.rows[0]!.id;

    const refDate = new Date('2026-12-16T12:00:00Z');
    const run1 = await runAgendaLembretesJob(refDate, svc);
    expect(run1.notificacoesDisparadas).toBeGreaterThanOrEqual(1);

    const notifRes = await pool.query<{ tipo: string; titulo: string }>(
      `SELECT tipo, titulo FROM notificacoes
       WHERE tipo = 'LEMBRETE_EVENTO' AND entidade_origem_id = $1`,
      [eventoId]
    );
    expect(notifRes.rowCount).toBeGreaterThanOrEqual(1);
    expect(notifRes.rows[0]!.titulo).toContain('Amanhã');

    const run2 = await runAgendaLembretesJob(refDate, svc);
    expect(run2.notificacoesDisparadas).toBe(0);
  });

  it('Cuidado Pastoral: runCelulaHealthJob notifica grupo 21+ dias sem reunião e 3 faltas consecutivas sem duplicar na semana', async () => {
    const pushMock = vi.fn().mockResolvedValue({});
    const svc = new NotificationService(pushMock);

    const celulaAlertaRes = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome, status, ultima_reuniao_em)
       VALUES ($1, $2, 'ATIVO', NOW() - INTERVAL '23 days')
       RETURNING id`,
      [igrejaId, `Grupo Alerta 23d ${ts}`]
    );
    celulaAlertaId = celulaAlertaRes.rows[0]!.id;

    await pool.query(
      `INSERT INTO celula_membros (igreja_id, celula_id, pessoa_id, funcao, ativo)
       VALUES ($1, $2, $3, 'LIDER', TRUE)`,
      [igrejaId, celulaAlertaId, liderPessoaId]
    );

    const membroRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, status)
       VALUES ($1, $2, 'ATIVO') RETURNING id`,
      [igrejaId, `Membro Evasao ${ts}`]
    );
    membroId = membroRes.rows[0]!.id;

    await pool.query(
      `INSERT INTO celula_membros (igreja_id, celula_id, pessoa_id, funcao, ativo)
       VALUES ($1, $2, $3, 'MEMBRO', TRUE)`,
      [igrejaId, celulaId, membroId]
    );

    for (const diasAtras of [21, 14, 7]) {
      const rRes = await pool.query<{ id: string }>(
        `INSERT INTO celula_reunioes (igreja_id, celula_id, data_reuniao)
         VALUES ($1, $2, (CURRENT_DATE - ($3::int * INTERVAL '1 day'))::date)
         RETURNING id`,
        [igrejaId, celulaId, diasAtras]
      );
      await pool.query(
        `INSERT INTO celula_reuniao_presencas (reuniao_id, pessoa_id, presente)
         VALUES ($1, $2, FALSE)`,
        [rRes.rows[0]!.id, membroId]
      );
    }

    const run1 = await runCelulaHealthJob(new Date(), svc);
    expect(run1.alerta21Dias).toBeGreaterThanOrEqual(1);
    expect(run1.evasao3Faltas).toBeGreaterThanOrEqual(1);
    expect(run1.notificacoesDisparadas).toBeGreaterThanOrEqual(2);

    const grupoNotif = await pool.query(
      `SELECT 1 FROM notificacoes
       WHERE tipo = 'GRUPO_SEM_REUNIAO' AND entidade_origem_id = $1`,
      [celulaAlertaId]
    );
    expect(grupoNotif.rowCount).toBeGreaterThanOrEqual(1);

    const evasaoNotif = await pool.query(
      `SELECT 1 FROM notificacoes
       WHERE tipo = 'ALERTA_EVASAO' AND entidade_origem_id = $1`,
      [membroId]
    );
    expect(evasaoNotif.rowCount).toBeGreaterThanOrEqual(1);

    const callsBeforeRun2 = pushMock.mock.calls.length;
    await runCelulaHealthJob(new Date(), svc);
    expect(pushMock.mock.calls.length).toBe(callsBeforeRun2);

    const grupoNotifAfter = await pool.query(
      `SELECT 1 FROM notificacoes
       WHERE tipo = 'GRUPO_SEM_REUNIAO' AND entidade_origem_id = $1`,
      [celulaAlertaId]
    );
    expect(grupoNotifAfter.rowCount).toBe(grupoNotif.rowCount);

    const evasaoNotifAfter = await pool.query(
      `SELECT 1 FROM notificacoes
       WHERE tipo = 'ALERTA_EVASAO' AND entidade_origem_id = $1`,
      [membroId]
    );
    expect(evasaoNotifAfter.rowCount).toBe(evasaoNotif.rowCount);
  });
});
