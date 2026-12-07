import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';

describe('Fase A8 — Visão Presbitério em Células & Lacunas CRUD no Backend (T19–T20)', () => {
  let igreja1Id: string;
  let igreja2Id: string;
  let adminGlobalToken: string;
  let adminLocal1Token: string;

  const createdUserIds: string[] = [];
  const createdPessoaIds: string[] = [];
  const createdCelulaIds: string[] = [];
  const createdCatIds: string[] = [];
  const createdCargoIds: string[] = [];
  const createdCampoIds: string[] = [];
  const createdEventoIds: string[] = [];
  const createdOrcamentoIds: string[] = [];

  beforeAll(async () => {
    const igRes = await pool.query<{ id: string; slug: string }>(
      `SELECT id, slug FROM igrejas_locais WHERE slug IN ('igreja-01', 'igreja-02') ORDER BY slug ASC`
    );
    igreja1Id = igRes.rows[0]!.id;
    igreja2Id = igRes.rows[1]!.id;

    const presbRes = await pool.query<{ id: string }>(`SELECT id FROM presbiterios LIMIT 1`);
    const presbiterioId = presbRes.rows[0]!.id;

    const senhaHash = await bcrypt.hash('A8Teste@123', 10);

    const createUser = async (
      nome: string,
      email: string,
      papel: 'ADMIN_GLOBAL' | 'ADMIN_LOCAL',
      igrejaId: string,
      presbId: string | null
    ) => {
      const pRes = await pool.query<{ id: string }>(
        `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
         VALUES ($1, $2, $3, 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
        [igrejaId, nome, email]
      );
      createdPessoaIds.push(pRes.rows[0]!.id);

      const uRes = await pool.query<{ id: string }>(
        `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, precisa_trocar_senha)
         VALUES ($1, $2, $3, TRUE, FALSE) RETURNING id`,
        [pRes.rows[0]!.id, email, senhaHash]
      );
      createdUserIds.push(uRes.rows[0]!.id);

      await pool.query(
        `INSERT INTO usuario_papeis (usuario_id, papel_id, presbiterio_id, igreja_id, ativo)
         SELECT $1, id, $2, $3, TRUE FROM papeis WHERE codigo = $4`,
        [uRes.rows[0]!.id, presbId, presbId ? null : igrejaId, papel]
      );

      const loginRes = await request(app).post('/api/v1/auth/login').send({
        email_login: email,
        senha: 'A8Teste@123',
      });
      expect(loginRes.status).toBe(200);
      return loginRes.body.access_token as string;
    };

    const ts = Date.now();
    adminGlobalToken = await createUser(
      'Admin Global A8',
      `a8.global.${ts}@jovenspsp.org.br`,
      'ADMIN_GLOBAL',
      igreja1Id,
      presbiterioId
    );
    adminLocal1Token = await createUser(
      'Admin Local A8',
      `a8.local.${ts}@jovenspsp.org.br`,
      'ADMIN_LOCAL',
      igreja1Id,
      null
    );
  });

  afterAll(async () => {
    if (createdCelulaIds.length > 0) {
      await pool.query(`DELETE FROM celulas WHERE id = ANY($1::uuid[])`, [createdCelulaIds]);
    }
    if (createdCatIds.length > 0) {
      await pool.query(`DELETE FROM pessoa_categorias WHERE id = ANY($1::uuid[])`, [createdCatIds]);
    }
    if (createdCargoIds.length > 0) {
      await pool.query(`DELETE FROM pessoa_cargos WHERE id = ANY($1::uuid[])`, [createdCargoIds]);
    }
    if (createdCampoIds.length > 0) {
      await pool.query(`DELETE FROM pessoa_campos_adicionais WHERE id = ANY($1::uuid[])`, [
        createdCampoIds,
      ]);
    }
    if (createdEventoIds.length > 0) {
      await pool.query(`DELETE FROM agenda_eventos WHERE id = ANY($1::uuid[])`, [createdEventoIds]);
    }
    if (createdOrcamentoIds.length > 0) {
      await pool.query(`DELETE FROM financeiro_orcamentos WHERE id = ANY($1::uuid[])`, [
        createdOrcamentoIds,
      ]);
    }
    if (createdUserIds.length > 0) {
      await pool.query(`DELETE FROM audit_logs WHERE usuario_id = ANY($1::uuid[])`, [
        createdUserIds,
      ]);
      await pool.query(`DELETE FROM usuario_papeis WHERE usuario_id = ANY($1::uuid[])`, [
        createdUserIds,
      ]);
      await pool.query(`DELETE FROM usuarios WHERE id = ANY($1::uuid[])`, [createdUserIds]);
    }
    if (createdPessoaIds.length > 0) {
      await pool.query(`DELETE FROM pessoas WHERE id = ANY($1::uuid[])`, [createdPessoaIds]);
    }
  });

  it('T19: ADMIN_GLOBAL em Visão Presbitério cria célula informando igrejaId; local não forja igrejaId', async () => {
    const noIgreja = await request(app)
      .post('/api/v1/celulas')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO')
      .send({ nome: 'Célula Sem Igreja', dia_semana: 'SEXTA', perfil_genero: 'AMBOS' });
    expect(noIgreja.status).toBe(400);
    expect(JSON.stringify(noIgreja.body)).toContain('TENANT_REQUIRED');

    const okGlobal = await request(app)
      .post('/api/v1/celulas')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO')
      .send({
        igrejaId: igreja2Id,
        nome: 'Célula Presbitério A8',
        dia_semana: 'QUARTA',
        perfil_genero: 'AMBOS',
      });
    expect(okGlobal.status).toBe(201);
    expect(okGlobal.body.data.igreja_id).toBe(igreja2Id);
    createdCelulaIds.push(okGlobal.body.data.id);

    const crossLocal = await request(app)
      .post('/api/v1/celulas')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({
        igrejaId: igreja2Id,
        nome: 'Célula Forjada',
        dia_semana: 'TERCA',
        perfil_genero: 'AMBOS',
      });
    expect(crossLocal.status).toBe(403);
    expect(JSON.stringify(crossLocal.body)).toContain('CROSS_TENANT_FORBIDDEN');
  });

  it('T20a: GET /api/v1/igrejas/:id respeita isolamento multi-tenant', async () => {
    const gRes = await request(app)
      .get(`/api/v1/igrejas/${igreja2Id}`)
      .set('Authorization', `Bearer ${adminGlobalToken}`);
    expect(gRes.status).toBe(200);
    expect(gRes.body.data.id).toBe(igreja2Id);

    const lOwn = await request(app)
      .get(`/api/v1/igrejas/${igreja1Id}`)
      .set('Authorization', `Bearer ${adminLocal1Token}`);
    expect(lOwn.status).toBe(200);

    const lOther = await request(app)
      .get(`/api/v1/igrejas/${igreja2Id}`)
      .set('Authorization', `Bearer ${adminLocal1Token}`);
    expect(lOther.status).toBe(403);
  });

  it('T20b: PATCH e DELETE de taxonomias de Pessoas (categorias, cargos, campos) e bloqueio PRESBITERIO para local', async () => {
    const catGlobal = await request(app)
      .post('/api/v1/pessoas/categorias')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO')
      .send({ escopo: 'PRESBITERIO', nome: 'Cat Global A8' });
    expect(catGlobal.status).toBe(201);
    createdCatIds.push(catGlobal.body.data.id);

    const localEditGlobal = await request(app)
      .patch(`/api/v1/pessoas/categorias/${catGlobal.body.data.id}`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({ nome: 'Hack' });
    expect(localEditGlobal.status).toBe(403);

    const catLocal = await request(app)
      .post('/api/v1/pessoas/categorias')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({ escopo: 'LOCAL', nome: 'Cat Local A8' });
    expect(catLocal.status).toBe(201);
    createdCatIds.push(catLocal.body.data.id);

    const patchCat = await request(app)
      .patch(`/api/v1/pessoas/categorias/${catLocal.body.data.id}`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({ nome: 'Cat Local A8 Editada' });
    expect(patchCat.status).toBe(200);
    expect(patchCat.body.data.nome).toBe('Cat Local A8 Editada');

    const delCat = await request(app)
      .delete(`/api/v1/pessoas/categorias/${catLocal.body.data.id}`)
      .set('Authorization', `Bearer ${adminLocal1Token}`);
    expect(delCat.status).toBe(200);

    const cargoLocal = await request(app)
      .post('/api/v1/pessoas/cargos')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({ escopo: 'LOCAL', nome: 'Cargo A8' });
    expect(cargoLocal.status).toBe(201);
    createdCargoIds.push(cargoLocal.body.data.id);

    const patchCargo = await request(app)
      .patch(`/api/v1/pessoas/cargos/${cargoLocal.body.data.id}`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({ nome: 'Cargo A8 Editado' });
    expect(patchCargo.status).toBe(200);

    const delCargo = await request(app)
      .delete(`/api/v1/pessoas/cargos/${cargoLocal.body.data.id}`)
      .set('Authorization', `Bearer ${adminLocal1Token}`);
    expect(delCargo.status).toBe(200);

    const campoLocal = await request(app)
      .post('/api/v1/pessoas/campos-adicionais')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({ escopo: 'LOCAL', rotulo: 'Campo A8', tipo_campo: 'SHORT_TEXT' });
    expect(campoLocal.status).toBe(201);
    createdCampoIds.push(campoLocal.body.data.id);

    const patchCampo = await request(app)
      .patch(`/api/v1/pessoas/campos-adicionais/${campoLocal.body.data.id}`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({ rotulo: 'Campo A8 Editado' });
    expect(patchCampo.status).toBe(200);

    const delCampo = await request(app)
      .delete(`/api/v1/pessoas/campos-adicionais/${campoLocal.body.data.id}`)
      .set('Authorization', `Bearer ${adminLocal1Token}`);
    expect(delCampo.status).toBe(200);
  });

  it('T20c: DELETE /api/v1/agenda/eventos/:id realiza soft delete e respeita escopo', async () => {
    const evGlobal = await request(app)
      .post('/api/v1/agenda/eventos')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO')
      .send({
        escopo: 'PRESBITERIO',
        titulo: 'Evento Global A8',
        inicio_em: new Date(Date.now() + 86400000).toISOString(),
        status: 'RASCUNHO',
      });
    expect(evGlobal.status).toBe(201);
    createdEventoIds.push(evGlobal.body.data.id);

    const localDelGlobal = await request(app)
      .delete(`/api/v1/agenda/eventos/${evGlobal.body.data.id}`)
      .set('Authorization', `Bearer ${adminLocal1Token}`);
    expect(localDelGlobal.status).toBe(403);

    const globalDel = await request(app)
      .delete(`/api/v1/agenda/eventos/${evGlobal.body.data.id}`)
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO');
    expect(globalDel.status).toBe(200);
    expect(globalDel.body.data.deleted).toBe(true);
  });

  it('T20d: DELETE /api/v1/financeiro/orcamentos/:id realiza soft delete para ADMIN_LOCAL e bloqueia ADMIN_GLOBAL (403)', async () => {
    const orcGlobalBlock = await request(app)
      .post('/api/v1/financeiro/orcamentos')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO')
      .send({
        ano_fiscal: 2026,
        nome: 'Orçamento Global Bloqueado',
        metodo_contabil: 'CAIXA',
      });
    expect(orcGlobalBlock.status).toBe(403);

    const orcLocal = await request(app)
      .post('/api/v1/financeiro/orcamentos')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({
        ano_fiscal: 2026,
        nome: 'Orçamento Local A8',
        metodo_contabil: 'CAIXA',
      });
    expect(orcLocal.status).toBe(201);
    createdOrcamentoIds.push(orcLocal.body.data.id);

    const localDel = await request(app)
      .delete(`/api/v1/financeiro/orcamentos/${orcLocal.body.data.id}`)
      .set('Authorization', `Bearer ${adminLocal1Token}`);
    expect(localDel.status).toBe(204);
  });
});
