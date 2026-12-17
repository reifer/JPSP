import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';
import { resetBiometriaRateLimit } from '../../src/modules/auth/biometria-rate-limit';

describe('Fase 1 (nova_funcao.md) — WebAuthn Biometria + Ícones PWA Dinâmicos', () => {
  const ts = Date.now();
  const email = `biometria.test.${ts}@lighthouse.org`;
  let usuarioId = '';
  let pessoaId = '';
  let accessToken = '';
  let adminGlobalToken = '';
  let originalLogoUrl: string | null = null;

  beforeAll(async () => {
    resetBiometriaRateLimit();
    const igRes = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE slug = 'igreja-01' LIMIT 1`
    );
    const igrejaId = igRes.rows[0]!.id;

    const pRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, status)
       VALUES ($1, 'Usuário Biometria Teste', $2, 'ATIVO') RETURNING id`,
      [igrejaId, email]
    );
    pessoaId = pRes.rows[0]!.id;

    const hash = await bcrypt.hash('Bio@123456', 10);
    const uRes = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, precisa_trocar_senha)
       VALUES ($1, $2, $3, TRUE, FALSE) RETURNING id`,
      [pessoaId, email, hash]
    );
    usuarioId = uRes.rows[0]!.id;

    const papelMembro = await pool.query<{ id: string }>(
      `SELECT id FROM papeis WHERE codigo = 'MEMBRO' LIMIT 1`
    );
    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo)
       VALUES ($1, $2, $3, TRUE)`,
      [usuarioId, papelMembro.rows[0]!.id, igrejaId]
    );

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email_login: email,
      senha: 'Bio@123456',
    });
    expect(loginRes.status).toBe(200);
    accessToken = loginRes.body.access_token;

    const adminLogin = await request(app).post('/api/v1/auth/login').send({
      email_login: process.env.SEED_ADMIN_EMAIL || 'admin.test@jovenspsp.org.br',
      senha: process.env.SEED_ADMIN_PASSWORD || 'Admin@JPSP2026',
    });
    if (adminLogin.status === 200) {
      adminGlobalToken = adminLogin.body.access_token;
    }

    const presbRes = await pool.query<{ logo_url: string | null }>(
      `SELECT logo_url FROM presbiterios LIMIT 1`
    );
    originalLogoUrl = presbRes.rows[0]?.logo_url ?? null;
  });

  afterAll(async () => {
    await pool.query(`UPDATE presbiterios SET logo_url = $1`, [originalLogoUrl]);
    await pool.query(`DELETE FROM audit_logs WHERE usuario_id = $1`, [usuarioId]);
    await pool.query(`DELETE FROM usuario_papeis WHERE usuario_id = $1`, [usuarioId]);
    await pool.query(`DELETE FROM usuarios WHERE id = $1`, [usuarioId]);
    await pool.query(`DELETE FROM pessoas WHERE id = $1`, [pessoaId]);
    await pool.end();
  });

  it('executa fluxo completo WebAuthn (desafio -> registrar -> verificar -> signCount -> revogar)', async () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', {
      namedCurve: 'prime256v1',
    });
    const spkiB64Url = publicKey.export({ format: 'der', type: 'spki' }).toString('base64url');
    const credencialId = `cred-${ts}`;

    // 1. Desafio de registro
    const desafioRegRes = await request(app)
      .post('/api/v1/auth/biometria/desafio')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ finalidade: 'registro' });
    expect(desafioRegRes.status).toBe(200);
    const { desafio_id: regDesafioId, desafio: regDesafio, rp_id, origem } = desafioRegRes.body;

    const createClientData = Buffer.from(
      JSON.stringify({
        type: 'webauthn.create',
        challenge: regDesafio,
        origin: origem,
        crossOrigin: false,
      })
    ).toString('base64url');

    // 2. Registrar credencial
    const regRes = await request(app)
      .post('/api/v1/auth/biometria/registrar')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        desafio_id: regDesafioId,
        credencial_id: credencialId,
        chave_publica_spki_b64url: spkiB64Url,
        client_data_json: createClientData,
      });
    expect(regRes.status).toBe(200);
    expect(regRes.body.biometria_habilitada).toBe(true);

    // Reutilizar mesmo desafio deve falhar (uso único)
    const reuseRes = await request(app)
      .post('/api/v1/auth/biometria/registrar')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        desafio_id: regDesafioId,
        credencial_id: credencialId,
        chave_publica_spki_b64url: spkiB64Url,
        client_data_json: createClientData,
      });
    expect(reuseRes.status).toBe(401);

    // 3. Desafio de autenticação
    const desafioAuthRes = await request(app)
      .post('/api/v1/auth/biometria/desafio')
      .send({ email, finalidade: 'autenticacao' });
    expect(desafioAuthRes.status).toBe(200);
    const { desafio_id: authDesafioId, desafio: authDesafio } = desafioAuthRes.body;

    const buildAssertion = (challengeStr: string, signCount: number) => {
      const clientDataBuf = Buffer.from(
        JSON.stringify({
          type: 'webauthn.get',
          challenge: challengeStr,
          origin: origem,
          crossOrigin: false,
        })
      );
      const rpIdHash = crypto.createHash('sha256').update(rp_id).digest();
      const flags = Buffer.from([0x05]); // UP (0x01) + UV (0x04)
      const countBuf = Buffer.alloc(4);
      countBuf.writeUInt32BE(signCount, 0);
      const authData = Buffer.concat([rpIdHash, flags, countBuf]);
      const clientDataHash = crypto.createHash('sha256').update(clientDataBuf).digest();
      const signature = crypto.sign('sha256', Buffer.concat([authData, clientDataHash]), privateKey);

      return {
        authenticator_data: authData.toString('base64url'),
        client_data_json: clientDataBuf.toString('base64url'),
        signature: signature.toString('base64url'),
      };
    };

    // 4. Verificar assinatura com signCount = 1
    const verifyRes = await request(app)
      .post('/api/v1/auth/biometria/verificar')
      .send({
        desafio_id: authDesafioId,
        email,
        credencial_id: credencialId,
        ...buildAssertion(authDesafio, 1),
      });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.access_token).toBeTruthy();

    // 4b. Fluxo discoverable (sem informar email em /desafio e /verificar) com signCount = 2
    const desafioDiscRes = await request(app)
      .post('/api/v1/auth/biometria/desafio')
      .send({ finalidade: 'autenticacao' });
    expect(desafioDiscRes.status).toBe(200);
    expect(desafioDiscRes.body.credencial_permitida_id).toBeNull();

    const verifyDiscRes = await request(app)
      .post('/api/v1/auth/biometria/verificar')
      .send({
        desafio_id: desafioDiscRes.body.desafio_id,
        credencial_id: credencialId,
        ...buildAssertion(desafioDiscRes.body.desafio, 2),
      });
    expect(verifyDiscRes.status).toBe(200);
    expect(verifyDiscRes.body.access_token).toBeTruthy();

    // 5. Repetir signCount = 1 deve ser bloqueado (anti-clonagem)
    const desafioReplay = await request(app)
      .post('/api/v1/auth/biometria/desafio')
      .send({ email, finalidade: 'autenticacao' });
    const replayRes = await request(app)
      .post('/api/v1/auth/biometria/verificar')
      .send({
        desafio_id: desafioReplay.body.desafio_id,
        email,
        credencial_id: credencialId,
        ...buildAssertion(desafioReplay.body.desafio, 1),
      });
    expect(replayRes.status).toBe(401);

    // 6. Revogar biometria
    const delRes = await request(app)
      .delete('/api/v1/auth/biometria')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.biometria_habilitada).toBe(false);

    // 7. Troca voluntária de senha incrementa versao_token e invalida token antigo
    const changeRes = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        currentPassword: 'Bio@123456',
        newPassword: 'Bio@12345678',
        confirmNewPassword: 'Bio@12345678',
      });
    expect(changeRes.status).toBe(200);

    const oldTokenCheck = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(oldTokenCheck.status).toBe(401);
  });

  it('serve ícones PWA dinâmicos (200 image/png com upload local, 302 sem logo local / URL externa e 400 variante inválida)', async () => {
    const badVar = await request(app).get('/api/v1/public/icone-pwa/999');
    expect(badVar.status).toBe(400);

    // URL externa -> Zero SSRF -> 302 para fallback
    await pool.query(`UPDATE presbiterios SET logo_url = 'https://externo.exemplo.com/logo.png'`);
    const extRes = await request(app).get('/api/v1/public/icone-pwa/180');
    expect(extRes.status).toBe(302);

    if (adminGlobalToken) {
      const png1x1Base64 =
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
      const uploadRes = await request(app)
        .post('/api/v1/presbiterio/branding/logo')
        .set('Authorization', `Bearer ${adminGlobalToken}`)
        .send({ dataUrl: `data:image/png;base64,${png1x1Base64}` });
      expect(uploadRes.status).toBe(200);

      const iconRes = await request(app).get('/api/v1/public/icone-pwa/180');
      expect(iconRes.status).toBe(200);
      expect(iconRes.headers['content-type']).toContain('image/png');
      expect(iconRes.headers['x-content-type-options']).toBe('nosniff');

      const manifestRes = await request(app).get('/api/v1/public/manifest.webmanifest');
      expect(manifestRes.status).toBe(200);
      expect(manifestRes.body.icons[0].src).toContain('/api/v1/public/icone-pwa/192?v=');
    }
  });
});
