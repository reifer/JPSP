import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';
import { clearPwaIconCache } from '../../src/modules/core/core.service';
import { resetPwaIconRateLimit } from '../../src/modules/core/pwa-icon-rate-limit';

describe('PR-13 [P2] — .ics CRLF/Filtro Público, Stealth Gate Runtime, CORS Estrito, Branding Público e Ícone PWA Cache/Rate-Limit', () => {
  const ts = Date.now();
  let igrejaId = '';
  let presbiterioId = '';
  let celulaId = '';
  let originalStealth: string | undefined;
  let originalIconMax: string | undefined;
  let originalLogoUrl: string | null = null;
  const createdAtividadeIds: string[] = [];
  const createdEventoIds: string[] = [];

  beforeAll(async () => {
    originalStealth = process.env.STEALTH_GATE_ENABLED;
    originalIconMax = process.env.PWA_ICON_RATE_LIMIT_MAX;
    clearPwaIconCache();
    resetPwaIconRateLimit();

    const igRes = await pool.query<{ id: string; presbiterio_id: string }>(
      `SELECT id, presbiterio_id FROM igrejas_locais WHERE slug = 'igreja-01' LIMIT 1`
    );
    igrejaId = igRes.rows[0]!.id;
    presbiterioId = igRes.rows[0]!.presbiterio_id;

    const celRes = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome) VALUES ($1, $2) RETURNING id`,
      [igrejaId, `Celula Privada PR13 ${ts}`]
    );
    celulaId = celRes.rows[0]!.id;

    const presbRes = await pool.query<{ logo_url: string | null }>(
      `SELECT logo_url FROM presbiterios WHERE id = $1`,
      [presbiterioId]
    );
    originalLogoUrl = presbRes.rows[0]?.logo_url ?? null;
  });

  afterAll(async () => {
    if (originalStealth === undefined) {
      delete process.env.STEALTH_GATE_ENABLED;
    } else {
      process.env.STEALTH_GATE_ENABLED = originalStealth;
    }
    if (originalIconMax === undefined) {
      delete process.env.PWA_ICON_RATE_LIMIT_MAX;
    } else {
      process.env.PWA_ICON_RATE_LIMIT_MAX = originalIconMax;
    }
    await pool.query(`UPDATE presbiterios SET logo_url = $1 WHERE id = $2`, [
      originalLogoUrl,
      presbiterioId,
    ]);
    if (createdAtividadeIds.length > 0) {
      await pool.query(`DELETE FROM agenda_atividades WHERE id = ANY($1::uuid[])`, [
        createdAtividadeIds,
      ]);
    }
    if (createdEventoIds.length > 0) {
      await pool.query(`DELETE FROM agenda_eventos WHERE id = ANY($1::uuid[])`, [
        createdEventoIds,
      ]);
    }
    if (celulaId) {
      await pool.query(`DELETE FROM celulas WHERE id = $1`, [celulaId]);
    }
    await pool.query(`DELETE FROM auth_rate_limits WHERE escopo LIKE 'pwa_icon:%'`);
    clearPwaIconCache();
    resetPwaIconRateLimit();
    await pool.end();
  });

  it('SEC-21: escapa CRLF/especiais no .ics, exclui atividades de célula e eventos RASCUNHO, e suporta presbiterio', async () => {
    const inicio = new Date(Date.now() + 86400_000).toISOString();
    const fim = new Date(Date.now() + 90000_000).toISOString();

    const ativPublica = await pool.query<{ id: string }>(
      `INSERT INTO agenda_atividades (escopo, igreja_id, titulo, local, inicio_em, fim_em)
       VALUES ('LOCAL', $1, $2, $3, $4::timestamptz, $5::timestamptz)
       RETURNING id`,
      [
        igrejaId,
        'Culto Jovem, Especial;\r\nATTENDEE:mailto:attacker@evil.com',
        'Templo Principal\\Anexo\nSala 2',
        inicio,
        fim,
      ]
    );
    createdAtividadeIds.push(ativPublica.rows[0]!.id);

    const ativPrivada = await pool.query<{ id: string }>(
      `INSERT INTO agenda_atividades (escopo, igreja_id, celula_id, titulo, inicio_em, fim_em)
       VALUES ('LOCAL', $1, $2, $3, $4::timestamptz, $5::timestamptz)
       RETURNING id`,
      [igrejaId, celulaId, `Reunião Secreta Grupo ${ts}`, inicio, fim]
    );
    createdAtividadeIds.push(ativPrivada.rows[0]!.id);

    const ativPresb = await pool.query<{ id: string }>(
      `INSERT INTO agenda_atividades (escopo, presbiterio_id, igreja_id, titulo, inicio_em, fim_em)
       VALUES ('PRESBITERIO', $1, NULL, $2, $3::timestamptz, $4::timestamptz)
       RETURNING id`,
      [presbiterioId, `Congresso Presbiterial ${ts}`, inicio, fim]
    );
    createdAtividadeIds.push(ativPresb.rows[0]!.id);

    const evRascunho = await pool.query<{ id: string }>(
      `INSERT INTO agenda_eventos (escopo, igreja_id, titulo, inicio_em, status)
       VALUES ('LOCAL', $1, $2, $3::timestamptz, 'RASCUNHO')
       RETURNING id`,
      [igrejaId, `Evento Rascunho ${ts}`, inicio]
    );
    createdEventoIds.push(evRascunho.rows[0]!.id);

    const evPublicado = await pool.query<{ id: string }>(
      `INSERT INTO agenda_eventos (escopo, igreja_id, titulo, inicio_em, status)
       VALUES ('LOCAL', $1, $2, $3::timestamptz, 'PUBLICADO')
       RETURNING id`,
      [igrejaId, `Evento Publicado ${ts}`, inicio]
    );
    createdEventoIds.push(evPublicado.rows[0]!.id);

    const resIgreja = await request(app).get('/api/v1/public/igreja-01/agenda.ics');
    expect(resIgreja.status).toBe(200);
    expect(resIgreja.text).toContain(
      'SUMMARY:Culto Jovem\\, Especial\\;\\nATTENDEE:mailto:attacker@evil.com'
    );
    expect(resIgreja.text).toContain('LOCATION:Templo Principal\\\\Anexo\\nSala 2');
    // Nenhuma linha deve começar com propriedade injetada ATTENDEE:
    const lines = resIgreja.text.split('\r\n');
    expect(lines.some((l) => l.startsWith('ATTENDEE:'))).toBe(false);
    expect(resIgreja.text).not.toContain(`Reunião Secreta Grupo ${ts}`);
    expect(resIgreja.text).not.toContain(`Evento Rascunho ${ts}`);
    expect(resIgreja.text).toContain(`Evento Publicado ${ts}`);
    expect(resIgreja.text).toContain(`Congresso Presbiterial ${ts}`);

    const resPresb = await request(app).get('/api/v1/public/presbiterio/agenda.ics');
    expect(resPresb.status).toBe(200);
    expect(resPresb.text).toContain(`Congresso Presbiterial ${ts}`);
    expect(resPresb.text).not.toContain(`Evento Publicado ${ts}`);
    expect(resPresb.text).not.toContain(`Reunião Secreta Grupo ${ts}`);
  });

  it('SEC-10: Stealth Gate runtime emite X-Robots-Tag e /robots.txt restritivo quando STEALTH_GATE_ENABLED=true', async () => {
    process.env.STEALTH_GATE_ENABLED = 'false';
    const offHealth = await request(app).get('/api/v1/health');
    expect(offHealth.headers['x-robots-tag']).toBeUndefined();
    const offRobots = await request(app).get('/robots.txt');
    expect(offRobots.status).toBe(200);
    expect(offRobots.text).toBe('User-agent: *\nDisallow: /api/\n');

    process.env.STEALTH_GATE_ENABLED = 'true';
    const onHealth = await request(app).get('/api/v1/health');
    expect(onHealth.headers['x-robots-tag']).toBe('noindex, nofollow');

    const onManifest = await request(app).get('/api/v1/public/manifest');
    expect(onManifest.status).toBe(200);
    expect(onManifest.headers['x-robots-tag']).toBe('noindex, nofollow');
    expect(onManifest.body.stealth_gate_enabled).toBe(true);

    const onRobots = await request(app).get('/robots.txt');
    expect(onRobots.status).toBe(200);
    expect(onRobots.headers['x-robots-tag']).toBe('noindex, nofollow');
    expect(onRobots.text).toBe('User-agent: *\nDisallow: /\n');
  });

  it('SEC-16: CORS rejeita origem não permitida com 403 mesmo fora de NODE_ENV=production', async () => {
    expect(process.env.NODE_ENV).toBe('test');

    const blocked = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'https://evil.attacker.example');
    expect(blocked.status).toBe(403);
    expect(blocked.body.error).toBe('CORS_FORBIDDEN');

    const allowed = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'http://localhost:5173');
    expect(allowed.status).toBe(200);
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');
  });

  it('UX-07 & SEC-23: branding público por slug e rate-limit/cache em /public/icone-pwa/:variante', async () => {
    const brandingRes = await request(app).get('/api/v1/public/igrejas/igreja-01/branding');
    expect(brandingRes.status).toBe(200);
    expect(brandingRes.body.data.slug).toBe('igreja-01');
    expect(brandingRes.body.data.nome_igreja).toBeTruthy();
    expect(brandingRes.body.data.nome_juventude).toBeTruthy();

    const notFoundBranding = await request(app).get('/api/v1/public/igrejas/igreja-inexistente-999/branding');
    expect(notFoundBranding.status).toBe(404);

    process.env.PWA_ICON_RATE_LIMIT_MAX = '3';
    resetPwaIconRateLimit();

    const r1 = await request(app).get('/api/v1/public/icone-pwa/180');
    const r2 = await request(app).get('/api/v1/public/icone-pwa/180');
    const r3 = await request(app).get('/api/v1/public/icone-pwa/180');
    expect([200, 302]).toContain(r1.status);
    expect([200, 302]).toContain(r2.status);
    expect([200, 302]).toContain(r3.status);

    const r4 = await request(app).get('/api/v1/public/icone-pwa/180');
    expect(r4.status).toBe(429);
    expect(r4.body.error).toBe('RATE_LIMIT_EXCEEDED');
  });
});
