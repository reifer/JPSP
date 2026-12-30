import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';
import { normalizeVapidSubject } from '../../src/config/env';
import {
  ResendEmailService,
  resetEmailServiceForTests,
  setEmailServiceForTests,
} from '../../src/modules/auth/resend-email.service';
import { resetRateLimitScope } from '../../src/shared/middlewares/rate-limit.store';

describe('Fase A7 — Categorias de Célula (chk_celula_cat_sistema), Resend e VAPID_SUBJECT', () => {
  let igreja1Id: string;
  let adminGlobalToken: string;
  const createdCategoriaIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdPessoaIds: string[] = [];

  beforeAll(async () => {
    const igRes = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE slug = 'igreja-01' LIMIT 1`
    );
    igreja1Id = igRes.rows[0]!.id;

    const presbRes = await pool.query<{ id: string }>(
      `SELECT id FROM presbiterios LIMIT 1`
    );
    const presbiterioId = presbRes.rows[0]!.id;

    const adminEmail = `a7.admin.${Date.now()}@jovenspsp.org.br`;
    const senhaHash = await bcrypt.hash('A7Admin@123', 10);
    const pRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES ($1, 'Admin A7 Teste', $2, 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
      [igreja1Id, adminEmail]
    );
    createdPessoaIds.push(pRes.rows[0]!.id);

    const uRes = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, precisa_trocar_senha)
       VALUES ($1, $2, $3, TRUE, FALSE) RETURNING id`,
      [pRes.rows[0]!.id, adminEmail, senhaHash]
    );
    createdUserIds.push(uRes.rows[0]!.id);

    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, presbiterio_id, ativo)
       SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = 'ADMIN_GLOBAL'`,
      [uRes.rows[0]!.id, presbiterioId]
    );

    await resetRateLimitScope('login:');

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email_login: adminEmail,
      senha: 'A7Admin@123',
    });
    expect(loginRes.status).toBe(200);
    adminGlobalToken = loginRes.body.access_token;
  });

  afterAll(async () => {
    resetEmailServiceForTests();
    await resetRateLimitScope('forgot_password:');
    if (createdCategoriaIds.length > 0) {
      await pool.query(`DELETE FROM celula_categorias WHERE id = ANY($1::uuid[])`, [
        createdCategoriaIds,
      ]);
    }
    if (createdUserIds.length > 0) {
      await pool.query(`DELETE FROM audit_logs WHERE usuario_id = ANY($1::uuid[])`, [
        createdUserIds,
      ]);
      await pool.query(`DELETE FROM usuario_papeis WHERE usuario_id = ANY($1::uuid[])`, [
        createdUserIds,
      ]);
      await pool.query(`DELETE FROM usuarios WHERE id = ANY($1::uuid[])`, [createdUserIds]);
    }
    if (createdPessoaIds.length > 0) {
      await pool.query(`DELETE FROM pessoas WHERE id = ANY($1::uuid[])`, [createdPessoaIds]);
    }
  });

  it('T17a: ADMIN_GLOBAL em modo PRESBITERIO cria categoria sem escopo explícito sem violar chk_celula_cat_sistema', async () => {
    const res = await request(app)
      .post('/api/v1/celula-categorias')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO')
      .send({ nome: 'Amplie I' });

    expect(res.status).toBe(201);
    expect(res.body.data.nome).toBe('Amplie I');
    expect(res.body.data.is_sistema).toBe(false);
    expect(res.body.data.presbiterio_id).toBeTruthy();
    expect(res.body.data.igreja_id).toBeNull();
    createdCategoriaIds.push(res.body.data.id);
  });

  it('T17b: ADMIN_GLOBAL em modo LOCAL cria categoria sem escopo explícito vinculada à igreja ativa', async () => {
    const res = await request(app)
      .post('/api/v1/celula-categorias')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id)
      .send({ nome: 'Amplie Local A7' });

    expect(res.status).toBe(201);
    expect(res.body.data.nome).toBe('Amplie Local A7');
    expect(res.body.data.is_sistema).toBe(false);
    expect(res.body.data.igreja_id).toBe(igreja1Id);
    expect(res.body.data.presbiterio_id).toBeNull();
    createdCategoriaIds.push(res.body.data.id);
  });

  it('normalizeVapidSubject prefixa mailto: em e-mail puro e preserva esquemas válidos', () => {
    expect(normalizeVapidSubject('gaaj.iprsm@gmail.com')).toBe('mailto:gaaj.iprsm@gmail.com');
    expect(normalizeVapidSubject('mailto:contato@jovenspsp.org.br')).toBe(
      'mailto:contato@jovenspsp.org.br'
    );
    expect(normalizeVapidSubject('https://jovenspsp.org.br')).toBe('https://jovenspsp.org.br');
  });

  it('T18: ResendEmailService trata { data, error } lançando exceção e causando ROLLBACK em forgotPassword', async () => {
    const email = `a7.rollback.${Date.now()}@jovenspsp.org.br`;
    const senhaHash = await bcrypt.hash('SenhaOriginal@123', 10);

    const pRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES ($1, 'Teste A7 Rollback', $2, 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
      [igreja1Id, email]
    );
    const pessoaId = pRes.rows[0]!.id;
    createdPessoaIds.push(pessoaId);

    const uRes = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, precisa_trocar_senha)
       VALUES ($1, $2, $3, TRUE, FALSE) RETURNING id`,
      [pessoaId, email, senhaHash]
    );
    const userId = uRes.rows[0]!.id;
    createdUserIds.push(userId);

    const service = new ResendEmailService();
    const sendSpy = vi
      .spyOn((service as unknown as { client: { emails: { send: () => Promise<unknown> } } }).client.emails, 'send')
      .mockResolvedValue({
        data: null,
        error: { name: 'validation_error', message: 'Domain not verified' },
      });

    await resetRateLimitScope('forgot_password:');
    setEmailServiceForTests(service);

    try {
      const res = await request(app).post('/api/v1/auth/forgot-password').send({ email });
      expect(res.status).toBe(500);
      expect(sendSpy).toHaveBeenCalledTimes(1);

      const checkUser = await pool.query<{ precisa_trocar_senha: boolean; senha_hash: string }>(
        `SELECT precisa_trocar_senha, senha_hash FROM usuarios WHERE id = $1`,
        [userId]
      );
      expect(checkUser.rows[0]!.precisa_trocar_senha).toBe(false);
      expect(checkUser.rows[0]!.senha_hash).toBe(senhaHash);
    } finally {
      sendSpy.mockRestore();
      resetEmailServiceForTests();
    }
  });
});
