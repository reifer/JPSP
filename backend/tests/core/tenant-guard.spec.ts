import bcrypt from 'bcrypt';
import { Request } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';
import { assertCanMutateScope } from '../../src/shared/middlewares/role-guard.middleware';

describe('TenantGuard & RoleGuard Multi-Tenant Security', () => {
  let igrejaAId: string;
  let igrejaBId: string;
  let celulaAId: string;
  let adminLocalPessoaId: string;
  let adminLocalUserId: string;
  let liderPessoaId: string;
  let liderUserId: string;

  let adminLocalToken: string;
  let liderToken: string;
  let adminGlobalToken: string;

  beforeAll(async () => {
    const igrejasRes = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE slug IN ('igreja-01', 'igreja-02') ORDER BY slug ASC`
    );
    igrejaAId = igrejasRes.rows[0]!.id;
    igrejaBId = igrejasRes.rows[1]!.id;

    const celulaRes = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome) VALUES ($1, 'Célula Teste Segurança') RETURNING id`,
      [igrejaAId]
    );
    celulaAId = celulaRes.rows[0]!.id;

    const senhaHash = await bcrypt.hash('Teste@123456', 10);

    // Fixture ADMIN_LOCAL na Igreja A
    const pAdmin = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES ($1, 'Admin Local Teste A', 'admin.local.a@teste.org', 'NAO_INFORMADO', 'ATIVO', TRUE)
       RETURNING id`,
      [igrejaAId]
    );
    adminLocalPessoaId = pAdmin.rows[0]!.id;

    const uAdmin = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo)
       VALUES ($1, 'admin.local.a@teste.org', $2, TRUE)
       RETURNING id`,
      [adminLocalPessoaId, senhaHash]
    );
    adminLocalUserId = uAdmin.rows[0]!.id;

    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo)
       SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = 'ADMIN_LOCAL'`,
      [adminLocalUserId, igrejaAId]
    );

    // Fixture LIDER_CELULA na Célula A da Igreja A
    const pLider = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES ($1, 'Líder Célula Teste A', 'lider.a@teste.org', 'NAO_INFORMADO', 'ATIVO', TRUE)
       RETURNING id`,
      [igrejaAId]
    );
    liderPessoaId = pLider.rows[0]!.id;

    const uLider = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo)
       VALUES ($1, 'lider.a@teste.org', $2, TRUE)
       RETURNING id`,
      [liderPessoaId, senhaHash]
    );
    liderUserId = uLider.rows[0]!.id;

    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, celula_id, ativo)
       SELECT $1, id, $2, $3, TRUE FROM papeis WHERE codigo = 'LIDER_CELULA'`,
      [liderUserId, igrejaAId, celulaAId]
    );

    const loginAdminLocal = await request(app).post('/api/v1/auth/login').send({
      email_login: 'admin.local.a@teste.org',
      senha: 'Teste@123456',
    });
    adminLocalToken = loginAdminLocal.body.access_token;

    const loginLider = await request(app).post('/api/v1/auth/login').send({
      email_login: 'lider.a@teste.org',
      senha: 'Teste@123456',
    });
    liderToken = loginLider.body.access_token;

    const loginGlobal = await request(app).post('/api/v1/auth/login').send({
      email_login: 'admin@jovenspsp.org.br',
      senha: 'Admin@JPSP2026',
    });
    adminGlobalToken = loginGlobal.body.access_token;
  });

  afterAll(async () => {
    await pool.query(`DELETE FROM usuario_papeis WHERE usuario_id = ANY($1::uuid[])`, [
      [adminLocalUserId, liderUserId],
    ]);
    await pool.query(`DELETE FROM usuarios WHERE id = ANY($1::uuid[])`, [
      [adminLocalUserId, liderUserId],
    ]);
    await pool.query(`DELETE FROM pessoas WHERE id = ANY($1::uuid[])`, [
      [adminLocalPessoaId, liderPessoaId],
    ]);
    await pool.query(`DELETE FROM celulas WHERE id = $1`, [celulaAId]);
    await pool.end();
  });

  it('deve retornar 403 quando ADMIN_LOCAL da Igreja A tenta enviar X-Context-Igreja-Id da Igreja B', async () => {
    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaBId);

    expect(res.status).toBe(403);
  });

  it('deve retornar 403 quando ADMIN_LOCAL tenta usar X-Context-Modo = PRESBITERIO', async () => {
    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO');

    expect(res.status).toBe(403);
  });

  it('deve retornar 403 quando ADMIN_LOCAL tenta editar Igreja B ou criar nova igreja', async () => {
    const patchRes = await request(app)
      .patch(`/api/v1/igrejas/${igrejaBId}`)
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaAId)
      .send({ nome_juventude: 'Tentativa Invasão' });

    expect(patchRes.status).toBe(403);

    const postRes = await request(app)
      .post('/api/v1/igrejas')
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaAId)
      .send({
        nome_igreja: 'Igreja Fake',
        nome_juventude: 'Jovens Fake',
        slug: 'igreja-fake',
      });

    expect(postRes.status).toBe(403);
  });

  it('deve injetar allowed_celula_ids apenas da célula vinculada ao LIDER_CELULA', async () => {
    const res = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${liderToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaAId);

    expect(res.status).toBe(200);
    expect(res.body.contexto_ativo.allowed_celula_ids).toEqual([celulaAId]);
  });

  it('deve permitir que ADMIN_GLOBAL alterne livremente entre PRESBITERIO e qualquer igreja', async () => {
    const presbRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO');

    expect(presbRes.status).toBe(200);
    expect(presbRes.body.contexto_ativo.modo).toBe('PRESBITERIO');

    const localRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaBId);

    expect(localRes.status).toBe(200);
    expect(localRes.body.contexto_ativo.modo).toBe('LOCAL');
    expect(localRes.body.contexto_ativo.igreja_id).toBe(igrejaBId);
  });

  it('deve bloquear mutação local em recurso com escopo PRESBITERIO via assertCanMutateScope', () => {
    const fakeLocalReq = { activeRoles: ['ADMIN_LOCAL'] } as unknown as Request;
    expect(() => assertCanMutateScope('PRESBITERIO', fakeLocalReq)).toThrow();
  });
});
