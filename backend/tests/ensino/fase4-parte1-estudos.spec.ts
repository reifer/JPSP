import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';

describe('Fase 4 — Parte 1: Estudos, Categorias, Ordenação/Paginação e Vínculo em Reuniões', () => {
  let igreja1Id: string;
  let adminLocal1Token: string;

  const createdUserIds: string[] = [];
  const createdPessoaIds: string[] = [];
  const createdCelulaIds: string[] = [];
  const createdEstudoIds: string[] = [];
  const createdCatIds: string[] = [];

  beforeAll(async () => {
    const ig1 = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE slug = 'igreja-01' LIMIT 1`
    );
    igreja1Id = ig1.rows[0]!.id;

    const senhaHash = await bcrypt.hash('F4P1Teste@123', 10);
    const email = `f4p1.local.${Date.now()}@jovenspsp.org.br`;

    const pRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES ($1, 'Admin Local F4P1', $2, 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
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
      senha: 'F4P1Teste@123',
    });
    expect(loginRes.status).toBe(200);
    adminLocal1Token = loginRes.body.access_token as string;
  });

  afterAll(async () => {
    for (const id of createdCelulaIds) {
      await pool.query('DELETE FROM celula_reunioes WHERE celula_id = $1', [id]);
      await pool.query('DELETE FROM celula_membros WHERE celula_id = $1', [id]);
      await pool.query('DELETE FROM celulas WHERE id = $1', [id]);
    }
    for (const id of createdEstudoIds) {
      await pool.query('DELETE FROM ensino_estudos WHERE id = $1', [id]);
    }
    for (const id of createdCatIds) {
      await pool.query('DELETE FROM ensino_estudo_categorias WHERE id = $1', [id]);
    }
    for (const id of createdUserIds) {
      await pool.query('DELETE FROM usuario_papeis WHERE usuario_id = $1', [id]);
      await pool.query('DELETE FROM usuarios WHERE id = $1', [id]);
    }
    for (const id of createdPessoaIds) {
      await pool.query('DELETE FROM pessoas WHERE id = $1', [id]);
    }
  });

  it('cria categoria e estudos com codigo/temporada/data_referencia, ordena com whitelist e vincula estudo_id à reunião', async () => {
    const catRes = await request(app)
      .post('/api/v1/ensino/estudos/categorias')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({ nome: 'Doutrina', descricao: 'Estudos doutrinários' });
    expect(catRes.status).toBe(201);
    const catId = catRes.body.data.id as string;
    expect(Number(catRes.body.data.codigo)).toBeGreaterThan(0);
    createdCatIds.push(catId);

    const e1Res = await request(app)
      .post('/api/v1/ensino/estudos')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({
        titulo: 'A Graça Salvadora',
        categoria_id: catId,
        temporada_serie: 'Temporada 2026',
        data_referencia: '2026-11-01',
        conteudo_html: 'Resumo do estudo 1',
      });
    expect(e1Res.status).toBe(201);
    const e1Id = e1Res.body.data.id as string;
    expect(Number(e1Res.body.data.codigo)).toBeGreaterThan(0);
    createdEstudoIds.push(e1Id);

    const e2Res = await request(app)
      .post('/api/v1/ensino/estudos')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({
        titulo: 'Zelo pela Casa',
        temporada_serie: 'Série Especial',
      });
    expect(e2Res.status).toBe(201);
    createdEstudoIds.push(e2Res.body.data.id as string);

    const listRes = await request(app)
      .get('/api/v1/ensino/estudos')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .query({
        q: 'Temporada 2026',
        categoria_id: catId,
        sort_by: 'titulo',
        sort_dir: 'asc',
        per_page: 50,
      });
    expect(listRes.status).toBe(200);
    expect(listRes.body.meta.per_page).toBe(50);
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.data[0].id).toBe(e1Id);
    expect(listRes.body.data[0].categoria_nome).toBe('Doutrina');

    // Vínculo opcional estudo_id na reunião
    const mRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, genero, status, lgpd_consent)
       VALUES ($1, 'Líder F4P1', 'MASCULINO', 'ATIVO', TRUE) RETURNING id`,
      [igreja1Id]
    );
    const mId = mRes.rows[0]!.id;
    createdPessoaIds.push(mId);

    const celRes = await request(app)
      .post('/api/v1/celulas')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({
        nome: 'Célula F4P1',
        dia_semana: 'SEXTA',
        perfil_genero: 'AMBOS',
        membros_iniciais: [{ pessoa_id: mId, funcao: 'LIDER' }],
      });
    expect(celRes.status).toBe(201);
    const celId = celRes.body.data.id as string;
    createdCelulaIds.push(celId);

    const reuRes = await request(app)
      .post(`/api/v1/celulas/${celId}/reunioes`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({
        data_reuniao: '2026-11-10',
        tema: 'Encontro Semanal',
        estudo_id: e1Id,
        presencas: [{ pessoa_id: mId, presente: true }],
        recepcao_descricao: 'Recepção calorosa',
        recepcao_nota: 9,
        quebra_gelo_descricao: 'Quebra-gelo participativo',
        quebra_gelo_nota: 8,
        musica_descricao: 'Louvor congregacional',
        musica_nota: 9,
        mensagem_descricao: 'Estudo aplicado',
        mensagem_nota: 10,
        comunhao_descricao: 'Tempo de comunhão',
        comunhao_nota: 9,
        avaliacao_grupo_nota: 9,
        avaliacao_lider_nota: 9,
        nota_geral: 9,
        observacoes: 'Boa participação',
      });
    expect(reuRes.status).toBe(201);
    expect(reuRes.body.data.estudo_id).toBe(e1Id);

    const listReu = await request(app)
      .get(`/api/v1/celulas/${celId}/reunioes`)
      .set('Authorization', `Bearer ${adminLocal1Token}`);
    expect(listReu.status).toBe(200);
    expect(listReu.body.data[0].estudo_id).toBe(e1Id);
    expect(listReu.body.data[0].estudo_titulo).toBe('A Graça Salvadora');

    // Estudo longo com texto_biblico, datas_planejadas, grupo_ids e gerar_reunioes idempotente
    const eLongoRes = await request(app)
      .post('/api/v1/ensino/estudos')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({
        titulo: 'Série Romanos',
        texto_biblico: 'Romanos 8:1-17',
        datas_planejadas: ['2026-12-03', '2026-12-10'],
        grupo_ids: [celId],
        gerar_reunioes: true,
      });
    expect(eLongoRes.status).toBe(201);
    const eLongoId = eLongoRes.body.data.id as string;
    createdEstudoIds.push(eLongoId);
    expect(eLongoRes.body.data.texto_biblico).toBe('Romanos 8:1-17');
    expect(eLongoRes.body.data.datas_planejadas).toEqual(['2026-12-03', '2026-12-10']);
    expect(eLongoRes.body.data.grupo_ids).toContain(celId);
    expect(eLongoRes.body.data.reunioes_preparadas).toBe(2);

    // Segunda chamada com gerar_reunioes: true não duplica reuniões
    const patchIdemp = await request(app)
      .patch(`/api/v1/ensino/estudos/${eLongoId}`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({ gerar_reunioes: true });
    expect(patchIdemp.status).toBe(200);
    expect(patchIdemp.body.data.reunioes_preparadas).toBe(0);

    // Bloqueio 403 CROSS_TENANT_FORBIDDEN ao vincular célula de outra igreja
    const ig2 = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE slug = 'igreja-02' LIMIT 1`
    );
    const cel2Res = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome, dia_semana, perfil_genero)
       VALUES ($1, 'Célula Outra Igreja F4', 'TERCA', 'AMBOS') RETURNING id`,
      [ig2.rows[0]!.id]
    );
    const cel2Id = cel2Res.rows[0]!.id;
    createdCelulaIds.push(cel2Id);

    const crossRes = await request(app)
      .post('/api/v1/ensino/estudos')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({
        titulo: 'Estudo Cross Tenant',
        grupo_ids: [cel2Id],
      });
    expect(crossRes.status).toBe(403);
  });

  it('prepara todas as reuniões (N datas x M células) em POST e PATCH sem perder a segunda data', async () => {
    const ig1 = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE slug = 'igreja-01' LIMIT 1`
    );
    const igreja1Id = ig1.rows[0]!.id;

    const celARes = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome, dia_semana, perfil_genero)
       VALUES ($1, 'Célula Multi A', 'SABADO', 'AMBOS') RETURNING id`,
      [igreja1Id]
    );
    const celBRes = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome, dia_semana, perfil_genero)
       VALUES ($1, 'Célula Multi B', 'SABADO', 'AMBOS') RETURNING id`,
      [igreja1Id]
    );
    const celAId = celARes.rows[0]!.id;
    const celBId = celBRes.rows[0]!.id;
    createdCelulaIds.push(celAId, celBId);

    const createRes = await request(app)
      .post('/api/v1/ensino/estudos')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({
        titulo: 'Série Multiplas Datas',
        datas_planejadas: ['2026-12-19', '2026-12-26'],
        grupo_ids: [celAId, celBId],
        gerar_reunioes: true,
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.data.reunioes_preparadas).toBe(4);
    const estudoId = createRes.body.data.id as string;
    createdEstudoIds.push(estudoId);

    for (const cid of [celAId, celBId]) {
      const reuRes = await request(app)
        .get(`/api/v1/celulas/${cid}/reunioes`)
        .set('Authorization', `Bearer ${adminLocal1Token}`);
      expect(reuRes.status).toBe(200);
      const datas = (reuRes.body.data as Array<{ data_reuniao: string; estudo_id: string }>)
        .filter((r) => r.estudo_id === estudoId)
        .map((r) => r.data_reuniao.slice(0, 10))
        .sort();
      expect(datas).toEqual(['2026-12-19', '2026-12-26']);
    }

    const patchRes = await request(app)
      .patch(`/api/v1/ensino/estudos/${estudoId}`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({
        datas_planejadas: ['2026-12-19', '2026-12-26', '2027-01-02'],
        grupo_ids: [celAId, celBId],
        gerar_reunioes: true,
      });

    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.reunioes_preparadas).toBe(2);

    for (const cid of [celAId, celBId]) {
      const reuRes = await request(app)
        .get(`/api/v1/celulas/${cid}/reunioes`)
        .set('Authorization', `Bearer ${adminLocal1Token}`);
      expect(reuRes.status).toBe(200);
      const datas = (reuRes.body.data as Array<{ data_reuniao: string; estudo_id: string }>)
        .filter((r) => r.estudo_id === estudoId)
        .map((r) => r.data_reuniao.slice(0, 10))
        .sort();
      expect(datas).toEqual(['2026-12-19', '2026-12-26', '2027-01-02']);
    }
  });
});
