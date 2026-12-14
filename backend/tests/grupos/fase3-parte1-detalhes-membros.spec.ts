import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';

describe('Fase 3 — Parte 1: Detalhes do Grupo, Liderança Dinâmica e Gestão de Membros', () => {
  let igreja1Id: string;
  let igreja2Id: string;
  let adminLocal1Token: string;

  const createdUserIds: string[] = [];
  const createdPessoaIds: string[] = [];
  const createdCelulaIds: string[] = [];

  beforeAll(async () => {
    const ig1 = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE slug = 'igreja-01' LIMIT 1`
    );
    const ig2 = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE slug = 'igreja-02' LIMIT 1`
    );
    igreja1Id = ig1.rows[0]!.id;
    igreja2Id = ig2.rows[0]!.id;

    const senhaHash = await bcrypt.hash('F3P1Teste@123', 10);
    const email = `f3p1.local.${Date.now()}@jovenspsp.org.br`;

    const pRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES ($1, 'Admin Local F3P1', $2, 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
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
      senha: 'F3P1Teste@123',
    });
    expect(loginRes.status).toBe(200);
    adminLocal1Token = loginRes.body.access_token as string;
  });

  afterAll(async () => {
    for (const id of createdCelulaIds) {
      await pool.query('DELETE FROM celula_categoria_vinculos WHERE celula_id = $1', [id]);
      await pool.query('DELETE FROM celula_membros WHERE celula_id = $1', [id]);
      await pool.query('DELETE FROM celulas WHERE id = $1', [id]);
    }
    for (const id of createdUserIds) {
      await pool.query('DELETE FROM usuario_papeis WHERE usuario_id = $1', [id]);
      await pool.query('DELETE FROM usuarios WHERE id = $1', [id]);
    }
    for (const id of createdPessoaIds) {
      await pool.query('DELETE FROM pessoas WHERE id = $1', [id]);
    }
  });

  it('retorna detalhe consolidado (lideres dinâmicos, origem, filhas, anotacoes), valida cross-tenant/duplicidade e permite remover/readicionar membro', async () => {
    const liderRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, genero, status, lgpd_consent)
       VALUES ($1, 'Líder F3P1', 'MASCULINO', 'ATIVO', TRUE) RETURNING id`,
      [igreja1Id]
    );
    const membroRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, genero, status, lgpd_consent)
       VALUES ($1, 'Membro F3P1', 'FEMININO', 'ATIVO', TRUE) RETURNING id`,
      [igreja1Id]
    );
    const outraIgrejaRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, genero, status, lgpd_consent)
       VALUES ($1, 'Pessoa Outra Igreja F3P1', 'MASCULINO', 'ATIVO', TRUE) RETURNING id`,
      [igreja2Id]
    );
    const liderId = liderRes.rows[0]!.id;
    const membroId = membroRes.rows[0]!.id;
    const outraIgrejaPessoaId = outraIgrejaRes.rows[0]!.id;
    createdPessoaIds.push(liderId, membroId, outraIgrejaPessoaId);

    const origRes = await request(app)
      .post('/api/v1/celulas')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({
        nome: 'Célula Origem F3P1',
        dia_semana: 'TERCA',
        perfil_genero: 'AMBOS',
      });
    expect(origRes.status).toBe(201);
    const origId = origRes.body.data.id as string;
    createdCelulaIds.push(origId);

    const filhaRes = await request(app)
      .post('/api/v1/celulas')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({
        nome: 'Célula Filha F3P1',
        celula_origem_id: origId,
        dia_semana: 'QUARTA',
        perfil_genero: 'AMBOS',
        anotacoes: 'Anotação inicial',
        membros_iniciais: [{ pessoa_id: liderId, funcao: 'LIDER' }],
      });
    expect(filhaRes.status).toBe(201);
    const filhaId = filhaRes.body.data.id as string;
    createdCelulaIds.push(filhaId);

    // Cross-tenant block (403)
    const crossRes = await request(app)
      .post(`/api/v1/celulas/${filhaId}/membros`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({ pessoa_id: outraIgrejaPessoaId, funcao: 'MEMBRO' });
    expect(crossRes.status).toBe(403);
    expect(JSON.stringify(crossRes.body)).toContain('CROSS_TENANT_FORBIDDEN');

    // Add member (201)
    const add1 = await request(app)
      .post(`/api/v1/celulas/${filhaId}/membros`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({ pessoa_id: membroId, funcao: 'MEMBRO' });
    expect(add1.status).toBe(201);
    const vinculo1Id = add1.body.data.id as string;

    // Duplicate active member block (409)
    const dupRes = await request(app)
      .post(`/api/v1/celulas/${filhaId}/membros`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({ pessoa_id: membroId, funcao: 'MEMBRO' });
    expect(dupRes.status).toBe(409);
    expect(JSON.stringify(dupRes.body)).toContain('MEMBER_ALREADY_ACTIVE');

    // Remove -> re-add -> remove again (tests partial unique index uq_celula_membro_ativo_unico)
    const rem1 = await request(app)
      .patch(`/api/v1/celulas/${filhaId}/membros/${vinculo1Id}`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({ ativo: false });
    expect(rem1.status).toBe(200);

    const add2 = await request(app)
      .post(`/api/v1/celulas/${filhaId}/membros`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({ pessoa_id: membroId, funcao: 'MEMBRO' });
    expect(add2.status).toBe(201);
    const vinculo2Id = add2.body.data.id as string;

    const rem2 = await request(app)
      .patch(`/api/v1/celulas/${filhaId}/membros/${vinculo2Id}`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({ ativo: false });
    expect(rem2.status).toBe(200);

    // Update anotacoes
    const patchAnot = await request(app)
      .patch(`/api/v1/celulas/${filhaId}`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({ anotacoes: 'Nova anotação do grupo' });
    expect(patchAnot.status).toBe(200);

    // Check detail of filha
    const detailFilha = await request(app)
      .get(`/api/v1/celulas/${filhaId}`)
      .set('Authorization', `Bearer ${adminLocal1Token}`);
    expect(detailFilha.status).toBe(200);
    expect(detailFilha.body.data.celula_origem_nome).toBe('Célula Origem F3P1');
    expect(detailFilha.body.data.anotacoes).toBe('Nova anotação do grupo');
    expect(detailFilha.body.data.lideres).toHaveLength(1);
    expect(detailFilha.body.data.lideres[0].pessoa_id).toBe(liderId);
    expect(Number(detailFilha.body.data.membros[0].codigo)).toBeGreaterThan(0);

    // Check celulas_filhas on origem
    const detailOrig = await request(app)
      .get(`/api/v1/celulas/${origId}`)
      .set('Authorization', `Bearer ${adminLocal1Token}`);
    expect(detailOrig.status).toBe(200);
    expect(detailOrig.body.data.celulas_filhas.some((f: { id: string }) => f.id === filhaId)).toBe(true);
  });
});
