import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';

describe('Fase A3 — CRUD de Igrejas (ADMIN_GLOBAL) e Células por Igreja (LIDER_CELULA)', () => {
  let igreja1Id: string;
  let adminGlobalToken: string;
  let adminLocalToken: string;
  let liderToken: string;
  let membroToken: string;

  const createdIgrejaIds: string[] = [];
  const createdCelulaIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdPessoaIds: string[] = [];

  beforeAll(async () => {
    const igRes = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE slug = 'igreja-01' LIMIT 1`
    );
    igreja1Id = igRes.rows[0]!.id;

    const senhaHash = await bcrypt.hash('A3Teste@123', 10);
    const createUser = async (nome: string, email: string, papel: string) => {
      const pRes = await pool.query<{ id: string }>(
        `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
         VALUES ($1, $2, $3, 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
        [igreja1Id, nome, email]
      );
      const pessoaId = pRes.rows[0]!.id;
      createdPessoaIds.push(pessoaId);

      const uRes = await pool.query<{ id: string }>(
        `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo)
         VALUES ($1, $2, $3, TRUE) RETURNING id`,
        [pessoaId, email, senhaHash]
      );
      const userId = uRes.rows[0]!.id;
      createdUserIds.push(userId);

      await pool.query(
        `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo)
         SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = $3`,
        [userId, igreja1Id, papel]
      );
    };

    await createUser('Admin Local A3', 'a3.admin@teste.org', 'ADMIN_LOCAL');
    await createUser('Lider Celula A3', 'a3.lider@teste.org', 'LIDER_CELULA');
    await createUser('Membro A3', 'a3.membro@teste.org', 'MEMBRO');

    const [lG, lA, lL, lM] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ email_login: 'admin@jovenspsp.org.br', senha: 'Admin@JPSP2026' }),
      request(app).post('/api/v1/auth/login').send({ email_login: 'a3.admin@teste.org', senha: 'A3Teste@123' }),
      request(app).post('/api/v1/auth/login').send({ email_login: 'a3.lider@teste.org', senha: 'A3Teste@123' }),
      request(app).post('/api/v1/auth/login').send({ email_login: 'a3.membro@teste.org', senha: 'A3Teste@123' }),
    ]);

    adminGlobalToken = lG.body.access_token;
    adminLocalToken = lA.body.access_token;
    liderToken = lL.body.access_token;
    membroToken = lM.body.access_token;
  });

  afterAll(async () => {
    if (createdCelulaIds.length > 0) {
      await pool.query(`DELETE FROM usuario_papeis WHERE celula_id = ANY($1::uuid[])`, [createdCelulaIds]);
      await pool.query(`DELETE FROM celula_membros WHERE celula_id = ANY($1::uuid[])`, [createdCelulaIds]);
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
    if (createdIgrejaIds.length > 0) {
      await pool.query(`DELETE FROM igrejas_locais WHERE id = ANY($1::uuid[])`, [createdIgrejaIds]);
    }
    await pool.end();
  });

  it('deve permitir CRUD completo de igrejas apenas para ADMIN_GLOBAL e bloquear locais com 403', async () => {
    // ADMIN_LOCAL bloqueado em POST/PATCH/DELETE
    const localCreate = await request(app)
      .post('/api/v1/igrejas')
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .send({ nomeIgreja: 'Igreja Proibida', nomeJuventude: 'Jovens Proibida', slug: 'igreja-proibida-a3' });
    expect(localCreate.status).toBe(403);

    const localPatch = await request(app)
      .patch(`/api/v1/igrejas/${igreja1Id}`)
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .send({ nomeJuventude: 'Alteração Indevida' });
    expect(localPatch.status).toBe(403);

    // ADMIN_GLOBAL cria, edita e exclui logicamente
    const createRes = await request(app)
      .post('/api/v1/igrejas')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO')
      .send({
        nomeIgreja: 'Igreja Teste A3',
        nomeJuventude: 'Jovens Teste A3',
        slug: 'igreja-teste-a3',
        corPrimaria: '#1E3A8A',
        cidade: 'São Paulo',
      });
    expect(createRes.status).toBe(201);
    const novaIgrejaId = createRes.body.data.id as string;
    createdIgrejaIds.push(novaIgrejaId);

    const patchRes = await request(app)
      .patch(`/api/v1/igrejas/${novaIgrejaId}`)
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO')
      .send({ nomeJuventude: 'Jovens Teste A3 Atualizado' });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.nome_juventude).toBe('Jovens Teste A3 Atualizado');

    const delRes = await request(app)
      .delete(`/api/v1/igrejas/${novaIgrejaId}`)
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO');
    expect(delRes.status).toBe(200);
    expect(delRes.body.data.ativo).toBe(false);
  });

  it('deve permitir LIDER_CELULA criar célula com vínculo automático de liderança e bloquear MEMBRO (403)', async () => {
    const membroCreate = await request(app)
      .post('/api/v1/celulas')
      .set('Authorization', `Bearer ${membroToken}`)
      .send({ nome: 'Célula Proibida Membro' });
    expect(membroCreate.status).toBe(403);

    const liderCreate = await request(app)
      .post('/api/v1/celulas')
      .set('Authorization', `Bearer ${liderToken}`)
      .send({
        nome: 'Célula Esperança A3',
        dia_semana: 'SEXTA',
        perfil_genero: 'AMBOS',
      });
    expect(liderCreate.status).toBe(201);
    const novaCelulaId = (liderCreate.body.data?.id ?? liderCreate.body.id) as string;
    createdCelulaIds.push(novaCelulaId);

    // T16: vínculo automático de liderança em celula_membros e usuario_papeis
    const membroLider = await pool.query<{ funcao: string; ativo: boolean }>(
      `SELECT cm.funcao::text, cm.ativo FROM celula_membros cm
       JOIN pessoas p ON p.id = cm.pessoa_id
       WHERE cm.celula_id = $1 AND p.email = 'a3.lider@teste.org'`,
      [novaCelulaId]
    );
    expect(membroLider.rows).toHaveLength(1);
    expect(membroLider.rows[0]!.funcao).toBe('LIDER');
    expect(membroLider.rows[0]!.ativo).toBe(true);

    const papelLider = await pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM usuario_papeis up
       JOIN papeis pa ON pa.id = up.papel_id
       JOIN usuarios u ON u.id = up.usuario_id
       WHERE up.celula_id = $1 AND pa.codigo = 'LIDER_CELULA'
         AND u.email_login = 'a3.lider@teste.org' AND up.ativo = TRUE`,
      [novaCelulaId]
    );
    expect(Number(papelLider.rows[0]!.total)).toBe(1);

    // Líder consegue editar imediatamente a célula recém-criada
    const editRes = await request(app)
      .patch(`/api/v1/celulas/${novaCelulaId}`)
      .set('Authorization', `Bearer ${liderToken}`)
      .send({ nome: 'Célula Esperança A3 Atualizada' });
    expect(editRes.status).toBe(200);
    expect(editRes.body.data?.nome ?? editRes.body.nome).toBe('Célula Esperança A3 Atualizada');

    // Líder lista células da sua igreja
    const listRes = await request(app)
      .get('/api/v1/celulas')
      .set('Authorization', `Bearer ${liderToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.some((c: { id: string }) => c.id === novaCelulaId)).toBe(true);
  });
});
