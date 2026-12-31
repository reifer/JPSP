import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';
import { resetLoginRateLimit } from '../../src/modules/auth/login-rate-limit';
import {
  cleanupOrphanUploads,
  getUploadsRootDir,
} from '../../src/modules/uploads/uploads.routes';

const VALID_PNG_1X1_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

describe('PR-11 [P2] — Hardening de Uploads, RBAC, SVG seguro/rasterizado, limite JSON e órfãos', () => {
  const ts = Date.now();
  let igrejaId = '';
  let presbiterioId = '';
  let celulaId = '';
  let adminGlobalToken = '';
  let adminLocalToken = '';
  let liderToken = '';
  let membroToken = '';
  const createdPessoaIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdCelulaIds: string[] = [];
  const uploadedUrls: string[] = [];
  const extraDiskFiles: string[] = [];

  async function createUserAndLogin(opts: {
    email: string;
    nome: string;
    papel: 'ADMIN_GLOBAL' | 'ADMIN_LOCAL' | 'LIDER_CELULA' | 'MEMBRO';
    celulaId?: string | null;
  }) {
    const senhaHash = await bcrypt.hash('Pr11@123456', 10);
    const pRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, status, lgpd_consent)
       VALUES ($1, $2, $3, 'ATIVO', TRUE) RETURNING id`,
      [igrejaId, opts.nome, opts.email]
    );
    const pessoaId = pRes.rows[0]!.id;
    createdPessoaIds.push(pessoaId);

    const uRes = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, precisa_trocar_senha, primeiro_acesso_concluido)
       VALUES ($1, $2, $3, TRUE, FALSE, TRUE) RETURNING id`,
      [pessoaId, opts.email, senhaHash]
    );
    const usuarioId = uRes.rows[0]!.id;
    createdUserIds.push(usuarioId);

    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, presbiterio_id, igreja_id, celula_id, ativo)
       SELECT $1, id, $2, $3, $4, TRUE FROM papeis WHERE codigo = $5`,
      [
        usuarioId,
        opts.papel === 'ADMIN_GLOBAL' ? presbiterioId : null,
        opts.papel === 'ADMIN_GLOBAL' ? null : igrejaId,
        opts.papel === 'LIDER_CELULA' ? (opts.celulaId ?? null) : null,
        opts.papel,
      ]
    );

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email_login: opts.email, senha: 'Pr11@123456' });
    expect(loginRes.status).toBe(200);
    return { token: loginRes.body.access_token as string, pessoaId, usuarioId };
  }

  beforeAll(async () => {
    resetLoginRateLimit();
    const igRes = await pool.query<{ id: string; presbiterio_id: string }>(
      `SELECT id, presbiterio_id FROM igrejas_locais WHERE slug = 'igreja-01' LIMIT 1`
    );
    igrejaId = igRes.rows[0]!.id;
    presbiterioId = igRes.rows[0]!.presbiterio_id;

    const celRes = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome, dia_semana, perfil_genero)
       VALUES ($1, $2, 'QUARTA', 'AMBOS') RETURNING id`,
      [igrejaId, `Grupo PR11 ${ts}`]
    );
    celulaId = celRes.rows[0]!.id;
    createdCelulaIds.push(celulaId);

    const g = await createUserAndLogin({
      email: `pr11.global.${ts}@teste.org`,
      nome: 'Admin Global PR11',
      papel: 'ADMIN_GLOBAL',
    });
    adminGlobalToken = g.token;

    const a = await createUserAndLogin({
      email: `pr11.local.${ts}@teste.org`,
      nome: 'Admin Local PR11',
      papel: 'ADMIN_LOCAL',
    });
    adminLocalToken = a.token;

    const l = await createUserAndLogin({
      email: `pr11.lider.${ts}@teste.org`,
      nome: 'Lider PR11',
      papel: 'LIDER_CELULA',
      celulaId,
    });
    liderToken = l.token;

    const m = await createUserAndLogin({
      email: `pr11.membro.${ts}@teste.org`,
      nome: 'Membro PR11',
      papel: 'MEMBRO',
    });
    membroToken = m.token;
  });

  afterAll(async () => {
    for (const url of uploadedUrls) {
      const fullPath = path.join(getUploadsRootDir(), url.replace(/^\/uploads\//, ''));
      if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
    }
    for (const fullPath of extraDiskFiles) {
      if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
    }
    if (createdCelulaIds.length > 0) {
      await pool.query(`DELETE FROM celulas WHERE id = ANY($1::uuid[])`, [createdCelulaIds]);
    }
    if (createdUserIds.length > 0) {
      await pool.query(`DELETE FROM audit_logs WHERE usuario_id = ANY($1::uuid[])`, [createdUserIds]);
      await pool.query(`DELETE FROM usuario_papeis WHERE usuario_id = ANY($1::uuid[])`, [createdUserIds]);
      await pool.query(`DELETE FROM usuarios WHERE id = ANY($1::uuid[])`, [createdUserIds]);
    }
    if (createdPessoaIds.length > 0) {
      await pool.query(`DELETE FROM pessoas WHERE id = ANY($1::uuid[])`, [createdPessoaIds]);
    }
  });

  it('SEC-09: restringe upload de logos a ADMIN_* e grupos a ADMIN_* ou LIDER_CELULA com grupo', async () => {
    const pngDataUrl = `data:image/png;base64,${VALID_PNG_1X1_BASE64}`;

    // MEMBRO não pode enviar logos nem grupos, mas pode enviar avatars
    const membroLogo = await request(app)
      .post('/api/v1/uploads/imagem')
      .set('Authorization', `Bearer ${membroToken}`)
      .send({ dataUrl: pngDataUrl, categoria: 'logos' });
    expect(membroLogo.status).toBe(403);
    expect(membroLogo.body.error).toBe('FORBIDDEN_ROLE');

    const membroGrupo = await request(app)
      .post('/api/v1/uploads/imagem')
      .set('Authorization', `Bearer ${membroToken}`)
      .send({ dataUrl: pngDataUrl, categoria: 'grupos' });
    expect(membroGrupo.status).toBe(403);
    expect(membroGrupo.body.error).toBe('FORBIDDEN_ROLE');

    const membroAvatar = await request(app)
      .post('/api/v1/uploads/imagem')
      .set('Authorization', `Bearer ${membroToken}`)
      .send({ dataUrl: pngDataUrl, categoria: 'avatars' });
    expect(membroAvatar.status).toBe(201);
    uploadedUrls.push(membroAvatar.body.data.url as string);

    // LIDER_CELULA não pode enviar logos, mas pode enviar grupos
    const liderLogo = await request(app)
      .post('/api/v1/uploads/imagem')
      .set('Authorization', `Bearer ${liderToken}`)
      .send({ dataUrl: pngDataUrl, categoria: 'logos' });
    expect(liderLogo.status).toBe(403);
    expect(liderLogo.body.error).toBe('FORBIDDEN_ROLE');

    const liderGrupo = await request(app)
      .post('/api/v1/uploads/imagem')
      .set('Authorization', `Bearer ${liderToken}`)
      .send({ dataUrl: pngDataUrl, categoria: 'grupos' });
    expect(liderGrupo.status).toBe(201);
    uploadedUrls.push(liderGrupo.body.data.url as string);

    // ADMIN_LOCAL pode enviar logos
    const adminLogo = await request(app)
      .post('/api/v1/uploads/imagem')
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .send({ dataUrl: pngDataUrl, categoria: 'logos' });
    expect(adminLogo.status).toBe(201);
    uploadedUrls.push(adminLogo.body.data.url as string);
  });

  it('SEC-09: bloqueia SVGs maliciosos (inclusive ofuscados por entidades HTML) e rasteriza SVG válido para PNG', async () => {
    const maliciousSvgs = [
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><rect width="10" height="10"/></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><body><script>alert(1)</script></body></foreignObject></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><use href="https://evil.example/x.svg#a"/></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><a href="&#x6a;avascript:alert(1)"><rect width="10" height="10"/></a></svg>',
      '<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg xmlns="http://www.w3.org/2000/svg"><text>&xxe;</text></svg>',
    ];

    for (const svg of maliciousSvgs) {
      const res = await request(app)
        .post('/api/v1/uploads/imagem')
        .set('Authorization', `Bearer ${adminLocalToken}`)
        .send({
          dataUrl: `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`,
          categoria: 'logos',
        });
      expect(res.status).toBe(400);
      expect(res.body.error).toBe('INVALID_IMAGE_FORMAT');
    }

    const safeSvg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" fill="#1E3A8A"/></svg>';
    const okRes = await request(app)
      .post('/api/v1/uploads/imagem')
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .send({
        dataUrl: `data:image/svg+xml;base64,${Buffer.from(safeSvg, 'utf8').toString('base64')}`,
        categoria: 'logos',
      });
    expect(okRes.status).toBe(201);
    expect(okRes.body.data.mimeType).toBe('image/png');
    expect(okRes.body.data.url).toMatch(/^\/uploads\/logos\/.+\.png$/);
    uploadedUrls.push(okRes.body.data.url as string);

    const staticRes = await request(app).get(okRes.body.data.url as string);
    expect(staticRes.status).toBe(200);
    expect(staticRes.headers['x-content-type-options']).toBe('nosniff');
    expect(staticRes.headers['content-security-policy']).toContain('sandbox');
  });

  it('API-11: POST /api/v1/presbiterio/branding/logo aceita logo > 1.5 MB sem estourar parser global de 2mb', async () => {
    const bigPng = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(1.8 * 1024 * 1024),
    ]);
    const beforePresb = await pool.query<{ logo_url: string | null }>(
      `SELECT logo_url FROM presbiterios WHERE id = $1`,
      [presbiterioId]
    );
    const prevLogo = beforePresb.rows[0]?.logo_url ?? null;

    const res = await request(app)
      .post('/api/v1/presbiterio/branding/logo')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .send({ dataUrl: `data:image/png;base64,${bigPng.toString('base64')}` });

    expect(res.status).toBe(200);
    const newLogoUrl = res.body.data.logo_url as string;
    expect(newLogoUrl).toMatch(/^\/uploads\/logos\/.+\.png$/);
    uploadedUrls.push(newLogoUrl);

    // Restaura logo anterior do presbitério para não sujar estado
    await pool.query(`UPDATE presbiterios SET logo_url = $1 WHERE id = $2`, [
      prevLogo,
      presbiterioId,
    ]);
  });

  it('API-19: cleanupOrphanUploads remove apenas arquivos não referenciados com mais de 24h', async () => {
    const logosDir = path.join(getUploadsRootDir(), 'logos');
    await fs.promises.mkdir(logosDir, { recursive: true });

    const orphanOldName = `orphan-old-${ts}.png`;
    const orphanOldPath = path.join(logosDir, orphanOldName);
    await fs.promises.writeFile(orphanOldPath, Buffer.from(VALID_PNG_1X1_BASE64, 'base64'));
    const twoDaysAgo = new Date(Date.now() - 48 * 60 * 60 * 1000);
    await fs.promises.utimes(orphanOldPath, twoDaysAgo, twoDaysAgo);
    extraDiskFiles.push(orphanOldPath);

    const orphanFreshName = `orphan-fresh-${ts}.png`;
    const orphanFreshPath = path.join(logosDir, orphanFreshName);
    await fs.promises.writeFile(orphanFreshPath, Buffer.from(VALID_PNG_1X1_BASE64, 'base64'));
    extraDiskFiles.push(orphanFreshPath);

    const result = await cleanupOrphanUploads(24 * 60 * 60 * 1000);
    expect(result.deleted).toBeGreaterThanOrEqual(1);
    expect(fs.existsSync(orphanOldPath)).toBe(false);
    expect(fs.existsSync(orphanFreshPath)).toBe(true);
  });
});
