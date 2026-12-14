import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';

describe('Fase 1 — Parte 2: Categorias de Pessoas e Relacionamento N:N', () => {
  let igreja1Id: string;
  let adminLocal1Token: string;

  const createdUserIds: string[] = [];
  const createdPessoaIds: string[] = [];
  const createdCategoriaIds: string[] = [];

  beforeAll(async () => {
    const igRes = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE slug = 'igreja-01' LIMIT 1`
    );
    igreja1Id = igRes.rows[0]!.id;

    const senhaHash = await bcrypt.hash('F1P2Teste@123', 10);
    const email = `f1p2.local.${Date.now()}@jovenspsp.org.br`;

    const pRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES ($1, 'Admin Local F1P2', $2, 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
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
      senha: 'F1P2Teste@123',
    });
    expect(loginRes.status).toBe(200);
    adminLocal1Token = loginRes.body.access_token as string;
  });

  afterAll(async () => {
    if (createdCategoriaIds.length > 0) {
      await pool.query(`DELETE FROM pessoa_categoria_vinculos WHERE categoria_id = ANY($1::uuid[])`, [
        createdCategoriaIds,
      ]);
      await pool.query(`DELETE FROM pessoa_categorias WHERE id = ANY($1::uuid[])`, [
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

  it('CRUD de categorias com codigo, nome único por escopo (409), contagem total_pessoas, N:N com Pessoa e exclusão segura (409 vs ?desvincular=true)', async () => {
    const ts = Date.now();
    const nomeCatA = `Intercessão ${ts}`;
    const nomeCatB = `Louvor ${ts}`;

    const catARes = await request(app)
      .post('/api/v1/pessoas/categorias')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id)
      .send({ escopo: 'LOCAL', nome: nomeCatA, descricao: 'Equipe de oração' });
    expect(catARes.status).toBe(201);
    expect(Number(catARes.body.data.codigo)).toBeGreaterThan(0);
    const catAId = catARes.body.data.id as string;
    createdCategoriaIds.push(catAId);

    // Nome duplicado no mesmo escopo -> 409 CATEGORY_ALREADY_EXISTS
    const dupRes = await request(app)
      .post('/api/v1/pessoas/categorias')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id)
      .send({ escopo: 'LOCAL', nome: `  ${nomeCatA.toUpperCase()}  ` });
    expect(dupRes.status).toBe(409);
    expect(dupRes.body.error).toBe('CATEGORY_ALREADY_EXISTS');

    const catBRes = await request(app)
      .post('/api/v1/pessoas/categorias')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id)
      .send({ escopo: 'LOCAL', nome: nomeCatB });
    expect(catBRes.status).toBe(201);
    const catBId = catBRes.body.data.id as string;
    createdCategoriaIds.push(catBId);

    // Criar pessoa vinculada às duas categorias (N:N)
    const pessoaRes = await request(app)
      .post('/api/v1/pessoas')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id)
      .send({
        categoriaPessoa: 'MEMBRO',
        nomeCompleto: 'Jovem Multi Categorias',
        categoria_ids: [catAId, catBId],
        lgpdConsent: true,
      });
    expect(pessoaRes.status).toBe(201);
    const pessoaId = pessoaRes.body.data.id as string;
    createdPessoaIds.push(pessoaId);

    // GET /pessoas/:id retorna categorias e categoria_ids
    const detailRes = await request(app)
      .get(`/api/v1/pessoas/${pessoaId}`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id);
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.data.categoria_ids).toContain(catAId);
    expect(detailRes.body.data.categoria_ids).toContain(catBId);

    // GET /pessoas/categorias retorna total_pessoas = 1
    const listCatsRes = await request(app)
      .get('/api/v1/pessoas/categorias')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id);
    expect(listCatsRes.status).toBe(200);
    const catAItem = (listCatsRes.body.data as Array<{ id: string; total_pessoas: number }>).find(
      (c) => c.id === catAId
    );
    expect(catAItem?.total_pessoas).toBe(1);

    // GET /pessoas?categoriaIds=catAId filtra corretamente
    const filterRes = await request(app)
      .get(`/api/v1/pessoas?categoriaIds=${catAId}`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id);
    expect(filterRes.status).toBe(200);
    expect((filterRes.body.data as Array<{ id: string }>).some((p) => p.id === pessoaId)).toBe(true);

    // DELETE sem ?desvincular=true -> 409 CATEGORY_IN_USE
    const delBlocked = await request(app)
      .delete(`/api/v1/pessoas/categorias/${catAId}`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id);
    expect(delBlocked.status).toBe(409);
    expect(delBlocked.body.error).toBe('CATEGORY_IN_USE');
    expect(delBlocked.body.details.totalPessoas).toBe(1);

    // DELETE com ?desvincular=true -> 200 e remove vínculos
    const delOk = await request(app)
      .delete(`/api/v1/pessoas/categorias/${catAId}?desvincular=true`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id);
    expect(delOk.status).toBe(200);
    expect(delOk.body.deleted).toBe(true);
    expect(delOk.body.desvinculados).toBe(1);
  });
});
