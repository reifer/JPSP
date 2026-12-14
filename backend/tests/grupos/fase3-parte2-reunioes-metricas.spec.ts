import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';

describe('Fase 3 — Parte 2: Reuniões, Presenças, Visitantes, Totais e Painel de Presença', () => {
  let igreja1Id: string;
  let adminLocal1Token: string;

  const createdUserIds: string[] = [];
  const createdPessoaIds: string[] = [];
  const createdCelulaIds: string[] = [];

  beforeAll(async () => {
    const ig1 = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE slug = 'igreja-01' LIMIT 1`
    );
    igreja1Id = ig1.rows[0]!.id;

    const senhaHash = await bcrypt.hash('F3P2Teste@123', 10);
    const email = `f3p2.local.${Date.now()}@jovenspsp.org.br`;

    const pRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES ($1, 'Admin Local F3P2', $2, 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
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
      senha: 'F3P2Teste@123',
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
    for (const id of createdUserIds) {
      await pool.query('DELETE FROM usuario_papeis WHERE usuario_id = $1', [id]);
      await pool.query('DELETE FROM usuarios WHERE id = $1', [id]);
    }
    for (const id of createdPessoaIds) {
      await pool.query('DELETE FROM pessoas WHERE id = $1', [id]);
    }
  });

  it('cria e edita reuniões com valor_total e visitantes nominais, consolida totais e retorna métricas filtradas por período', async () => {
    const m1Res = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, genero, status, lgpd_consent)
       VALUES ($1, 'Membro 1 F3P2', 'MASCULINO', 'ATIVO', TRUE) RETURNING id`,
      [igreja1Id]
    );
    const m2Res = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, genero, status, lgpd_consent)
       VALUES ($1, 'Membro 2 F3P2', 'FEMININO', 'ATIVO', TRUE) RETURNING id`,
      [igreja1Id]
    );
    const m1Id = m1Res.rows[0]!.id;
    const m2Id = m2Res.rows[0]!.id;
    createdPessoaIds.push(m1Id, m2Id);

    const celRes = await request(app)
      .post('/api/v1/celulas')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({
        nome: 'Célula Reuniões F3P2',
        dia_semana: 'QUINTA',
        perfil_genero: 'AMBOS',
        membros_iniciais: [
          { pessoa_id: m1Id, funcao: 'LIDER' },
          { pessoa_id: m2Id, funcao: 'MEMBRO' },
        ],
      });
    expect(celRes.status).toBe(201);
    const celId = celRes.body.data.id as string;
    createdCelulaIds.push(celId);

    // Reunião 1 com visitantes nominais e valor_total
    const r1Res = await request(app)
      .post(`/api/v1/celulas/${celId}/reunioes`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({
        data_reuniao: '2026-11-05',
        tema: 'Estudo 1',
        valor_total: 45.5,
        visitantes: [
          { nome: 'Visitante João', contato: '11999990001' },
          { nome: 'Visitante Maria' },
        ],
        presencas: [
          { pessoa_id: m1Id, presente: true },
          { pessoa_id: m2Id, presente: false },
        ],
        recepcao_descricao: 'Recepção 1',
        recepcao_nota: 8,
        quebra_gelo_descricao: 'Quebra-gelo 1',
        quebra_gelo_nota: 8,
        musica_descricao: 'Música 1',
        musica_nota: 9,
        mensagem_descricao: 'Mensagem 1',
        mensagem_nota: 10,
        comunhao_descricao: 'Comunhão 1',
        comunhao_nota: 9,
        avaliacao_grupo_nota: 9,
        avaliacao_lider_nota: 9,
        nota_geral: 9,
        observacoes: 'Observação 1',
      });
    expect(r1Res.status).toBe(201);
    const r1Id = r1Res.body.data.id as string;
    expect(r1Res.body.data.qtd_visitantes).toBe(2);
    expect(r1Res.body.data.valor_total).toBe(45.5);

    // Reunião 2 retrocompatível (sem array visitantes, apenas qtd_visitantes)
    const r2Res = await request(app)
      .post(`/api/v1/celulas/${celId}/reunioes`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({
        data_reuniao: '2026-11-12',
        tema: 'Estudo 2',
        qtd_visitantes: 1,
        presencas: [
          { pessoa_id: m1Id, presente: true },
          { pessoa_id: m2Id, presente: true },
        ],
        recepcao_descricao: 'Recepção 2',
        recepcao_nota: 9,
        quebra_gelo_descricao: 'Quebra-gelo 2',
        quebra_gelo_nota: 9,
        musica_descricao: 'Música 2',
        musica_nota: 9,
        mensagem_descricao: 'Mensagem 2',
        mensagem_nota: 9,
        comunhao_descricao: 'Comunhão 2',
        comunhao_nota: 10,
        avaliacao_grupo_nota: 10,
        avaliacao_lider_nota: 9,
        nota_geral: 10,
        observacoes: 'Observação 2',
      });
    expect(r2Res.status).toBe(201);

    // Editar Reunião 1: ambos presentes, 1 visitante nominal, valor_total 60
    const editRes = await request(app)
      .patch(`/api/v1/celulas/${celId}/reunioes/${r1Id}`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({
        tema: 'Estudo 1 Atualizado',
        valor_total: 60,
        visitantes: [{ nome: 'Visitante Único', contato: '11988880000' }],
        presencas: [
          { pessoa_id: m1Id, presente: true },
          { pessoa_id: m2Id, presente: true },
        ],
        recepcao_descricao: 'Recepção 2',
        recepcao_nota: 9,
        quebra_gelo_descricao: 'Quebra-gelo 2',
        quebra_gelo_nota: 9,
        musica_descricao: 'Música 2',
        musica_nota: 9,
        mensagem_descricao: 'Mensagem 2',
        mensagem_nota: 9,
        comunhao_descricao: 'Comunhão 2',
        comunhao_nota: 10,
        avaliacao_grupo_nota: 10,
        avaliacao_lider_nota: 9,
        nota_geral: 10,
        observacoes: 'Observação 2',
      });
    expect(editRes.status).toBe(200);
    expect(editRes.body.data.qtd_visitantes).toBe(1);
    expect(editRes.body.data.valor_total).toBe(60);

    // Listagem retorna detalhes e totais
    const listRes = await request(app)
      .get(`/api/v1/celulas/${celId}/reunioes`)
      .set('Authorization', `Bearer ${adminLocal1Token}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(2);
    const itemEditado = listRes.body.data.find((r: { id: string }) => r.id === r1Id);
    expect(itemEditado.total_presentes).toBe(2);
    expect(itemEditado.qtd_visitantes).toBe(1);
    expect(itemEditado.total_geral).toBe(3);
    expect(itemEditado.visitantes).toHaveLength(1);
    expect(itemEditado.presencas).toHaveLength(2);

    // Métricas sem filtro (2 reuniões: 4 participantes + 2 visitantes = 6 total)
    const metAll = await request(app)
      .get(`/api/v1/celulas/${celId}/reunioes/metricas`)
      .set('Authorization', `Bearer ${adminLocal1Token}`);
    expect(metAll.status).toBe(200);
    expect(metAll.body.data.serie).toHaveLength(2);
    expect(metAll.body.data.totais).toEqual({
      participantes: 4,
      visitantes: 2,
      total: 6,
    });

    // Validações de obrigatoriedade conjunta e notas 0..10
    const semPresencaRes = await request(app)
      .post(`/api/v1/celulas/${celId}/reunioes`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({
        data_reuniao: '2026-11-19',
        presencas: [
          { pessoa_id: m1Id, presente: false },
          { pessoa_id: m2Id, presente: false },
        ],
        recepcao_descricao: 'Ok',
        recepcao_nota: 8,
        quebra_gelo_descricao: 'Ok',
        quebra_gelo_nota: 8,
        musica_descricao: 'Ok',
        musica_nota: 8,
        mensagem_descricao: 'Ok',
        mensagem_nota: 8,
        comunhao_descricao: 'Ok',
        comunhao_nota: 8,
        avaliacao_grupo_nota: 8,
        avaliacao_lider_nota: 8,
        nota_geral: 8,
        observacoes: 'Ok',
      });
    expect(semPresencaRes.status).toBe(400);

    const notaInvalidaRes = await request(app)
      .post(`/api/v1/celulas/${celId}/reunioes`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({
        data_reuniao: '2026-11-19',
        presencas: [{ pessoa_id: m1Id, presente: true }],
        recepcao_descricao: 'Ok',
        recepcao_nota: 11,
        quebra_gelo_descricao: 'Ok',
        quebra_gelo_nota: 8,
        musica_descricao: 'Ok',
        musica_nota: 8,
        mensagem_descricao: 'Ok',
        mensagem_nota: 8,
        comunhao_descricao: 'Ok',
        comunhao_nota: 8,
        avaliacao_grupo_nota: 8,
        avaliacao_lider_nota: 8,
        nota_geral: 8,
        observacoes: 'Ok',
      });
    expect(notaInvalidaRes.status).toBe(400);

    const semCamposRes = await request(app)
      .post(`/api/v1/celulas/${celId}/reunioes`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({
        data_reuniao: '2026-11-19',
        presencas: [{ pessoa_id: m1Id, presente: true }],
      });
    expect(semCamposRes.status).toBe(400);

    // Métricas filtradas por período (apenas Reunião 2)
    const metFiltered = await request(app)
      .get(`/api/v1/celulas/${celId}/reunioes/metricas`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .query({ data_inicio: '2026-11-10', data_fim: '2026-11-15' });
    expect(metFiltered.status).toBe(200);
    expect(metFiltered.body.data.serie).toHaveLength(1);
    expect(metFiltered.body.data.totais).toEqual({
      participantes: 2,
      visitantes: 1,
      total: 3,
    });
  });
});
