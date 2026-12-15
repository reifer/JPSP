import request from 'supertest';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';
import { env } from '../../src/config/env';

describe('Stealth Gate Middleware (DEV / HOM)', () => {
  afterEach(() => {
    env.STEALTH_GATE_ENABLED = false;
  });

  afterAll(async () => {
    await pool.end();
  });

  it('bloqueia /api/v1/public/*, mascara /health e mantém /auth/login funcional quando STEALTH_GATE_ENABLED=true', async () => {
    env.STEALTH_GATE_ENABLED = true;

    const publicRes = await request(app).get('/api/v1/public/igrejas/qualquer-slug');
    expect(publicRes.status).toBe(404);
    expect(publicRes.body).toEqual({ message: 'Not Found' });
    expect(publicRes.headers['x-robots-tag']).toBe('noindex, nofollow');

    const healthRes = await request(app).get('/api/v1/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.service).toBe('lighthouse-api');
    expect(healthRes.headers['x-robots-tag']).toBe('noindex, nofollow');

    const invalidLogin = await request(app).post('/api/v1/auth/login').send({
      email_login: 'admin@jovenspsp.org.br',
      senha: 'SenhaIncorreta123!',
    });
    expect(invalidLogin.status).toBe(401);

    const validLogin = await request(app).post('/api/v1/auth/login').send({
      email_login: 'admin@jovenspsp.org.br',
      senha: 'Admin@JPSP2026',
    });
    expect(validLogin.status).toBe(200);
    expect(typeof validLogin.body.access_token).toBe('string');
    expect(Array.isArray(validLogin.body.contextos_disponiveis)).toBe(true);

    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${validLogin.body.access_token}`)
      .set('X-Context-Modo', 'PRESBITERIO');
    expect(meRes.status).toBe(200);
    expect(meRes.body.contexto_ativo.modo).toBe('PRESBITERIO');
  });

  it('restaura o comportamento padrão quando STEALTH_GATE_ENABLED=false', async () => {
    env.STEALTH_GATE_ENABLED = false;

    const healthRes = await request(app).get('/api/v1/health');
    expect(healthRes.status).toBe(200);
    expect(healthRes.body.service).toBe('lighthouse-sistema-gestao-ministerial-api');
    expect(healthRes.headers['x-robots-tag']).toBeUndefined();
  });
});
