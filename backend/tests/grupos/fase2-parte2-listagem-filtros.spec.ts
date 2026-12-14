import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';

describe('Fase 2 — Parte 2: Listagem de Grupos e Filtros Combinados', () => {
  let igreja1Id: string;
  let igreja2Id: string;
  let adminLocal1Token: string;
  let adminLocal2Token: string;

  const createdUserIds: string[] = [];
  const createdPessoaIds: string[] = [];
  const createdCelulaIds: string[] = [];
  const createdCategoriaIds: string[] = [];

  beforeAll(async () => {
    const ig1 = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE slug = 'igreja-01' LIMIT 1`
    );
    const ig2 = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE slug = 'igreja-02' LIMIT 1`
    );
    igreja1Id = ig1.rows[0]!.id;
    igreja2Id = ig2.rows[0]!.id;

    const senhaHash = await bcrypt.hash('F2P2Teste@123', 10);

    for (const [idx, igId] of [igreja1Id, igreja2Id].entries()) {
      const email = `f2p2.local${idx + 1}.${Date.now()}@jovenspsp.org.br`;
      const pRes = await pool.query<{ id: string }>(
        `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
         VALUES ($1, $2, $3, 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
        [igId, `Admin Local F2P2 ${idx + 1}`, email]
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
        [uRes.rows[0]!.id, igId]
      );

      const loginRes = await request(app).post('/api/v1/auth/login').send({
        email_login: email,
        senha: 'F2P2Teste@123',
      });
      expect(loginRes.status).toBe(200);
      if (idx === 0) adminLocal1Token = loginRes.body.access_token as string;
      else adminLocal2Token = loginRes.body.access_token as string;
    }
  });

  afterAll(async () => {
    for (const id of createdCelulaIds) {
      await pool.query('DELETE FROM celula_categoria_vinculos WHERE celula_id = $1', [id]);
      await pool.query('DELETE FROM celula_membros WHERE celula_id = $1', [id]);
      await pool.query('DELETE FROM celulas WHERE id = $1', [id]);
    }
    for (const id of createdCategoriaIds) {
      await pool.query('DELETE FROM celula_categorias WHERE id = $1', [id]);
    }
    for (const id of createdUserIds) {
      await pool.query('DELETE FROM usuario_papeis WHERE usuario_id = $1', [id]);
      await pool.query('DELETE FROM usuarios WHERE id = $1', [id]);
    }
    for (const id of createdPessoaIds) {
      await pool.query('DELETE FROM pessoas WHERE id = $1', [id]);
    }
  });

  it('filtra grupos por combinação de q (incluindo descrição), categoria_ids, perfil_genero, dia_semana, turno e horario', async () => {
    const catRes = await request(app)
      .post('/api/v1/celula-categorias')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({ nome: `Cat F2P2 ${Date.now()}` });
    expect(catRes.status).toBe(201);
    const catId = catRes.body.data.id as string;
    createdCategoriaIds.push(catId);

    const g1Res = await request(app)
      .post('/api/v1/celulas')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({
        nome: 'Grupo Alpha F2P2',
        descricao: 'Estudo bíblico para rapazes no centro',
        dia_semana: 'QUARTA',
        turno: 'NOITE',
        horario: '19:30',
        perfil_genero: 'MASCULINO',
        capa_url: '/uploads/grupos/capa-alpha.png',
        avatar_url: '/uploads/grupos/avatar-alpha.png',
        categoria_ids: [catId],
      });
    expect(g1Res.status).toBe(201);
    const g1Id = g1Res.body.data.id as string;
    createdCelulaIds.push(g1Id);

    const g2Res = await request(app)
      .post('/api/v1/celulas')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({
        nome: 'Grupo Beta F2P2',
        descricao: 'Encontro feminino de sábado',
        dia_semana: 'SABADO',
        turno: 'TARDE',
        horario: '15:00',
        perfil_genero: 'FEMININO',
      });
    expect(g2Res.status).toBe(201);
    createdCelulaIds.push(g2Res.body.data.id as string);

    // Grupo na igreja 2 para validar isolamento multi-tenant
    const g3Res = await request(app)
      .post('/api/v1/celulas')
      .set('Authorization', `Bearer ${adminLocal2Token}`)
      .send({
        nome: 'Grupo Alpha F2P2 Igreja 2',
        descricao: 'Estudo bíblico para rapazes',
        dia_semana: 'QUARTA',
        turno: 'NOITE',
        horario: '19:30',
        perfil_genero: 'MASCULINO',
      });
    expect(g3Res.status).toBe(201);
    createdCelulaIds.push(g3Res.body.data.id as string);

    const listRes = await request(app)
      .get('/api/v1/celulas')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .query({
        q: 'rapazes',
        categoria_ids: catId,
        perfil_genero: 'MASCULINO',
        dia_semana: 'QUARTA',
        turno: 'NOITE',
        horario: '19:30',
      });

    expect(listRes.status).toBe(200);
    expect(listRes.body.meta.total).toBe(1);
    expect(listRes.body.data).toHaveLength(1);
    const item = listRes.body.data[0];
    expect(item.id).toBe(g1Id);
    expect(Number(item.codigo)).toBeGreaterThan(0);
    expect(item.capa_url).toBe('/uploads/grupos/capa-alpha.png');
    expect(item.avatar_url).toBe('/uploads/grupos/avatar-alpha.png');
    expect(item.perfil_genero).toBe('MASCULINO');
    expect(item.dia_semana).toBe('QUARTA');
    expect(item.turno).toBe('NOITE');
    expect(item.horario).toContain('19:30');
    expect(item.total_membros).toBeTypeOf('number');
    expect(Array.isArray(item.lideres)).toBe(true);
    expect(item.categorias.some((c: { id: string; codigo?: number }) => c.id === catId && typeof c.codigo === 'number')).toBe(
      true
    );

    const emptyRes = await request(app)
      .get('/api/v1/celulas')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .query({
        perfil_genero: 'AMBOS',
        horario: '23:59',
      });
    expect(emptyRes.status).toBe(200);
    expect(emptyRes.body.meta.total).toBe(0);
    expect(emptyRes.body.data).toEqual([]);
  });

  it('rejeita formato inválido de horario na listagem (400)', async () => {
    const res = await request(app)
      .get('/api/v1/celulas')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .query({ horario: '25:99' });

    expect(res.status).toBe(400);
  });
});
