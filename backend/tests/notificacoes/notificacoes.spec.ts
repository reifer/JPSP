import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';
import { NotificationService } from '../../src/modules/notificacoes/services/notification.service';

describe('Módulo Notificações (In-App + Web Push VAPID)', () => {
  let igrejaId: string;
  let celulaId: string;
  let pessoaAId: string;
  let userAId: string;
  let pessoaBId: string;
  let userBId: string;
  let tokenA: string;
  let tokenB: string;

  beforeAll(async () => {
    const igRes = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE slug = 'igreja-01' LIMIT 1`
    );
    igrejaId = igRes.rows[0]!.id;

    const celRes = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome) VALUES ($1, 'Célula Notif Teste') RETURNING id`,
      [igrejaId]
    );
    celulaId = celRes.rows[0]!.id;

    const senhaHash = await bcrypt.hash('Notif@123456', 10);

    // Usuário A acumula ADMIN_LOCAL + LIDER_CELULA
    const pA = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES ($1, 'Usuário Notif A', 'notif.a@teste.org', 'NAO_INFORMADO', 'ATIVO', TRUE)
       RETURNING id`,
      [igrejaId]
    );
    pessoaAId = pA.rows[0]!.id;

    const uA = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo)
       VALUES ($1, 'notif.a@teste.org', $2, TRUE)
       RETURNING id`,
      [pessoaAId, senhaHash]
    );
    userAId = uA.rows[0]!.id;

    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo)
       SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = 'ADMIN_LOCAL'`,
      [userAId, igrejaId]
    );
    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, celula_id, ativo)
       SELECT $1, id, $2, $3, TRUE FROM papeis WHERE codigo = 'LIDER_CELULA'`,
      [userAId, igrejaId, celulaId]
    );

    // Usuário B (MEMBRO)
    const pB = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES ($1, 'Usuário Notif B', 'notif.b@teste.org', 'NAO_INFORMADO', 'ATIVO', TRUE)
       RETURNING id`,
      [igrejaId]
    );
    pessoaBId = pB.rows[0]!.id;

    const uB = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo)
       VALUES ($1, 'notif.b@teste.org', $2, TRUE)
       RETURNING id`,
      [pessoaBId, senhaHash]
    );
    userBId = uB.rows[0]!.id;

    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo)
       SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = 'MEMBRO'`,
      [userBId, igrejaId]
    );

    const loginA = await request(app).post('/api/v1/auth/login').send({
      email_login: 'notif.a@teste.org',
      senha: 'Notif@123456',
    });
    tokenA = loginA.body.access_token;

    const loginB = await request(app).post('/api/v1/auth/login').send({
      email_login: 'notif.b@teste.org',
      senha: 'Notif@123456',
    });
    tokenB = loginB.body.access_token;
  });

  afterAll(async () => {
    await pool.query(`DELETE FROM notificacoes WHERE destinatario_usuario_id = ANY($1::uuid[])`, [
      [userAId, userBId],
    ]);
    await pool.query(`DELETE FROM push_subscriptions WHERE usuario_id = ANY($1::uuid[])`, [
      [userAId, userBId],
    ]);
    await pool.query(`DELETE FROM usuario_papeis WHERE usuario_id = ANY($1::uuid[])`, [
      [userAId, userBId],
    ]);
    await pool.query(`DELETE FROM usuarios WHERE id = ANY($1::uuid[])`, [[userAId, userBId]]);
    await pool.query(`DELETE FROM pessoas WHERE id = ANY($1::uuid[])`, [[pessoaAId, pessoaBId]]);
    await pool.query(`DELETE FROM celulas WHERE id = $1`, [celulaId]);
    await pool.end();
  });

  it('deve deduplicar destinatários e excluir atorUsuarioId (sem auto-notificação)', async () => {
    const service = new NotificationService(async () => ({ ok: true }));

    // Usuário A duplicado na lista e também como ator -> 0 criadas
    const selfRes = await service.notificarUsuarios({
      igrejaId,
      atorUsuarioId: userAId,
      destinatarioUsuarioIds: [userAId, userAId],
      tipo: 'SISTEMA',
      titulo: 'Teste Auto',
      mensagem: 'Não deve criar',
      urlDestino: '/',
      entidadeOrigem: 'sistema',
      entidadeOrigemId: celulaId,
    });
    expect(selfRes.criadas).toBe(0);

    // Usuário A duplicado na lista com ator = userBId -> exatamente 1 criada
    const dedupRes = await service.notificarUsuarios({
      igrejaId,
      atorUsuarioId: userBId,
      destinatarioUsuarioIds: [userAId, userAId, userBId],
      tipo: 'NOVO_ESTUDO',
      titulo: 'Estudo Deduplicado',
      mensagem: 'Mensagem única',
      urlDestino: '/ensino',
      entidadeOrigem: 'ensino_estudos',
      entidadeOrigemId: celulaId,
    });
    expect(dedupRes.criadas).toBe(1);
  });

  it('deve isolar notificações por destinatario_usuario_id e permitir marcar como lida', async () => {
    const listA = await request(app)
      .get('/api/v1/notificacoes?apenas_nao_lidas=true')
      .set('Authorization', `Bearer ${tokenA}`);

    expect(listA.status).toBe(200);
    expect(listA.body.total_nao_lidas).toBeGreaterThanOrEqual(1);
    const notifId = listA.body.data[0].id as string;

    // Usuário B não pode marcar notificação do Usuário A -> 404
    const readByB = await request(app)
      .patch(`/api/v1/notificacoes/${notifId}/lida`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(readByB.status).toBe(404);

    // Usuário A marca como lida -> 200
    const readByA = await request(app)
      .patch(`/api/v1/notificacoes/${notifId}/lida`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(readByA.status).toBe(200);
    expect(readByA.body.data.lida).toBe(true);
  });

  it('deve desativar push_subscription ao receber HTTP 410 Gone', async () => {
    const endpoint = `https://fcm.googleapis.com/fcm/send/test-410-${Date.now()}`;
    const subRes = await request(app)
      .post('/api/v1/notificacoes/push/subscribe')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        endpoint,
        keys: {
          p256dh: 'BOr6_test_p256dh_key_1234567890',
          auth: 'test_auth_key_123456',
        },
        dispositivo_nome: 'Vitest Phone',
      });
    expect(subRes.status).toBe(201);

    const service410 = new NotificationService(async () => {
      const err = new Error('Gone') as Error & { statusCode: number };
      err.statusCode = 410;
      throw err;
    });

    await service410.notificarUsuarios({
      igrejaId,
      atorUsuarioId: userBId,
      destinatarioUsuarioIds: [userAId],
      tipo: 'SISTEMA',
      titulo: 'Teste 410',
      mensagem: 'Simulando 410 Gone',
      urlDestino: '/',
      entidadeOrigem: 'sistema',
      entidadeOrigemId: celulaId,
    });

    const dbCheck = await pool.query<{ ativo: boolean; ultimo_erro: string }>(
      `SELECT ativo, ultimo_erro FROM push_subscriptions WHERE endpoint = $1`,
      [endpoint]
    );
    expect(dbCheck.rows[0]?.ativo).toBe(false);
    expect(dbCheck.rows[0]?.ultimo_erro).toBe('HTTP 410');
  });

  it('deve retornar vapid-public-key e permitir marcar todas como lidas', async () => {
    const vapidRes = await request(app)
      .get('/api/v1/notificacoes/vapid-public-key')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(vapidRes.status).toBe(200);
    expect(typeof vapidRes.body.public_key).toBe('string');

    const markAllRes = await request(app)
      .patch('/api/v1/notificacoes/marcar-todas-lidas')
      .set('Authorization', `Bearer ${tokenA}`);
    expect(markAllRes.status).toBe(200);
  });
});
