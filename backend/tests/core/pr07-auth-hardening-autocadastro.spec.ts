import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';
import { env } from '../../src/config/env';
import { resetBiometriaRateLimit } from '../../src/modules/auth/biometria-rate-limit';
import { resetFirstAccessRateLimit } from '../../src/modules/auth/first-access-rate-limit';
import { resetForgotPasswordRateLimit } from '../../src/modules/auth/forgot-password-rate-limit';
import { resetLoginRateLimit } from '../../src/modules/auth/login-rate-limit';
import { resetRefreshRateLimit } from '../../src/modules/auth/refresh-rate-limit';
import { resetPasswordTokenRateLimit } from '../../src/modules/auth/reset-password-rate-limit';
import {
  resetEmailServiceForTests,
  setEmailServiceForTests,
  setEmailTimeoutMsForTests,
} from '../../src/modules/auth/resend-email.service';
import { resetAutocadastroRateLimit } from '../../src/modules/pessoas/autocadastro-rate-limit';

describe('PR-07 (P1) — Hardening Auth, Rate-Limit, Autocadastro sem PII, Reset Seguro, MESCLAR e WebAuthn', () => {
  const ts = Date.now();
  let igrejaAId: string;
  let igrejaBId: string;
  let adminAToken: string;

  const createdPessoaIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdCategoriaIds: string[] = [];
  const createdCelulaIds: string[] = [];
  const createdEventoIds: string[] = [];

  beforeAll(async () => {
    const igRes = await pool.query<{ id: string; slug: string }>(
      `SELECT id, slug FROM igrejas_locais WHERE slug IN ('igreja-01', 'igreja-02') ORDER BY slug ASC`
    );
    igrejaAId = igRes.rows[0]!.id;
    igrejaBId = igRes.rows[1]!.id;

    const senhaHash = await bcrypt.hash('Pr07Admin@123', 10);
    const emailAdmin = `pr07.admin.${ts}@teste.org`;
    const pRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, status, lgpd_consent)
       VALUES ($1, 'Admin PR07', $2, 'ATIVO', TRUE) RETURNING id`,
      [igrejaAId, emailAdmin]
    );
    createdPessoaIds.push(pRes.rows[0]!.id);

    const uRes = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, precisa_trocar_senha, primeiro_acesso_concluido)
       VALUES ($1, $2, $3, TRUE, FALSE, TRUE) RETURNING id`,
      [pRes.rows[0]!.id, emailAdmin, senhaHash]
    );
    createdUserIds.push(uRes.rows[0]!.id);

    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo)
       SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = 'ADMIN_LOCAL'`,
      [uRes.rows[0]!.id, igrejaAId]
    );

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email_login: emailAdmin,
      senha: 'Pr07Admin@123',
    });
    expect(loginRes.status).toBe(200);
    adminAToken = loginRes.body.access_token as string;
  });

  beforeEach(() => {
    resetLoginRateLimit();
    resetRefreshRateLimit();
    resetForgotPasswordRateLimit();
    resetFirstAccessRateLimit();
    resetPasswordTokenRateLimit();
    resetBiometriaRateLimit();
    resetAutocadastroRateLimit();
    resetEmailServiceForTests();
  });

  afterAll(async () => {
    resetLoginRateLimit();
    resetRefreshRateLimit();
    resetForgotPasswordRateLimit();
    resetFirstAccessRateLimit();
    resetPasswordTokenRateLimit();
    resetBiometriaRateLimit();
    resetAutocadastroRateLimit();
    resetEmailServiceForTests();

    if (createdEventoIds.length > 0) {
      await pool.query(`DELETE FROM agenda_eventos WHERE id = ANY($1::uuid[])`, [createdEventoIds]);
    }
    if (createdCelulaIds.length > 0) {
      await pool.query(`DELETE FROM celulas WHERE id = ANY($1::uuid[])`, [createdCelulaIds]);
    }
    if (createdCategoriaIds.length > 0) {
      await pool.query(`DELETE FROM pessoa_categoria_vinculos WHERE categoria_id = ANY($1::uuid[])`, [
        createdCategoriaIds,
      ]);
      await pool.query(`DELETE FROM pessoa_categorias WHERE id = ANY($1::uuid[])`, [
        createdCategoriaIds,
      ]);
    }
    if (createdUserIds.length > 0) {
      await pool.query(`DELETE FROM webauthn_desafios WHERE usuario_id = ANY($1::uuid[])`, [
        createdUserIds,
      ]);
      await pool.query(`DELETE FROM usuario_tokens_acesso WHERE usuario_id = ANY($1::uuid[])`, [
        createdUserIds,
      ]);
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

  it('SEC-02: autocadastro público não vaza PII, oculta nome da igreja no 409 de CPF e aplica rate-limit 429', async () => {
    const cpfTeste = '52998224725';
    const existingRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, cpf, email, telefone, status, lgpd_consent)
       VALUES ($1, 'Membro Existente PR07', $2, 'sigilo.pr07@teste.org', '+5511977776666', 'ATIVO', TRUE)
       RETURNING id`,
      [igrejaBId, cpfTeste]
    );
    createdPessoaIds.push(existingRes.rows[0]!.id);

    // 1. Oráculo de CPF bloqueado (409 genérico, sem nome da igreja e sem details)
    const cpfRes = await request(app)
      .post('/api/v1/public/igrejas/igreja-01/autocadastro')
      .send({
        nome_completo: 'Tentativa Oráculo CPF',
        cpf: cpfTeste,
        lgpd_consent: true,
      });
    expect(cpfRes.status).toBe(409);
    expect(cpfRes.body.error).toBe('DUPLICATE_IDENTITY');
    expect(cpfRes.body.details).toBeUndefined();
    expect(String(cpfRes.body.message)).not.toMatch(/Vila Mariana|Central|Pinheiros/i);

    // 2. Autocadastro válido não expõe possiveis_duplicatas nem PII
    const dupTarget = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, telefone, status, lgpd_consent)
       VALUES ($1, 'Ana Duplicata PR07', 'ana.dup.pr07@teste.org', '+5511966665555', 'ATIVO', TRUE)
       RETURNING id`,
      [igrejaAId]
    );
    createdPessoaIds.push(dupTarget.rows[0]!.id);

    const okRes = await request(app)
      .post('/api/v1/public/igrejas/igreja-01/autocadastro')
      .send({
        nome_completo: 'Ana Duplicata PR07',
        email: 'ana.dup.pr07@teste.org',
        telefone: '11966665555',
        lgpd_consent: true,
      });
    expect(okRes.status).toBe(201);
    expect(okRes.body.data.status).toBe('PENDENTE_REVISAO');
    expect(okRes.body.data.possiveis_duplicatas).toBeUndefined();
    expect(okRes.body.data.pessoa).toBeUndefined();
    expect(okRes.body.data.email).toBeUndefined();
    expect(okRes.body.data.telefone).toBeUndefined();
    createdPessoaIds.push(okRes.body.data.id);

    // 3. Rate-limit 429 em autocadastro (já consumimos 2 acima: cpfRes + okRes)
    const remaining = Math.max(0, env.AUTOCADASTRO_RATE_LIMIT_MAX - 2);
    for (let i = 0; i < remaining; i++) {
      const r = await request(app)
        .post('/api/v1/public/igrejas/igreja-01/autocadastro')
        .send({ nome_completo: `Spam Teste ${i}`, lgpd_consent: true });
      if (r.body?.data?.id) createdPessoaIds.push(r.body.data.id);
    }
    const blockedRes = await request(app)
      .post('/api/v1/public/igrejas/igreja-01/autocadastro')
      .send({ nome_completo: 'Spam Bloqueado', lgpd_consent: true });
    expect(blockedRes.status).toBe(429);
    expect(blockedRes.headers['retry-after']).toBeTruthy();
    expect(blockedRes.body.error?.code).toBe('RATE_LIMIT_EXCEEDED');
  });

  it('SEC-03 / SEC-18: rate-limit compartilhado em PostgreSQL retorna 429 em /login e /refresh e expira corretamente', async () => {
    // 1. /login força bruta por ip+email
    const targetEmail = `brute.pr07.${ts}@teste.org`;
    for (let i = 0; i < env.LOGIN_RATE_LIMIT_MAX; i++) {
      const r = await request(app)
        .post('/api/v1/auth/login')
        .send({ email_login: targetEmail, senha: 'SenhaErrada123' });
      expect(r.status).toBe(401);
    }
    const loginBlocked = await request(app)
      .post('/api/v1/auth/login')
      .send({ email_login: targetEmail, senha: 'SenhaErrada123' });
    expect(loginBlocked.status).toBe(429);
    expect(loginBlocked.headers['retry-after']).toBeTruthy();

    // Confirmar persistência em auth_rate_limits
    const dbBucket = await pool.query<{ contagem: number }>(
      `SELECT contagem FROM auth_rate_limits WHERE escopo = 'login:ip_email' AND chave LIKE $1`,
      [`%:${targetEmail}`]
    );
    expect(dbBucket.rows.length).toBe(1);
    expect(Number(dbBucket.rows[0]!.contagem)).toBeGreaterThan(env.LOGIN_RATE_LIMIT_MAX);

    // Expirar TTL no banco deve liberar novamente
    await pool.query(
      `UPDATE auth_rate_limits SET expira_em = NOW() - INTERVAL '1 second' WHERE escopo = 'login:ip_email' AND chave LIKE $1`,
      [`%:${targetEmail}`]
    );
    const loginAfterTtl = await request(app)
      .post('/api/v1/auth/login')
      .send({ email_login: targetEmail, senha: 'SenhaErrada123' });
    expect(loginAfterTtl.status).toBe(401);

    // 2. /refresh rate limit 429
    for (let i = 0; i < env.REFRESH_RATE_LIMIT_MAX; i++) {
      const r = await request(app).post('/api/v1/auth/refresh');
      expect(r.status).toBe(401);
    }
    const refreshBlocked = await request(app).post('/api/v1/auth/refresh');
    expect(refreshBlocked.status).toBe(429);
    expect(refreshBlocked.headers['retry-after']).toBeTruthy();
  });

  it('SEC-04 / API-07: forgotPassword não invalida senha ativa, Resend sofre timeout fora da transação e token expirado é rejeitado', async () => {
    const email = `reset.pr07.${ts}@teste.org`;
    const senhaOriginal = 'SenhaAtiva@2026';
    const senhaHash = await bcrypt.hash(senhaOriginal, 10);

    const pRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, status, lgpd_consent)
       VALUES ($1, 'Reset Seguro PR07', $2, 'ATIVO', TRUE) RETURNING id`,
      [igrejaAId, email]
    );
    createdPessoaIds.push(pRes.rows[0]!.id);

    const uRes = await pool.query<{ id: string; versao_token: number }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, precisa_trocar_senha, primeiro_acesso_concluido)
       VALUES ($1, $2, $3, TRUE, FALSE, TRUE) RETURNING id, versao_token`,
      [pRes.rows[0]!.id, email, senhaHash]
    );
    const userId = uRes.rows[0]!.id;
    const versaoInicial = uRes.rows[0]!.versao_token;
    createdUserIds.push(userId);

    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo)
       SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = 'MEMBRO'`,
      [userId, igrejaAId]
    );

    // 1. Timeout do Resend aborta fora da transação e apaga o token
    setEmailTimeoutMsForTests(40);
    setEmailServiceForTests({
      sendTemporaryPasswordEmail: vi.fn(),
      sendPasswordResetTokenEmail: () => new Promise(() => {}),
    });

    const timeoutRes = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email });
    expect(timeoutRes.status).toBe(500);

    const tokensAfterTimeout = await pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM usuario_tokens_acesso WHERE usuario_id = $1`,
      [userId]
    );
    expect(Number(tokensAfterTimeout.rows[0]!.total)).toBe(0);

    // 2. Múltiplos pedidos não alteram senha_hash nem versao_token
    setEmailTimeoutMsForTests();
    let latestToken = '';
    setEmailServiceForTests({
      sendTemporaryPasswordEmail: vi.fn(),
      sendPasswordResetTokenEmail: vi.fn().mockImplementation(async ({ resetToken }) => {
        latestToken = resetToken;
        return { id: 'msg-ok' };
      }),
    });

    const ok1 = await request(app).post('/api/v1/auth/forgot-password').send({ email });
    expect(ok1.status).toBe(200);
    const dbCheck = await pool.query<{ senha_hash: string; versao_token: number }>(
      `SELECT senha_hash, versao_token FROM usuarios WHERE id = $1`,
      [userId]
    );
    expect(dbCheck.rows[0]!.senha_hash).toBe(senhaHash);
    expect(dbCheck.rows[0]!.versao_token).toBe(versaoInicial);

    // 3. Token expirado é recusado
    const tokenHash = crypto.createHash('sha256').update(latestToken).digest('hex');
    await pool.query(
      `UPDATE usuario_tokens_acesso SET expira_em = NOW() - INTERVAL '1 minute' WHERE token_hash = $1`,
      [tokenHash]
    );
    const expiredRes = await request(app).post('/api/v1/auth/reset-password').send({
      token: latestToken,
      newPassword: 'NovaSenhaValida@2026',
      confirmNewPassword: 'NovaSenhaValida@2026',
    });
    expect(expiredRes.status).toBe(400);
    expect(expiredRes.body.error).toBe('INVALID_OR_EXPIRED_TOKEN');
  });

  it('SEC-11 / SEC-22: WebAuthn desafio uniforme sem credencial_id, valida desafio.usuario_id e manifesto omite has_pending_first_access', async () => {
    const emailBio = `bio.pr07.${ts}@teste.org`;
    const emailSemBio = `sembio.pr07.${ts}@teste.org`;
    const senhaHash = await bcrypt.hash('BioPr07@123', 10);

    const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
      namedCurve: 'prime256v1',
    });
    const spkiB64Url = publicKey.export({ format: 'der', type: 'spki' }).toString('base64url');
    const credId = `cred-pr07-${ts}`;

    const pBio = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, status, lgpd_consent)
       VALUES ($1, 'Bio User PR07', $2, 'ATIVO', TRUE) RETURNING id`,
      [igrejaAId, emailBio]
    );
    const pSemBio = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, status, lgpd_consent)
       VALUES ($1, 'Sem Bio PR07', $2, 'ATIVO', TRUE) RETURNING id`,
      [igrejaAId, emailSemBio]
    );
    createdPessoaIds.push(pBio.rows[0]!.id, pSemBio.rows[0]!.id);

    const uBio = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (
         pessoa_id, email_login, senha_hash, ativo, precisa_trocar_senha, primeiro_acesso_concluido,
         biometria_habilitada, credencial_biometria_id
       ) VALUES ($1, $2, $3, TRUE, FALSE, TRUE, TRUE, $4) RETURNING id`,
      [pBio.rows[0]!.id, emailBio, senhaHash, `${credId}.${spkiB64Url}`]
    );
    const uSemBio = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, precisa_trocar_senha, primeiro_acesso_concluido)
       VALUES ($1, $2, $3, TRUE, FALSE, TRUE) RETURNING id`,
      [pSemBio.rows[0]!.id, emailSemBio, senhaHash]
    );
    createdUserIds.push(uBio.rows[0]!.id, uSemBio.rows[0]!.id);

    // 1. Resposta uniforme 200 sem credencial_permitida_id para todos os casos
    const [resComBio, resSemBio, resInexistente] = await Promise.all([
      request(app)
        .post('/api/v1/auth/biometria/desafio')
        .send({ email: emailBio, finalidade: 'autenticacao' }),
      request(app)
        .post('/api/v1/auth/biometria/desafio')
        .send({ email: emailSemBio, finalidade: 'autenticacao' }),
      request(app)
        .post('/api/v1/auth/biometria/desafio')
        .send({ email: `naoexiste.pr07.${ts}@teste.org`, finalidade: 'autenticacao' }),
    ]);

    expect(resComBio.status).toBe(200);
    expect(resSemBio.status).toBe(200);
    expect(resInexistente.status).toBe(200);
    expect(resComBio.body.credencial_permitida_id).toBeNull();
    expect(resSemBio.body.credencial_permitida_id).toBeNull();
    expect(resInexistente.body.credencial_permitida_id).toBeNull();

    // 2. Desafio emitido para outro usuário (usuario_id divergente) é rejeitado com 401
    const desafioAlheioId = crypto.randomUUID();
    const desafioAlheioValor = crypto.randomBytes(32).toString('base64url');
    await pool.query(
      `INSERT INTO webauthn_desafios (id, desafio, usuario_id, email, finalidade, invalido, expira_em)
       VALUES ($1, $2, $3, $4, 'autenticacao', FALSE, NOW() + INTERVAL '5 minutes')`,
      [desafioAlheioId, desafioAlheioValor, uSemBio.rows[0]!.id, emailSemBio]
    );

    const clientDataBuf = Buffer.from(
      JSON.stringify({
        type: 'webauthn.get',
        challenge: desafioAlheioValor,
        origin: env.WEBAUTHN_ORIGEM,
        crossOrigin: false,
      })
    );
    const rpIdHash = crypto.createHash('sha256').update(env.WEBAUTHN_RP_ID).digest();
    const authData = Buffer.concat([rpIdHash, Buffer.from([0x05]), Buffer.from([0, 0, 0, 1])]);
    const signature = crypto.sign(
      'sha256',
      Buffer.concat([authData, crypto.createHash('sha256').update(clientDataBuf).digest()]),
      privateKey
    );

    const crossVerifyRes = await request(app).post('/api/v1/auth/biometria/verificar').send({
      desafio_id: desafioAlheioId,
      email: emailBio,
      credencial_id: credId,
      authenticator_data: authData.toString('base64url'),
      client_data_json: clientDataBuf.toString('base64url'),
      signature: signature.toString('base64url'),
    });
    expect(crossVerifyRes.status).toBe(401);

    // 3. Manifesto público não expõe has_pending_first_access
    const manifestRes = await request(app).get('/api/v1/public/manifest');
    expect(manifestRes.status).toBe(200);
    expect(manifestRes.body.has_pending_first_access).toBeUndefined();
  });

  it('API-07: MESCLAR retorna dados pós-mesclagem lidos no client da transação; batchPessoas, celula e evento mantêm consistência', async () => {
    const targetRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, telefone, status, lgpd_consent)
       VALUES ($1, 'Destino Mescla PR07', NULL, NULL, 'ATIVO', TRUE) RETURNING id`,
      [igrejaAId]
    );
    const pendRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (
         igreja_id, nome_completo, email, telefone, endereco_cep, endereco_logradouro, status, lgpd_consent
       ) VALUES (
         $1, 'Pendente Mescla PR07', 'mesclado.pr07@teste.org', '+5511955554444', '01310-100', 'Av. Paulista', 'PENDENTE_REVISAO', TRUE
       ) RETURNING id`,
      [igrejaAId]
    );
    const targetId = targetRes.rows[0]!.id;
    const pendId = pendRes.rows[0]!.id;
    createdPessoaIds.push(targetId, pendId);

    const mergeRes = await request(app)
      .post(`/api/v1/pessoas/pendentes/${pendId}/aprovar`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ acao: 'MESCLAR', targetPessoaId: targetId });

    expect(mergeRes.status).toBe(200);
    expect(mergeRes.body.data.id).toBe(targetId);
    expect(mergeRes.body.data.email).toBe('mesclado.pr07@teste.org');
    expect(mergeRes.body.data.telefone).toBe('+5511955554444');
    expect(mergeRes.body.data.endereco_cep).toBe('01310-100');
    expect(mergeRes.body.data.endereco_logradouro).toBe('Av. Paulista');

    // batchPessoas com categoria
    const catRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoa_categorias (escopo, igreja_id, nome) VALUES ('LOCAL', $1, $2) RETURNING id`,
      [igrejaAId, `Cat Batch PR07 ${ts}`]
    );
    createdCategoriaIds.push(catRes.rows[0]!.id);

    const batchRes = await request(app)
      .post('/api/v1/pessoas/lote')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        pessoa_ids: [targetId],
        acao: 'ATRIBUIR_CATEGORIA',
        referencia_id: catRes.rows[0]!.id,
      });
    expect(batchRes.status).toBe(200);
    expect(batchRes.body.data.processados).toBe(1);

    // updateCelula e updateEvento sem campos escalares
    const celRes = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome, status) VALUES ($1, $2, 'ATIVO') RETURNING id`,
      [igrejaAId, `Celula PR07 ${ts}`]
    );
    createdCelulaIds.push(celRes.rows[0]!.id);
    const patchCel = await request(app)
      .patch(`/api/v1/celulas/${celRes.rows[0]!.id}`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ categoria_ids: [] });
    expect(patchCel.status).toBe(200);
    expect(patchCel.body.data.id).toBe(celRes.rows[0]!.id);

    const evRes = await pool.query<{ id: string }>(
      `INSERT INTO agenda_eventos (escopo, igreja_id, titulo, inicio_em, status)
       VALUES ('LOCAL', $1, $2, NOW() + INTERVAL '2 days', 'RASCUNHO') RETURNING id`,
      [igrejaAId, `Evento PR07 ${ts}`]
    );
    createdEventoIds.push(evRes.rows[0]!.id);
    const patchEv = await request(app)
      .patch(`/api/v1/agenda/eventos/${evRes.rows[0]!.id}`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({});
    expect(patchEv.status).toBe(200);
    expect(patchEv.body.data.id).toBe(evRes.rows[0]!.id);
  });
});
