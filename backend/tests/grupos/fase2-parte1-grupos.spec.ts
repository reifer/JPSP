import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';
import { getUploadsRootDir } from '../../src/modules/uploads/uploads.routes';

const VALID_PNG_1X1_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

describe('Fase 2 — Parte 1: Modelagem de Grupos, Categorias de Grupos e Upload "grupos"', () => {
  let igreja1Id: string;
  let adminLocal1Token: string;

  const createdUserIds: string[] = [];
  const createdPessoaIds: string[] = [];
  const createdCelulaIds: string[] = [];
  const createdCategoriaIds: string[] = [];
  const uploadedFiles: string[] = [];

  beforeAll(async () => {
    const igRes = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE slug = 'igreja-01' LIMIT 1`
    );
    igreja1Id = igRes.rows[0]!.id;

    const senhaHash = await bcrypt.hash('F2P1Teste@123', 10);
    const email = `f2p1.local.${Date.now()}@jovenspsp.org.br`;

    const pRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES ($1, 'Admin Local F2P1', $2, 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
      [igreja1Id, email]
    );
    createdPessoaIds.push(pRes.rows[0]!.id);

    const uRes = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, precisa_trocar_senha)
       VALUES ($1, $2, $3, TRUE, FALSE) RETURNING id`,
      [pRes.rows[0]!.id, email, senhaHash]
    );
    createdUserIds.push(uRes.rows[0]!.id);

    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo)
       SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = 'ADMIN_LOCAL'`,
      [uRes.rows[0]!.id, igreja1Id]
    );

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email_login: email,
      senha: 'F2P1Teste@123',
    });
    expect(loginRes.status).toBe(200);
    adminLocal1Token = loginRes.body.access_token as string;
  });

  afterAll(async () => {
    for (const relUrl of uploadedFiles) {
      const fullPath = path.join(getUploadsRootDir(), relUrl.replace(/^\/uploads\//, ''));
      if (fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
      }
    }
    if (createdCelulaIds.length > 0) {
      await pool.query(`DELETE FROM celula_categoria_vinculos WHERE celula_id = ANY($1::uuid[])`, [
        createdCelulaIds,
      ]);
      await pool.query(`DELETE FROM celulas WHERE id = ANY($1::uuid[])`, [createdCelulaIds]);
    }
    if (createdCategoriaIds.length > 0) {
      await pool.query(`DELETE FROM celula_categorias WHERE id = ANY($1::uuid[])`, [
        createdCategoriaIds,
      ]);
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

  it('upload categoria "grupos", criação/edição de grupo com capa_url/avatar_url/descricao/categorias e exclusão segura de categoria', async () => {
    const upRes = await request(app)
      .post('/api/v1/uploads/imagem')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({
        dataUrl: `data:image/png;base64,${VALID_PNG_1X1_BASE64}`,
        categoria: 'grupos',
      });
    expect(upRes.status).toBe(201);
    const capaUrl = upRes.body.data.url as string;
    expect(capaUrl).toMatch(/^\/uploads\/grupos\/.+\.png$/);
    uploadedFiles.push(capaUrl);

    const ts = Date.now();
    const catRes = await request(app)
      .post('/api/v1/celula-categorias')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id)
      .send({ nome: `Universitários ${ts}`, descricao: 'Jovens da faculdade' });
    expect(catRes.status).toBe(201);
    expect(Number(catRes.body.data.codigo)).toBeGreaterThan(0);
    const catId = catRes.body.data.id as string;
    createdCategoriaIds.push(catId);

    // Duplicidade no escopo -> 409 CATEGORY_ALREADY_EXISTS
    const dupCat = await request(app)
      .post('/api/v1/celula-categorias')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id)
      .send({ nome: `  UNIVERSITÁRIOS ${ts} ` });
    expect(dupCat.status).toBe(409);
    expect(dupCat.body.error).toBe('CATEGORY_ALREADY_EXISTS');

    // Criar grupo com capa_url, avatar_url, descricao e categoria_ids
    const celRes = await request(app)
      .post('/api/v1/celulas')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id)
      .send({
        nome: `Grupo F2P1 ${ts}`,
        descricao: 'Grupo focado em universitários',
        capa_url: capaUrl,
        avatar_url: capaUrl,
        dia_semana: 'QUINTA',
        turno: 'NOITE',
        perfil_genero: 'AMBOS',
        categoria_ids: [catId],
      });
    expect(celRes.status).toBe(201);
    expect(Number(celRes.body.data.codigo)).toBeGreaterThan(0);
    expect(celRes.body.data.capa_url).toBe(capaUrl);
    expect(celRes.body.data.avatar_url).toBe(capaUrl);
    expect(celRes.body.data.descricao).toBe('Grupo focado em universitários');
    const celId = celRes.body.data.id as string;
    createdCelulaIds.push(celId);

    // Detalhe retorna categorias e categoria_ids
    const detailRes = await request(app)
      .get(`/api/v1/celulas/${celId}`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.categoria_ids).toContain(catId);

    // Listagem retorna categorias e lideres
    const listRes = await request(app)
      .get('/api/v1/celulas')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id);
    expect(listRes.status).toBe(200);
    const listed = (listRes.body.data as Array<{ id: string; categorias: Array<{ id: string }> }>).find(
      (c) => c.id === celId
    );
    expect(listed?.categorias.some((c) => c.id === catId)).toBe(true);

    // Exclusão de categoria em uso sem ?desvincular=true -> 409 CATEGORY_IN_USE
    const delBlocked = await request(app)
      .delete(`/api/v1/celula-categorias/${catId}`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id);
    expect(delBlocked.status).toBe(409);
    expect(delBlocked.body.error).toBe('CATEGORY_IN_USE');

    // Exclusão com ?desvincular=true -> 200
    const delOk = await request(app)
      .delete(`/api/v1/celula-categorias/${catId}?desvincular=true`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id);
    expect(delOk.status).toBe(200);
    expect(delOk.body.deleted).toBe(true);
    expect(delOk.body.desvinculados).toBe(1);
  });
});
