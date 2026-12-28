import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';
import { resetForgotPasswordRateLimit } from '../../src/modules/auth/forgot-password-rate-limit';
import { resetLoginRateLimit } from '../../src/modules/auth/login-rate-limit';
import { resetRefreshRateLimit } from '../../src/modules/auth/refresh-rate-limit';
import { resetPasswordTokenRateLimit } from '../../src/modules/auth/reset-password-rate-limit';
import {
  resetEmailServiceForTests,
  setEmailServiceForTests,
} from '../../src/modules/auth/resend-email.service';

describe('Auth & Public Manifest Core', () => {
  it('deve autenticar ADMIN_GLOBAL, renovar token via cookie HttpOnly e alternar contexto', async () => {
    const agent = request.agent(app);

    const loginRes = await agent.post('/api/v1/auth/login').send({
      email_login: 'admin@jovenspsp.org.br',
      senha: 'Admin@JPSP2026',
    });

    expect(loginRes.status).toBe(200);
    expect(typeof loginRes.body.access_token).toBe('string');
    expect(loginRes.body.usuario.is_global_admin).toBe(true);
    expect(Array.isArray(loginRes.body.contextos_disponiveis)).toBe(true);
    expect(loginRes.headers['set-cookie']).toBeDefined();

    const accessToken = loginRes.body.access_token as string;

    // Refresh via cookie HttpOnly
    const refreshRes = await agent.post('/api/v1/auth/refresh');
    expect(refreshRes.status).toBe(200);
    expect(typeof refreshRes.body.access_token).toBe('string');

    // GET /me no modo PRESBITERIO
    const meRes = await agent
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('X-Context-Modo', 'PRESBITERIO');
    expect(meRes.status).toBe(200);
    expect(meRes.body.contexto_ativo.modo).toBe('PRESBITERIO');

    // Listar 13 igrejas e alternar contexto para igreja-01
    const igrejasRes = await agent
      .get('/api/v1/igrejas')
      .set('Authorization', `Bearer ${accessToken}`)
      .set('X-Context-Modo', 'PRESBITERIO');
    expect(igrejasRes.status).toBe(200);
    expect(igrejasRes.body.data.length).toBeGreaterThanOrEqual(3);

    const igreja01 = igrejasRes.body.data[0];
    const switchRes = await agent
      .post('/api/v1/auth/switch-context')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ modo: 'LOCAL', igreja_id: igreja01.id });
    expect(switchRes.status).toBe(200);
    expect(switchRes.body.modo).toBe('LOCAL');
    expect(switchRes.body.igreja_id).toBe(igreja01.id);
  });

  it('deve retornar 401 para senha inválida', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({
      email_login: 'admin@jovenspsp.org.br',
      senha: 'SenhaErrada123',
    });
    expect(res.status).toBe(401);
  });

  it('deve retornar manifesto PWA dinâmico por igreja_slug', async () => {
    const res = await request(app).get('/api/v1/public/manifest.webmanifest?igreja_slug=igreja-02');
    expect(res.status).toBe(200);
    expect(res.body.theme_color).toBe('#0F766E');
    expect(res.body.name).toBe('Juventude Vila Mariana');
  });
});

describe('Auth — Recuperação via Resend, Rate Limit e Troca Obrigatória (Fase A2)', () => {
  let igrejaId: string;
  let pessoaId: string;
  let usuarioId: string;
  const emailTeste = 'a2.reset@teste.org';

  beforeEach(() => {
    resetForgotPasswordRateLimit();
    resetLoginRateLimit();
    resetRefreshRateLimit();
    resetPasswordTokenRateLimit();
    resetEmailServiceForTests();
  });

  afterAll(async () => {
    if (usuarioId) {
      await pool.query(`DELETE FROM audit_logs WHERE usuario_id = $1`, [usuarioId]);
      await pool.query(`DELETE FROM usuario_papeis WHERE usuario_id = $1`, [usuarioId]);
      await pool.query(`DELETE FROM usuarios WHERE id = $1`, [usuarioId]);
    }
    if (pessoaId) {
      await pool.query(`DELETE FROM pessoas WHERE id = $1`, [pessoaId]);
    }
    await pool.end();
  });

  it('deve executar forgot-password com resposta genérica, token de uso único sem sobrescrever senha prévia, limpeza em falha do Resend e rate limit 429', async () => {
    const igRes = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE slug = 'igreja-01' LIMIT 1`
    );
    igrejaId = igRes.rows[0]!.id;

    const senhaHash = await bcrypt.hash('SenhaOriginal@123', 10);
    const pRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES ($1, 'Usuário Teste A2', $2, 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
      [igrejaId, emailTeste]
    );
    pessoaId = pRes.rows[0]!.id;

    const uRes = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, precisa_trocar_senha)
       VALUES ($1, $2, $3, TRUE, FALSE) RETURNING id`,
      [pessoaId, emailTeste, senhaHash]
    );
    usuarioId = uRes.rows[0]!.id;

    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo)
       SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = 'ADMIN_LOCAL'`,
      [usuarioId, igrejaId]
    );

    // 1. E-mail inexistente retorna 200 OK genérico e não chama Resend
    const sendMock = vi.fn().mockResolvedValue(undefined);
    setEmailServiceForTests({ sendTemporaryPasswordEmail: sendMock });

    const inexistenteRes = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'nao.existe@teste.org' });
    expect(inexistenteRes.status).toBe(200);
    expect(sendMock).not.toHaveBeenCalled();

    // 2. Falha do Resend remove token e preserva senha_hash e precisa_trocar_senha = false
    setEmailServiceForTests({
      sendTemporaryPasswordEmail: vi.fn().mockRejectedValue(new Error('Resend unavailable')),
    });
    const failRes = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: emailTeste });
    expect(failRes.status).toBe(500);

    const dbAfterFail = await pool.query<{ senha_hash: string; precisa_trocar_senha: boolean }>(
      `SELECT senha_hash, precisa_trocar_senha FROM usuarios WHERE id = $1`,
      [usuarioId]
    );
    expect(dbAfterFail.rows[0]!.senha_hash).toBe(senhaHash);
    expect(dbAfterFail.rows[0]!.precisa_trocar_senha).toBe(false);

    const tokensAfterFail = await pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM usuario_tokens_acesso WHERE usuario_id = $1`,
      [usuarioId]
    );
    expect(Number(tokensAfterFail.rows[0]!.total)).toBe(0);

    // 3. Sucesso no forgot-password gera token de uso único sem invalidar a senha ativa
    let capturedResetToken = '';
    setEmailServiceForTests({
      sendTemporaryPasswordEmail: vi.fn(),
      sendPasswordResetTokenEmail: vi.fn().mockImplementation(async ({ resetToken }) => {
        capturedResetToken = resetToken;
        return { id: 'msg-reset' };
      }),
    });

    const okRes = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: emailTeste });
    expect(okRes.status).toBe(200);
    expect(okRes.body.message).toBe(inexistenteRes.body.message);
    expect(capturedResetToken.length).toBeGreaterThanOrEqual(20);

    // Auditoria sem token em texto puro e senha original intacta
    const auditPwd = await pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM audit_logs
       WHERE usuario_id = $1 AND acao = 'PASSWORD_RESET_REQUESTED'
         AND POSITION($2 IN COALESCE(dados_novos::text, '')) = 0`,
      [usuarioId, capturedResetToken]
    );
    expect(Number(auditPwd.rows[0]!.total)).toBeGreaterThanOrEqual(1);
    const dbAfterOk = await pool.query<{ senha_hash: string; precisa_trocar_senha: boolean }>(
      `SELECT senha_hash, precisa_trocar_senha FROM usuarios WHERE id = $1`,
      [usuarioId]
    );
    expect(dbAfterOk.rows[0]!.senha_hash).toBe(senhaHash);
    expect(dbAfterOk.rows[0]!.precisa_trocar_senha).toBe(false);

    // 4. Senha original continua funcionando enquanto o token não for confirmado
    const loginStillWorks = await request(app).post('/api/v1/auth/login').send({
      email_login: emailTeste,
      senha: 'SenhaOriginal@123',
    });
    expect(loginStillWorks.status).toBe(200);

    // 5. Confirmação via token em POST /api/v1/auth/reset-password troca a senha e invalida reuso
    const resetConfirmRes = await request(app).post('/api/v1/auth/reset-password').send({
      token: capturedResetToken,
      newPassword: 'NovaSenhaForte@2026',
      confirmNewPassword: 'NovaSenhaForte@2026',
    });
    expect(resetConfirmRes.status).toBe(200);

    const reuseRes = await request(app).post('/api/v1/auth/reset-password').send({
      token: capturedResetToken,
      newPassword: 'OutraSenhaForte@2026',
      confirmNewPassword: 'OutraSenhaForte@2026',
    });
    expect(reuseRes.status).toBe(400);

    const loginNewRes = await request(app).post('/api/v1/auth/login').send({
      email_login: emailTeste,
      senha: 'NovaSenhaForte@2026',
    });
    expect(loginNewRes.status).toBe(200);
    const allowedAfterReset = await request(app)
      .get('/api/v1/pessoas')
      .set('Authorization', `Bearer ${loginNewRes.body.access_token}`);
    expect(allowedAfterReset.status).toBe(200);

    // 6. Rate limit 429 após exceder FORGOT_PASSWORD_RATE_LIMIT_MAX (5)
    resetForgotPasswordRateLimit();
    for (let i = 0; i < 5; i++) {
      await request(app).post('/api/v1/auth/forgot-password').send({ email: 'rate@teste.org' });
    }
    const rateRes = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'rate@teste.org' });
    expect(rateRes.status).toBe(429);
    expect(rateRes.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
  });
});
