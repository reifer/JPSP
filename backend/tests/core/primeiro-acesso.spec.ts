import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';
import { env } from '../../src/config/env';
import {
  generateFirstAccessPassword,
  resolveGroupSlug,
} from '../../src/modules/auth/first-access-password';
import { resetFirstAccessRateLimit } from '../../src/modules/auth/first-access-rate-limit';
import { resetForgotPasswordRateLimit } from '../../src/modules/auth/forgot-password-rate-limit';
import {
  resetEmailServiceForTests,
  setEmailServiceForTests,
} from '../../src/modules/auth/resend-email.service';

describe('Primeiro Acesso (gerador, fluxo /first-access, conclusão, manifest e integridade de /forgot-password)', () => {
  const ts = Date.now();
  const emailPendente = `primeiro.acesso.${ts}@teste.org`;
  let igrejaId: string;
  let celulaId: string;
  let pessoaId: string;
  let usuarioId: string;
  let initialHash: string;

  beforeAll(async () => {
    const igRes = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE deleted_at IS NULL ORDER BY created_at ASC LIMIT 1`
    );
    igrejaId = igRes.rows[0]!.id;

    const celRes = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome)
       VALUES ($1, 'Amplie I') RETURNING id`,
      [igrejaId]
    );
    celulaId = celRes.rows[0]!.id;

    const pesRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES ($1, 'Pessoa Primeiro Acesso', $2, 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
      [igrejaId, emailPendente]
    );
    pessoaId = pesRes.rows[0]!.id;

    initialHash = await bcrypt.hash('SenhaInicialTemp@1', 10);
    const usrRes = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, precisa_trocar_senha, primeiro_acesso_concluido)
       VALUES ($1, $2, $3, TRUE, TRUE, FALSE) RETURNING id`,
      [pessoaId, emailPendente, initialHash]
    );
    usuarioId = usrRes.rows[0]!.id;

    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo)
       SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = 'MEMBRO'`,
      [usuarioId, igrejaId]
    );
    await pool.query(
      `INSERT INTO celula_membros (igreja_id, celula_id, pessoa_id, funcao, ativo)
       VALUES ($1, $2, $3, 'MEMBRO', TRUE)`,
      [igrejaId, celulaId, pessoaId]
    );
  });

  beforeEach(() => {
    resetFirstAccessRateLimit();
    resetForgotPasswordRateLimit();
    resetEmailServiceForTests();
  });

  afterAll(async () => {
    resetFirstAccessRateLimit();
    resetForgotPasswordRateLimit();
    resetEmailServiceForTests();
    await pool.query(`DELETE FROM audit_logs WHERE usuario_id = $1 OR entidade_id = $1`, [usuarioId]);
    await pool.query(`DELETE FROM celula_membros WHERE pessoa_id = $1`, [pessoaId]);
    await pool.query(`DELETE FROM usuario_papeis WHERE usuario_id = $1`, [usuarioId]);
    await pool.query(`DELETE FROM usuarios WHERE id = $1`, [usuarioId]);
    await pool.query(`DELETE FROM pessoas WHERE id = $1`, [pessoaId]);
    await pool.query(`DELETE FROM celulas WHERE id = $1`, [celulaId]);
  });

  it('resolveGroupSlug mapeia os 6 grupos + fallback Equipe e generateFirstAccessPassword segue <Slug><Light|House><2 dígitos>', () => {
    expect(resolveGroupSlug('Amplie I')).toBe('Amplie1');
    expect(resolveGroupSlug('  amplie ii ')).toBe('Amplie2');
    expect(resolveGroupSlug('Connect I')).toBe('Connect1');
    expect(resolveGroupSlug('CONNECT II')).toBe('Connect2');
    expect(resolveGroupSlug('Connect III')).toBe('Connect3');
    expect(resolveGroupSlug('Only Way')).toBe('OnlyWay');
    expect(resolveGroupSlug(null)).toBe('Equipe');
    expect(resolveGroupSlug('')).toBe('Equipe');
    expect(resolveGroupSlug('Outro Grupo Qualquer')).toBe('Equipe');

    expect(generateFirstAccessPassword('Amplie I')).toMatch(/^Amplie1(Light|House)\d{2}$/);
    expect(generateFirstAccessPassword('Only Way')).toMatch(/^OnlyWay(Light|House)\d{2}$/);
    expect(generateFirstAccessPassword(undefined)).toMatch(/^Equipe(Light|House)\d{2}$/);
  });

  it('executa fluxo completo: anti-enumeração, limpeza em falha do Resend, token de primeiro acesso, manifesto sem flag global, conclusão, bloqueio pós-conclusão, forgot-password e rate limit', async () => {
    const sendFirstAccessMock = vi.fn();
    const sendTempMock = vi.fn();

    setEmailServiceForTests({
      sendTemporaryPasswordEmail: sendTempMock,
      sendFirstAccessPasswordEmail: sendFirstAccessMock,
      sendFirstAccessTokenEmail: sendFirstAccessMock,
    });

    // 1. E-mail inexistente -> 200 genérico sem disparo
    const unknownRes = await request(app)
      .post('/api/v1/auth/first-access')
      .send({ email: 'nao.existe.primeiro.acesso@teste.org' });
    expect(unknownRes.status).toBe(200);
    expect(unknownRes.body.success).toBe(true);
    expect(sendFirstAccessMock).not.toHaveBeenCalled();

    // 2. Falha no Resend -> 500 + preserva senha_hash original e remove token não enviado
    setEmailServiceForTests({
      sendTemporaryPasswordEmail: sendTempMock,
      sendFirstAccessTokenEmail: vi.fn().mockRejectedValue(new Error('Resend down')),
    });
    const failRes = await request(app)
      .post('/api/v1/auth/first-access')
      .send({ email: emailPendente });
    expect(failRes.status).toBe(500);

    const dbAfterRollback = await pool.query<{ senha_hash: string }>(
      `SELECT senha_hash FROM usuarios WHERE id = $1`,
      [usuarioId]
    );
    expect(dbAfterRollback.rows[0]!.senha_hash).toBe(initialHash);

    const tokensAfterFail = await pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM usuario_tokens_acesso WHERE usuario_id = $1`,
      [usuarioId]
    );
    expect(Number(tokensAfterFail.rows[0]!.total)).toBe(0);

    // 3. Solicitação válida para conta pendente gera token de uso único sem sobrescrever senha prévia
    let capturedAccessToken = '';
    setEmailServiceForTests({
      sendTemporaryPasswordEmail: sendTempMock,
      sendFirstAccessTokenEmail: vi.fn().mockImplementation(async ({ accessToken }) => {
        capturedAccessToken = accessToken;
        return { id: 'msg-first-access' };
      }),
    });

    const okRes = await request(app)
      .post('/api/v1/auth/first-access')
      .send({ email: emailPendente });
    expect(okRes.status).toBe(200);
    expect(okRes.body.message).toBe(unknownRes.body.message);
    expect(capturedAccessToken.length).toBeGreaterThanOrEqual(20);

    // Token e senha nunca podem estar em texto puro em usuarios ou audit_logs
    const userRow = await pool.query<{ senha_hash: string }>(
      `SELECT senha_hash FROM usuarios WHERE id = $1`,
      [usuarioId]
    );
    expect(userRow.rows[0]!.senha_hash).toBe(initialHash);

    const auditRes = await pool.query<{ dados_novos: unknown }>(
      `SELECT dados_novos FROM audit_logs WHERE entidade_id = $1 AND acao = 'FIRST_ACCESS_REQUESTED'`,
      [usuarioId]
    );
    expect(auditRes.rowCount).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(auditRes.rows[0]!.dados_novos)).not.toContain(capturedAccessToken);

    // 4. Manifesto público retorna Cache-Control: no-store e NÃO expõe has_pending_first_access (SEC-22)
    const manifestRes = await request(app).get('/api/v1/public/manifest');
    expect(manifestRes.status).toBe(200);
    expect(manifestRes.headers['cache-control']).toContain('no-store');
    expect(manifestRes.body.has_pending_first_access).toBeUndefined();

    // 5. Conclusão via token em POST /api/v1/auth/reset-password
    const resetRes = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({
        token: capturedAccessToken,
        newPassword: 'MinhaNovaSenha@2026',
        confirmNewPassword: 'MinhaNovaSenha@2026',
      });
    expect(resetRes.status).toBe(200);

    const afterComplete = await pool.query<{
      primeiro_acesso_concluido: boolean;
      primeiro_acesso_concluido_em: string | null;
      precisa_trocar_senha: boolean;
      senha_hash: string;
    }>(
      `SELECT primeiro_acesso_concluido, primeiro_acesso_concluido_em::text, precisa_trocar_senha, senha_hash FROM usuarios WHERE id = $1`,
      [usuarioId]
    );
    expect(afterComplete.rows[0]!.primeiro_acesso_concluido).toBe(true);
    expect(afterComplete.rows[0]!.primeiro_acesso_concluido_em).toBeTruthy();
    expect(afterComplete.rows[0]!.precisa_trocar_senha).toBe(false);
    const hashAfterComplete = afterComplete.rows[0]!.senha_hash;

    // 6. Novo uso de /first-access após conclusão é recusado silenciosamente (200 genérico, sem e-mail nem troca)
    const sendAfterComplete = vi.fn();
    setEmailServiceForTests({
      sendTemporaryPasswordEmail: sendTempMock,
      sendFirstAccessTokenEmail: sendAfterComplete,
    });
    const blockedRes = await request(app)
      .post('/api/v1/auth/first-access')
      .send({ email: emailPendente });
    expect(blockedRes.status).toBe(200);
    expect(blockedRes.body.message).toBe(unknownRes.body.message);
    expect(sendAfterComplete).not.toHaveBeenCalled();

    const hashCheck = await pool.query<{ senha_hash: string }>(
      `SELECT senha_hash FROM usuarios WHERE id = $1`,
      [usuarioId]
    );
    expect(hashCheck.rows[0]!.senha_hash).toBe(hashAfterComplete);

    // 7. Integridade do fluxo "Esqueci minha senha" após primeiro acesso concluído
    let capturedForgotToken = '';
    setEmailServiceForTests({
      sendTemporaryPasswordEmail: sendTempMock,
      sendPasswordResetTokenEmail: vi.fn().mockImplementation(async ({ resetToken }) => {
        capturedForgotToken = resetToken;
        return { id: 'msg-forgot' };
      }),
      sendFirstAccessTokenEmail: sendAfterComplete,
    });
    const forgotRes = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: emailPendente });
    expect(forgotRes.status).toBe(200);
    expect(capturedForgotToken.length).toBeGreaterThanOrEqual(20);
    expect(sendAfterComplete).not.toHaveBeenCalled();

    const stillConcluido = await pool.query<{ primeiro_acesso_concluido: boolean }>(
      `SELECT primeiro_acesso_concluido FROM usuarios WHERE id = $1`,
      [usuarioId]
    );
    expect(stillConcluido.rows[0]!.primeiro_acesso_concluido).toBe(true);

    // 8. Rate limit 429 isolado em /first-access
    resetFirstAccessRateLimit();
    const limit = env.FORGOT_PASSWORD_RATE_LIMIT_MAX;
    for (let i = 0; i < limit; i++) {
      const r = await request(app)
        .post('/api/v1/auth/first-access')
        .send({ email: `rate.${ts}@teste.org` });
      expect(r.status).toBe(200);
    }
    const rateRes = await request(app)
      .post('/api/v1/auth/first-access')
      .send({ email: `rate.${ts}@teste.org` });
    expect(rateRes.status).toBe(429);
    expect(rateRes.body.error?.code).toBe('RATE_LIMIT_EXCEEDED');
  });
});
