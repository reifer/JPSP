import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';

describe('Auth & Public Manifest Core', () => {
  afterAll(async () => {
    await pool.end();
  });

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
    expect(igrejasRes.body.data.length).toBeGreaterThanOrEqual(13);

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
