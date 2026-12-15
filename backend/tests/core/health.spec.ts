import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';

describe('GET /api/v1/health', () => {
  afterAll(async () => {
    await pool.end();
  });

  it('deve retornar 200 OK com database connected', async () => {
    const response = await request(app).get('/api/v1/health');

    expect(response.status).toBe(200);
    expect(response.body.status).toBe('ok');
    expect(response.body.service).toBe('lighthouse-sistema-gestao-ministerial-api');
    expect(response.body.database).toBe('connected');
    expect(typeof response.body.timestamp).toBe('string');
  });
});
