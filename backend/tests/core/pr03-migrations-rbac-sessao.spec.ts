import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';
import { env } from '../../src/config/env';
import {
  BASE_001_ENUMS,
  BASE_001_TABLES,
  inspectBaseSchema001,
  runMigrations,
} from '../../src/database/migrate';
import { seedCore } from '../../src/database/seeds/seed_core';
import { resetBiometriaRateLimit } from '../../src/modules/auth/biometria-rate-limit';
import {
  resetEmailServiceForTests,
  setEmailServiceForTests,
} from '../../src/modules/auth/resend-email.service';

const VALID_PNG_1X1_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

describe('PR-03 (P0) — Migrations/Seed, Transferência RBAC e Ciclo Completo de Sessão/Guards', () => {
  const ts = Date.now();
  let igrejaAId: string;
  let igrejaBId: string;
  let celulaAId: string;
  let adminGlobalToken: string;
  let adminLocalAToken: string;

  const createdPessoaIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdCelulaIds: string[] = [];

  async function createUserFixture(params: {
    igrejaId: string;
    nome: string;
    email: string;
    senha?: string;
    precisaTrocarSenha?: boolean;
    roles: Array<{ codigo: 'ADMIN_LOCAL' | 'LIDER_CELULA' | 'MEMBRO'; celulaId?: string | null }>;
  }) {
    const senha = params.senha ?? 'Pr03Teste@123';
    const senhaHash = await bcrypt.hash(senha, 10);

    const pRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES ($1, $2, $3, 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
      [params.igrejaId, params.nome, params.email]
    );
    const pessoaId = pRes.rows[0]!.id;
    createdPessoaIds.push(pessoaId);

    const uRes = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (
         pessoa_id, email_login, senha_hash, ativo, precisa_trocar_senha, primeiro_acesso_concluido
       )
       VALUES ($1, $2, $3, TRUE, $4, $5) RETURNING id`,
      [
        pessoaId,
        params.email,
        senhaHash,
        Boolean(params.precisaTrocarSenha),
        !params.precisaTrocarSenha,
      ]
    );
    const usuarioId = uRes.rows[0]!.id;
    createdUserIds.push(usuarioId);

    const papelIds: string[] = [];
    for (const r of params.roles) {
      const upRes = await pool.query<{ id: string }>(
        `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, celula_id, ativo)
         SELECT $1, id, $2, $3, TRUE FROM papeis WHERE codigo = $4
         RETURNING id`,
        [usuarioId, params.igrejaId, r.celulaId ?? null, r.codigo]
      );
      papelIds.push(upRes.rows[0]!.id);
    }

    return { pessoaId, usuarioId, papelIds, senha, email: params.email };
  }

  beforeAll(async () => {
    resetBiometriaRateLimit();
    resetEmailServiceForTests();

    const igRes = await pool.query<{ id: string; slug: string }>(
      `SELECT id, slug FROM igrejas_locais WHERE slug IN ('igreja-01', 'igreja-02') ORDER BY slug ASC`
    );
    igrejaAId = igRes.rows[0]!.id;
    igrejaBId = igRes.rows[1]!.id;

    const celRes = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome, status) VALUES ($1, $2, 'ATIVO') RETURNING id`,
      [igrejaAId, `Célula PR03 ${ts}`]
    );
    celulaAId = celRes.rows[0]!.id;
    createdCelulaIds.push(celulaAId);

    const adminLocalA = await createUserFixture({
      igrejaId: igrejaAId,
      nome: 'Admin Local PR03 A',
      email: `pr03.admin.a.${ts}@teste.org`,
      roles: [{ codigo: 'ADMIN_LOCAL' }],
    });

    const [loginGlobal, loginAdminA] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({
        email_login: 'admin@jovenspsp.org.br',
        senha: 'Admin@JPSP2026',
      }),
      request(app).post('/api/v1/auth/login').send({
        email_login: adminLocalA.email,
        senha: adminLocalA.senha,
      }),
    ]);

    expect(loginGlobal.status).toBe(200);
    expect(loginAdminA.status).toBe(200);
    adminGlobalToken = loginGlobal.body.access_token as string;
    adminLocalAToken = loginAdminA.body.access_token as string;
  });

  afterAll(async () => {
    resetEmailServiceForTests();
    resetBiometriaRateLimit();

    if (createdUserIds.length > 0) {
      await pool.query(`DELETE FROM push_subscriptions WHERE usuario_id = ANY($1::uuid[])`, [
        createdUserIds,
      ]);
      await pool.query(`DELETE FROM audit_logs WHERE usuario_id = ANY($1::uuid[])`, [
        createdUserIds,
      ]);
    }
    if (createdPessoaIds.length > 0) {
      await pool.query(`DELETE FROM igreja_designacoes WHERE pessoa_id = ANY($1::uuid[])`, [
        createdPessoaIds,
      ]);
      await pool.query(`DELETE FROM pessoa_transferencias WHERE pessoa_id = ANY($1::uuid[])`, [
        createdPessoaIds,
      ]);
      await pool.query(`DELETE FROM celula_membros WHERE pessoa_id = ANY($1::uuid[])`, [
        createdPessoaIds,
      ]);
      await pool.query(`DELETE FROM pessoa_categoria_vinculos WHERE pessoa_id = ANY($1::uuid[])`, [
        createdPessoaIds,
      ]);
    }
    if (createdUserIds.length > 0) {
      await pool.query(`DELETE FROM usuario_papeis WHERE usuario_id = ANY($1::uuid[])`, [
        createdUserIds,
      ]);
      await pool.query(`DELETE FROM usuarios WHERE id = ANY($1::uuid[])`, [createdUserIds]);
    }
    if (createdPessoaIds.length > 0) {
      await pool.query(`DELETE FROM pessoas WHERE id = ANY($1::uuid[])`, [createdPessoaIds]);
    }
    if (createdCelulaIds.length > 0) {
      await pool.query(`DELETE FROM celulas WHERE id = ANY($1::uuid[])`, [createdCelulaIds]);
    }
    await pool.end();
  });

  it('DB-02 / DB-17: valida baseline completo de 001 (rejeita schema parcial com apenas usuarios) e executa runMigrations concorrente com pg_advisory_lock', async () => {
    const tempEmptySchema = `pr03_empty_${ts}`;
    const tempPartialSchema = `pr03_partial_${ts}`;

    await pool.query(`CREATE SCHEMA ${tempEmptySchema}`);
    await pool.query(`CREATE SCHEMA ${tempPartialSchema}`);
    await pool.query(`CREATE TABLE ${tempPartialSchema}.usuarios (id UUID PRIMARY KEY)`);

    try {
      const emptyCheck = await inspectBaseSchema001(pool, tempEmptySchema);
      expect(emptyCheck.status).toBe('empty');
      expect(emptyCheck.missingTables).toHaveLength(BASE_001_TABLES.length);
      expect(emptyCheck.missingEnums).toHaveLength(BASE_001_ENUMS.length);

      const partialCheck = await inspectBaseSchema001(pool, tempPartialSchema);
      expect(partialCheck.status).toBe('partial');
      expect(partialCheck.existingTables).toEqual(['usuarios']);
      expect(partialCheck.missingTables.length).toBe(BASE_001_TABLES.length - 1);

      const completeCheck = await inspectBaseSchema001(pool, 'public');
      expect(completeCheck.status).toBe('complete');
      expect(completeCheck.missingTables).toEqual([]);
      expect(completeCheck.missingEnums).toEqual([]);

      // Simular ausência do registro 001 em schema_migrations:
      // 1) Schema parcial (apenas usuarios) DEVE falhar e NÃO marcar 001 como aplicada
      // 2) Schema completo (public) DEVE validar baseline e marcar 001 com segurança
      await pool.query(`DELETE FROM schema_migrations WHERE filename = '001_init_global_schema.sql'`);
      try {
        await expect(runMigrations({ schemaName: tempPartialSchema })).rejects.toThrow(
          /Schema base parcial\/inconsistente/i
        );

        const afterPartialFail = await pool.query(
          `SELECT 1 FROM schema_migrations WHERE filename = '001_init_global_schema.sql'`
        );
        expect(afterPartialFail.rowCount).toBe(0);

        // Baseline completo em public + concorrência sob pg_advisory_lock
        await expect(
          Promise.all([
            runMigrations({ schemaName: 'public' }),
            runMigrations({ schemaName: 'public' }),
          ])
        ).resolves.toBeDefined();

        const afterBaseline = await pool.query(
          `SELECT 1 FROM schema_migrations WHERE filename = '001_init_global_schema.sql'`
        );
        expect(afterBaseline.rowCount).toBe(1);
      } finally {
        await pool.query(
          `INSERT INTO schema_migrations (filename) VALUES ('001_init_global_schema.sql') ON CONFLICT (filename) DO NOTHING`
        );
      }
    } finally {
      await pool.query(`DROP SCHEMA IF EXISTS ${tempEmptySchema} CASCADE`);
      await pool.query(`DROP SCHEMA IF EXISTS ${tempPartialSchema} CASCADE`);
    }
  });

  it('DB-07: seedCore é idempotente, não dispara HTTP Resend dentro de transação e mantém primeiro_acesso_concluido coerente em test', async () => {
    const sendSpy = vi.fn();
    setEmailServiceForTests({
      sendTemporaryPasswordEmail: sendSpy,
      sendFirstAccessPasswordEmail: sendSpy,
    });

    await expect(seedCore()).resolves.toBeUndefined();
    await expect(seedCore()).resolves.toBeUndefined();
    expect(sendSpy).not.toHaveBeenCalled();

    const adminEmail = env.SEED_ADMIN_EMAIL.trim().toLowerCase();
    const seedUserRes = await pool.query<{
      precisa_trocar_senha: boolean;
      primeiro_acesso_concluido: boolean;
      primeiro_acesso_concluido_em: string | null;
    }>(
      `SELECT precisa_trocar_senha, primeiro_acesso_concluido, primeiro_acesso_concluido_em::text
       FROM usuarios
       WHERE LOWER(TRIM(email_login)) = $1
       LIMIT 1`,
      [adminEmail]
    );
    expect(seedUserRes.rowCount).toBe(1);
    expect(seedUserRes.rows[0]!.precisa_trocar_senha).toBe(false);
    expect(seedUserRes.rows[0]!.primeiro_acesso_concluido).toBe(true);
    expect(seedUserRes.rows[0]!.primeiro_acesso_concluido_em).toBeTruthy();
  });

  it('DB-01: transferirPessoa revoga usuario_papeis, igreja_designacoes e push_subscriptions da origem, incrementa versao_token e cria MEMBRO no destino', async () => {
    const user = await createUserFixture({
      igrejaId: igrejaAId,
      nome: 'Transferido PR03',
      email: `pr03.transferido.${ts}@teste.org`,
      roles: [
        { codigo: 'ADMIN_LOCAL' },
        { codigo: 'LIDER_CELULA', celulaId: celulaAId },
      ],
    });

    await pool.query(
      `INSERT INTO celula_membros (igreja_id, celula_id, pessoa_id, funcao, ativo)
       VALUES ($1, $2, $3, 'LIDER', TRUE)`,
      [igrejaAId, celulaAId, user.pessoaId]
    );
    await pool.query(
      `INSERT INTO igreja_designacoes (igreja_id, pessoa_id, tipo_designacao, ativo)
       VALUES ($1, $2, 'FINANCEIRO', TRUE), ($1, $2, 'ESTUDOS', TRUE)`,
      [igrejaAId, user.pessoaId]
    );
    await pool.query(
      `INSERT INTO push_subscriptions (usuario_id, igreja_id, endpoint, p256dh, auth, ativo)
       VALUES ($1, $2, $3, 'p256dh-pr03', 'auth-pr03', TRUE)`,
      [user.usuarioId, igrejaAId, `https://fcm.googleapis.com/fcm/send/pr03-${ts}`]
    );

    const agent = request.agent(app);
    const loginBefore = await agent.post('/api/v1/auth/login').send({
      email_login: user.email,
      senha: user.senha,
    });
    expect(loginBefore.status).toBe(200);
    const oldAccessToken = loginBefore.body.access_token as string;

    const transfRes = await request(app)
      .post(`/api/v1/pessoas/${user.pessoaId}/transferir`)
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO')
      .send({
        igreja_destino_id: igrejaBId,
        motivo: 'Transferência de igreja teste PR-03',
      });
    expect(transfRes.status).toBe(200);

    // 1. Access token e refresh token antigos imediatamente revogados (versao_token++)
    const oldMeRes = await agent
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${oldAccessToken}`);
    expect(oldMeRes.status).toBe(401);
    expect(oldMeRes.body.error).toBe('TOKEN_REVOKED');

    const oldRefreshRes = await agent.post('/api/v1/auth/refresh');
    expect(oldRefreshRes.status).toBe(401);
    expect(oldRefreshRes.body.error).toBe('TOKEN_REVOKED');

    // 2. Vínculos órfãos na origem revogados / limpos
    const rolesOrigem = await pool.query(
      `SELECT 1 FROM usuario_papeis WHERE usuario_id = $1 AND igreja_id = $2 AND ativo = TRUE`,
      [user.usuarioId, igrejaAId]
    );
    expect(rolesOrigem.rowCount).toBe(0);

    const desigOrigem = await pool.query<{ ativo: boolean; revogado_em: string | null }>(
      `SELECT ativo, revogado_em::text FROM igreja_designacoes WHERE pessoa_id = $1 AND igreja_id = $2`,
      [user.pessoaId, igrejaAId]
    );
    expect(desigOrigem.rowCount).toBe(2);
    expect(desigOrigem.rows.every((r) => r.ativo === false && r.revogado_em !== null)).toBe(true);

    const pushAfter = await pool.query<{ ativo: boolean; igreja_id: string | null }>(
      `SELECT ativo, igreja_id FROM push_subscriptions WHERE usuario_id = $1`,
      [user.usuarioId]
    );
    expect(pushAfter.rowCount).toBe(1);
    expect(pushAfter.rows[0]!.ativo).toBe(false);
    expect(pushAfter.rows[0]!.igreja_id).toBeNull();

    // 3. Papel base MEMBRO ativo na igreja de destino
    const rolesDestino = await pool.query<{ codigo: string }>(
      `SELECT p.codigo
       FROM usuario_papeis up
       INNER JOIN papeis p ON p.id = up.papel_id
       WHERE up.usuario_id = $1 AND up.igreja_id = $2 AND up.ativo = TRUE`,
      [user.usuarioId, igrejaBId]
    );
    expect(rolesDestino.rows.map((r) => r.codigo)).toEqual(['MEMBRO']);

    // 4. Novo login acessa Igreja B e é bloqueado na Igreja A (403 FORBIDDEN_TENANT)
    const loginAfter = await request(app).post('/api/v1/auth/login').send({
      email_login: user.email,
      senha: user.senha,
    });
    expect(loginAfter.status).toBe(200);
    const newAccessToken = loginAfter.body.access_token as string;

    const okDestino = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${newAccessToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaBId);
    expect(okDestino.status).toBe(200);
    expect(okDestino.body.contexto_ativo.igreja_id).toBe(igrejaBId);
    expect(okDestino.body.contexto_ativo.papeis_ativos).toEqual(['MEMBRO']);

    const blockOrigem = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${newAccessToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaAId);
    expect(blockOrigem.status).toBe(403);
    expect(blockOrigem.body.error).toBe('FORBIDDEN_TENANT');
  });

  it('API-05: rebaixamento em PATCH /pessoas/:id, sincronia em PATCH /celulas/:id/membros/:membroId, revogarPapel e /refresh sem papéis ativos', async () => {
    // 1. Rebaixamento ADMIN_LOCAL -> MEMBRO via PATCH /pessoas/:id desativa ADMIN_LOCAL e incrementa versao_token
    const demotedAdmin = await createUserFixture({
      igrejaId: igrejaAId,
      nome: 'Admin Rebaixado PR03',
      email: `pr03.demote.${ts}@teste.org`,
      roles: [{ codigo: 'ADMIN_LOCAL' }],
    });

    const demotedLogin = await request(app).post('/api/v1/auth/login').send({
      email_login: demotedAdmin.email,
      senha: demotedAdmin.senha,
    });
    expect(demotedLogin.status).toBe(200);
    const demotedOldToken = demotedLogin.body.access_token as string;

    const demoteRes = await request(app)
      .patch(`/api/v1/pessoas/${demotedAdmin.pessoaId}`)
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO')
      .send({ perfilAcesso: 'MEMBRO' });
    expect(demoteRes.status).toBe(200);

    const demotedRolesAfter = await pool.query<{ codigo: string }>(
      `SELECT p.codigo
       FROM usuario_papeis up
       INNER JOIN papeis p ON p.id = up.papel_id
       WHERE up.usuario_id = $1 AND up.ativo = TRUE`,
      [demotedAdmin.usuarioId]
    );
    expect(demotedRolesAfter.rows.map((r) => r.codigo)).toEqual(['MEMBRO']);

    const demotedOldTokenRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${demotedOldToken}`);
    expect(demotedOldTokenRes.status).toBe(401);
    expect(demotedOldTokenRes.body.error).toBe('TOKEN_REVOKED');

    // 2. PATCH /celulas/:id/membros/:membroId sincroniza usuario_papeis (LIDER_CELULA) + fallback MEMBRO + versao_token++
    const membroSync = await createUserFixture({
      igrejaId: igrejaAId,
      nome: 'Membro Sync Liderança PR03',
      email: `pr03.sync.${ts}@teste.org`,
      roles: [{ codigo: 'MEMBRO' }],
    });

    const addMemRes = await request(app)
      .post(`/api/v1/celulas/${celulaAId}/membros`)
      .set('Authorization', `Bearer ${adminLocalAToken}`)
      .send({ pessoa_id: membroSync.pessoaId, funcao: 'MEMBRO' });
    expect(addMemRes.status).toBe(201);
    const membroVinculoId = addMemRes.body.data.id as string;

    // Promover para LIDER -> cria LIDER_CELULA em usuario_papeis
    const promoteRes = await request(app)
      .patch(`/api/v1/celulas/${celulaAId}/membros/${membroVinculoId}`)
      .set('Authorization', `Bearer ${adminLocalAToken}`)
      .send({ funcao: 'LIDER' });
    expect(promoteRes.status).toBe(200);

    const loginPromoted = await request(app).post('/api/v1/auth/login').send({
      email_login: membroSync.email,
      senha: membroSync.senha,
    });
    expect(loginPromoted.status).toBe(200);
    const promotedToken = loginPromoted.body.access_token as string;

    const mePromoted = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${promotedToken}`);
    expect(mePromoted.status).toBe(200);
    expect(mePromoted.body.contexto_ativo.papeis_ativos).toContain('LIDER_CELULA');
    expect(mePromoted.body.contexto_ativo.allowed_celula_ids).toContain(celulaAId);

    // Remover papel MEMBRO para testar fallback automático ao remover liderança
    await pool.query(
      `UPDATE usuario_papeis
       SET ativo = FALSE
       WHERE usuario_id = $1 AND papel_id = (SELECT id FROM papeis WHERE codigo = 'MEMBRO')`,
      [membroSync.usuarioId]
    );

    const removeLiderRes = await request(app)
      .patch(`/api/v1/celulas/${celulaAId}/membros/${membroVinculoId}`)
      .set('Authorization', `Bearer ${adminLocalAToken}`)
      .send({ ativo: false });
    expect(removeLiderRes.status).toBe(200);

    // Token antigo revogado (versao_token++) e fallback MEMBRO garantido
    const stalePromotedRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${promotedToken}`);
    expect(stalePromotedRes.status).toBe(401);
    expect(stalePromotedRes.body.error).toBe('TOKEN_REVOKED');

    const rolesAfterRemove = await pool.query<{ codigo: string }>(
      `SELECT p.codigo
       FROM usuario_papeis up
       INNER JOIN papeis p ON p.id = up.papel_id
       WHERE up.usuario_id = $1 AND up.ativo = TRUE`,
      [membroSync.usuarioId]
    );
    expect(rolesAfterRemove.rows.map((r) => r.codigo)).toEqual(['MEMBRO']);

    // 3. revogarPapel incrementa versao_token e /refresh sem papéis ativos retorna 403 FORBIDDEN
    const revokedUser = await createUserFixture({
      igrejaId: igrejaAId,
      nome: 'Papel Revogado PR03',
      email: `pr03.revoked.${ts}@teste.org`,
      roles: [{ codigo: 'MEMBRO' }],
    });

    const revAgent = request.agent(app);
    const revLogin = await revAgent.post('/api/v1/auth/login').send({
      email_login: revokedUser.email,
      senha: revokedUser.senha,
    });
    expect(revLogin.status).toBe(200);
    const revAccessToken = revLogin.body.access_token as string;

    const revokeRes = await request(app)
      .delete(`/api/v1/igrejas/${igrejaAId}/papeis/${revokedUser.papelIds[0]}`)
      .set('Authorization', `Bearer ${adminLocalAToken}`);
    expect(revokeRes.status).toBe(200);

    const revOldMe = await revAgent
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${revAccessToken}`);
    expect(revOldMe.status).toBe(401);
    expect(revOldMe.body.error).toBe('TOKEN_REVOKED');

    const revOldRefresh = await revAgent.post('/api/v1/auth/refresh');
    expect(revOldRefresh.status).toBe(401);
    expect(revOldRefresh.body.error).toBe('TOKEN_REVOKED');

    // Mesmo com um refresh token assinado na versao_token atual, sem papéis ativos /refresh retorna 403 FORBIDDEN
    const currentVerRes = await pool.query<{ versao_token: number }>(
      `SELECT versao_token FROM usuarios WHERE id = $1`,
      [revokedUser.usuarioId]
    );
    const freshRefreshNoRoles = jwt.sign(
      {
        sub: revokedUser.usuarioId,
        pessoa_id: revokedUser.pessoaId,
        is_global_admin: false,
        versao_token: currentVerRes.rows[0]!.versao_token,
        type: 'refresh',
      },
      env.JWT_REFRESH_SECRET,
      { expiresIn: '1h' }
    );
    const refreshNoRolesRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`jpsp_refresh_token=${freshRefreshNoRoles}`]);
    expect(refreshNoRolesRes.status).toBe(403);
    expect(refreshNoRolesRes.body.error).toBe('FORBIDDEN');
  });

  it('SEC-07 / SEC-14 / API-06 / API-21: logout invalida tokens e grava igreja_id, versao_token obrigatório, PASSWORD_CHANGE_REQUIRED bloqueia uploads/biometria/switch-context e contratos unificados', async () => {
    // 1. SEC-07 & API-06: logout incrementa versao_token e grava igreja_id em audit_logs
    const logoutUser = await createUserFixture({
      igrejaId: igrejaAId,
      nome: 'Logout PR03',
      email: `pr03.logout.${ts}@teste.org`,
      roles: [{ codigo: 'MEMBRO' }],
    });

    const logoutAgent = request.agent(app);
    const loginRes = await logoutAgent.post('/api/v1/auth/login').send({
      email_login: logoutUser.email,
      senha: logoutUser.senha,
    });
    expect(loginRes.status).toBe(200);
    const logoutAccessToken = loginRes.body.access_token as string;

    // API-21: /refresh e /me retornam biometria_habilitada
    const refreshRes = await logoutAgent.post('/api/v1/auth/refresh');
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.usuario.biometria_habilitada).toBe(false);

    const meRes = await logoutAgent
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${logoutAccessToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.usuario.biometria_habilitada).toBe(false);
    expect(meRes.body.data.user.biometriaHabilitada).toBe(false);

    // API-21: /switch-context com modo LOCAL sem igreja_id -> 400
    const badSwitch = await logoutAgent
      .post('/api/v1/auth/switch-context')
      .set('Authorization', `Bearer ${logoutAccessToken}`)
      .send({ modo: 'LOCAL' });
    expect(badSwitch.status).toBe(400);

    // Executar logout com tenantGuard -> 200, audit_logs com igreja_id e revogação de access + refresh
    const logoutRes = await logoutAgent
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${logoutAccessToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaAId);
    expect(logoutRes.status).toBe(200);

    const auditLogout = await pool.query<{ igreja_id: string | null }>(
      `SELECT igreja_id FROM audit_logs WHERE usuario_id = $1 AND acao = 'LOGOUT' ORDER BY created_at DESC LIMIT 1`,
      [logoutUser.usuarioId]
    );
    expect(auditLogout.rowCount).toBe(1);
    expect(auditLogout.rows[0]!.igreja_id).toBe(igrejaAId);

    const afterLogoutMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${logoutAccessToken}`);
    expect(afterLogoutMe.status).toBe(401);
    expect(afterLogoutMe.body.error).toBe('TOKEN_REVOKED');

    // Cookie antigo de refresh (extraído do login antes do clearCookie) deve retornar 401 TOKEN_REVOKED
    const rawCookies = loginRes.headers['set-cookie'] as unknown as string[] | undefined;
    const oldRefreshCookie = rawCookies?.[0]?.split(';')[0] ?? '';
    expect(oldRefreshCookie).toContain('jpsp_refresh_token=');

    const afterLogoutRefresh = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [oldRefreshCookie]);
    expect(afterLogoutRefresh.status).toBe(401);
    expect(afterLogoutRefresh.body.error).toBe('TOKEN_REVOKED');

    // 2. SEC-14: tokens sem claim versao_token são rejeitados com 401
    const legacyAccessNoVersion = jwt.sign(
      {
        sub: logoutUser.usuarioId,
        pessoa_id: logoutUser.pessoaId,
        is_global_admin: false,
        type: 'access',
      },
      env.JWT_ACCESS_SECRET,
      { expiresIn: '15m' }
    );
    const noVerAccessRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${legacyAccessNoVersion}`);
    expect(noVerAccessRes.status).toBe(401);

    const legacyRefreshNoVersion = jwt.sign(
      {
        sub: logoutUser.usuarioId,
        pessoa_id: logoutUser.pessoaId,
        is_global_admin: false,
        type: 'refresh',
      },
      env.JWT_REFRESH_SECRET,
      { expiresIn: '15m' }
    );
    const noVerRefreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`jpsp_refresh_token=${legacyRefreshNoVersion}`]);
    expect(noVerRefreshRes.status).toBe(401);

    // 3. API-06: PASSWORD_CHANGE_REQUIRED bloqueia /uploads/imagem, /switch-context e /biometria/*, mas permite /logout
    const mustChangeUser = await createUserFixture({
      igrejaId: igrejaAId,
      nome: 'Troca Senha Pendente PR03',
      email: `pr03.mustchange.${ts}@teste.org`,
      precisaTrocarSenha: true,
      roles: [{ codigo: 'MEMBRO' }],
    });

    const mustChangeLogin = await request(app).post('/api/v1/auth/login').send({
      email_login: mustChangeUser.email,
      senha: mustChangeUser.senha,
    });
    expect(mustChangeLogin.status).toBe(200);
    const mustChangeToken = mustChangeLogin.body.access_token as string;

    const uploadBlocked = await request(app)
      .post('/api/v1/uploads/imagem')
      .set('Authorization', `Bearer ${mustChangeToken}`)
      .send({ dataUrl: `data:image/png;base64,${VALID_PNG_1X1_BASE64}`, categoria: 'avatars' });
    expect(uploadBlocked.status).toBe(403);
    expect(uploadBlocked.body.error).toBe('PASSWORD_CHANGE_REQUIRED');

    const switchBlocked = await request(app)
      .post('/api/v1/auth/switch-context')
      .set('Authorization', `Bearer ${mustChangeToken}`)
      .send({ modo: 'LOCAL', igreja_id: igrejaAId });
    expect(switchBlocked.status).toBe(403);
    expect(switchBlocked.body.error).toBe('PASSWORD_CHANGE_REQUIRED');

    const bioDesafioBlocked = await request(app)
      .post('/api/v1/auth/biometria/desafio')
      .set('Authorization', `Bearer ${mustChangeToken}`)
      .send({ finalidade: 'registro' });
    expect(bioDesafioBlocked.status).toBe(403);
    expect(bioDesafioBlocked.body.error).toBe('PASSWORD_CHANGE_REQUIRED');

    const bioRegBlocked = await request(app)
      .post('/api/v1/auth/biometria/registrar')
      .set('Authorization', `Bearer ${mustChangeToken}`)
      .send({
        desafio_id: crypto.randomUUID(),
        credencial_id: `cred-blocked-${ts}`,
      });
    expect(bioRegBlocked.status).toBe(403);
    expect(bioRegBlocked.body.error).toBe('PASSWORD_CHANGE_REQUIRED');

    const bioDelBlocked = await request(app)
      .delete('/api/v1/auth/biometria')
      .set('Authorization', `Bearer ${mustChangeToken}`);
    expect(bioDelBlocked.status).toBe(403);
    expect(bioDelBlocked.body.error).toBe('PASSWORD_CHANGE_REQUIRED');

    const logoutAllowed = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${mustChangeToken}`);
    expect(logoutAllowed.status).toBe(200);

    // 4. API-21: /auth/biometria/verificar retorna envelope unificado data: { accessToken, user, contextosDisponiveis }
    const bioUser = await createUserFixture({
      igrejaId: igrejaAId,
      nome: 'Biometria Envelope PR03',
      email: `pr03.bio.${ts}@teste.org`,
      roles: [{ codigo: 'MEMBRO' }],
    });
    const bioLogin = await request(app).post('/api/v1/auth/login').send({
      email_login: bioUser.email,
      senha: bioUser.senha,
    });
    const bioToken = bioLogin.body.access_token as string;

    const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
      namedCurve: 'prime256v1',
    });
    const spkiB64Url = publicKey.export({ format: 'der', type: 'spki' }).toString('base64url');
    const credencialId = `cred-pr03-${ts}`;

    const regDesafioRes = await request(app)
      .post('/api/v1/auth/biometria/desafio')
      .set('Authorization', `Bearer ${bioToken}`)
      .send({ finalidade: 'registro' });
    expect(regDesafioRes.status).toBe(200);

    const createClientData = Buffer.from(
      JSON.stringify({
        type: 'webauthn.create',
        challenge: regDesafioRes.body.desafio,
        origin: regDesafioRes.body.origem,
        crossOrigin: false,
      })
    ).toString('base64url');

    const regRes = await request(app)
      .post('/api/v1/auth/biometria/registrar')
      .set('Authorization', `Bearer ${bioToken}`)
      .send({
        desafio_id: regDesafioRes.body.desafio_id,
        credencial_id: credencialId,
        chave_publica_spki_b64url: spkiB64Url,
        client_data_json: createClientData,
      });
    expect(regRes.status).toBe(200);

    const authDesafioRes = await request(app)
      .post('/api/v1/auth/biometria/desafio')
      .send({ email: bioUser.email, finalidade: 'autenticacao' });
    expect(authDesafioRes.status).toBe(200);

    const clientDataBuf = Buffer.from(
      JSON.stringify({
        type: 'webauthn.get',
        challenge: authDesafioRes.body.desafio,
        origin: authDesafioRes.body.origem,
        crossOrigin: false,
      })
    );
    const rpIdHash = crypto.createHash('sha256').update(authDesafioRes.body.rp_id).digest();
    const flags = Buffer.from([0x05]);
    const countBuf = Buffer.alloc(4);
    countBuf.writeUInt32BE(1, 0);
    const authData = Buffer.concat([rpIdHash, flags, countBuf]);
    const clientDataHash = crypto.createHash('sha256').update(clientDataBuf).digest();
    const signature = crypto.sign('sha256', Buffer.concat([authData, clientDataHash]), privateKey);

    const verifyRes = await request(app)
      .post('/api/v1/auth/biometria/verificar')
      .send({
        desafio_id: authDesafioRes.body.desafio_id,
        email: bioUser.email,
        credencial_id: credencialId,
        authenticator_data: authData.toString('base64url'),
        client_data_json: clientDataBuf.toString('base64url'),
        signature: signature.toString('base64url'),
      });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.access_token).toBeTruthy();
    expect(verifyRes.body.data?.accessToken).toBe(verifyRes.body.access_token);
    expect(verifyRes.body.data?.user?.id).toBe(bioUser.usuarioId);
    expect(verifyRes.body.data?.user?.biometriaHabilitada).toBe(true);
    expect(Array.isArray(verifyRes.body.data?.contextosDisponiveis)).toBe(true);
  });
});
