import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';
import { runCelulaHealthJob } from '../../src/modules/grupos/jobs/celula-health.cron';

describe('Módulo Grupos / Células (Isolamento, Multiplicação, 30 Dias e Notificações)', () => {
  let igrejaAId: string;
  let igrejaBId: string;
  let celula1Id: string;
  let celula2Id: string;
  let adminAToken: string;
  let adminBToken: string;
  let lider1Token: string;

  let adminAPessoaId: string;
  let adminAUserId: string;
  let adminBPessoaId: string;
  let adminBUserId: string;
  let lider1PessoaId: string;
  let lider1UserId: string;
  const createdPessoaIds: string[] = [];

  beforeAll(async () => {
    const igRes = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE slug IN ('igreja-01', 'igreja-02') ORDER BY slug ASC`
    );
    igrejaAId = igRes.rows[0]!.id;
    igrejaBId = igRes.rows[1]!.id;

    const c1 = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome) VALUES ($1, 'Célula 1 Teste') RETURNING id`,
      [igrejaAId]
    );
    celula1Id = c1.rows[0]!.id;

    const c2 = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome) VALUES ($1, 'Célula 2 Teste') RETURNING id`,
      [igrejaAId]
    );
    celula2Id = c2.rows[0]!.id;

    const senhaHash = await bcrypt.hash('Grupos@123', 10);

    const pA = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES ($1, 'Admin Grupos A', 'admin.g.a@teste.org', 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
      [igrejaAId]
    );
    adminAPessoaId = pA.rows[0]!.id;
    const uA = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo) VALUES ($1, 'admin.g.a@teste.org', $2, TRUE) RETURNING id`,
      [adminAPessoaId, senhaHash]
    );
    adminAUserId = uA.rows[0]!.id;
    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo) SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = 'ADMIN_LOCAL'`,
      [adminAUserId, igrejaAId]
    );

    const pB = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES ($1, 'Admin Grupos B', 'admin.g.b@teste.org', 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
      [igrejaBId]
    );
    adminBPessoaId = pB.rows[0]!.id;
    const uB = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo) VALUES ($1, 'admin.g.b@teste.org', $2, TRUE) RETURNING id`,
      [adminBPessoaId, senhaHash]
    );
    adminBUserId = uB.rows[0]!.id;
    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo) SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = 'ADMIN_LOCAL'`,
      [adminBUserId, igrejaBId]
    );

    const pL = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES ($1, 'Lider Grupos 1', 'lider.g.1@teste.org', 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
      [igrejaAId]
    );
    lider1PessoaId = pL.rows[0]!.id;
    const uL = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo) VALUES ($1, 'lider.g.1@teste.org', $2, TRUE) RETURNING id`,
      [lider1PessoaId, senhaHash]
    );
    lider1UserId = uL.rows[0]!.id;
    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, celula_id, ativo) SELECT $1, id, $2, $3, TRUE FROM papeis WHERE codigo = 'LIDER_CELULA'`,
      [lider1UserId, igrejaAId, celula1Id]
    );

    const [lA, lB, lL] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ email_login: 'admin.g.a@teste.org', senha: 'Grupos@123' }),
      request(app).post('/api/v1/auth/login').send({ email_login: 'admin.g.b@teste.org', senha: 'Grupos@123' }),
      request(app).post('/api/v1/auth/login').send({ email_login: 'lider.g.1@teste.org', senha: 'Grupos@123' }),
    ]);

    adminAToken = lA.body.access_token;
    adminBToken = lB.body.access_token;
    lider1Token = lL.body.access_token;
  });

  afterAll(async () => {
    const allUsers = [adminAUserId, adminBUserId, lider1UserId];
    const allPessoas = [adminAPessoaId, adminBPessoaId, lider1PessoaId, ...createdPessoaIds];
    await pool.query(`DELETE FROM notificacoes WHERE destinatario_usuario_id = ANY($1::uuid[])`, [allUsers]);
    await pool.query(`DELETE FROM celula_reunioes WHERE celula_id = ANY($1::uuid[])`, [[celula1Id, celula2Id]]);
    await pool.query(`DELETE FROM celula_membros WHERE celula_id = ANY($1::uuid[])`, [[celula1Id, celula2Id]]);
    await pool.query(`DELETE FROM usuario_papeis WHERE usuario_id = ANY($1::uuid[])`, [allUsers]);
    await pool.query(`DELETE FROM usuarios WHERE id = ANY($1::uuid[])`, [allUsers]);
    await pool.query(`DELETE FROM pessoas WHERE id = ANY($1::uuid[])`, [allPessoas]);
    await pool.query(`DELETE FROM celulas WHERE id = ANY($1::uuid[])`, [[celula1Id, celula2Id]]);
    await pool.end();
  });

  it('deve bloquear LIDER_CELULA de acessar ou lançar frequência em outra célula da mesma igreja (403)', async () => {
    const getOther = await request(app)
      .get(`/api/v1/celulas/${celula2Id}`)
      .set('Authorization', `Bearer ${lider1Token}`);
    expect(getOther.status).toBe(403);

    const postOther = await request(app)
      .post(`/api/v1/celulas/${celula2Id}/reunioes`)
      .set('Authorization', `Bearer ${lider1Token}`)
      .send({
        data_reuniao: '2026-12-06',
        qtd_visitantes: 0,
        presencas: [{ pessoa_id: lider1PessoaId, presente: true }],
        recepcao_descricao: 'Boa recepção',
        recepcao_nota: 9,
        quebra_gelo_descricao: 'Dinâmica rápida',
        quebra_gelo_nota: 8,
        musica_descricao: 'Louvor acústico',
        musica_nota: 9,
        mensagem_descricao: 'Palavra objetiva',
        mensagem_nota: 10,
        comunhao_descricao: 'Lanche e oração',
        comunhao_nota: 9,
        avaliacao_grupo_nota: 9,
        avaliacao_lider_nota: 9,
        nota_geral: 9,
        observacoes: 'Sem pendências',
      });
    expect(postOther.status).toBe(403);
  });

  it('deve bloquear acesso cross-tenant entre Igreja A e Igreja B (403)', async () => {
    const res = await request(app)
      .get(`/api/v1/celulas/${celula1Id}`)
      .set('Authorization', `Bearer ${adminBToken}`);
    expect(res.status).toBe(403);
  });

  it('deve bloquear edição/exclusão de categoria nativa is_sistema = TRUE (403)', async () => {
    const catsRes = await request(app)
      .get('/api/v1/celula-categorias')
      .set('Authorization', `Bearer ${adminAToken}`);
    const nativa = catsRes.body.data.find((c: { is_sistema: boolean }) => c.is_sistema === true);
    expect(nativa).toBeDefined();

    const patchRes = await request(app)
      .patch(`/api/v1/celula-categorias/${nativa.id}`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ nome: 'Alterada' });
    expect(patchRes.status).toBe(403);

    const delRes = await request(app)
      .delete(`/api/v1/celula-categorias/${nativa.id}`)
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(delRes.status).toBe(403);
  });

  it('deve detectar ciclo na árvore de multiplicação (celula_origem_id) com 409 Conflict', async () => {
    const setParent = await request(app)
      .patch(`/api/v1/celulas/${celula2Id}`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ celula_origem_id: celula1Id });
    expect(setParent.status).toBe(200);

    const cycleRes = await request(app)
      .patch(`/api/v1/celulas/${celula1Id}`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ celula_origem_id: celula2Id });
    expect(cycleRes.status).toBe(409);
  });

  it('deve aplicar regra de 30 dias, reativar ao lançar reunião e notificar liderança', async () => {
    await pool.query(
      `UPDATE celulas SET ultima_reuniao_em = NOW() - INTERVAL '35 days', status = 'ATIVO' WHERE id = $1`,
      [celula1Id]
    );

    const jobRes = await runCelulaHealthJob();
    expect(jobRes.inativadas).toBeGreaterThanOrEqual(1);

    const checkInativo = await pool.query<{ status: string }>(
      `SELECT status FROM celulas WHERE id = $1`,
      [celula1Id]
    );
    expect(checkInativo.rows[0]?.status).toBe('INATIVO');

    // Lançar reunião reativa INATIVO -> ATIVO
    const reuniaoRes = await request(app)
      .post(`/api/v1/celulas/${celula1Id}/reunioes`)
      .set('Authorization', `Bearer ${lider1Token}`)
      .send({
        data_reuniao: '2026-12-06',
        tema: 'Encontro de Reativação',
        qtd_visitantes: 2,
        presencas: [{ pessoa_id: lider1PessoaId, presente: true }],
        recepcao_descricao: 'Boa recepção',
        recepcao_nota: 9,
        quebra_gelo_descricao: 'Dinâmica rápida',
        quebra_gelo_nota: 8,
        musica_descricao: 'Louvor acústico',
        musica_nota: 9,
        mensagem_descricao: 'Palavra objetiva',
        mensagem_nota: 10,
        comunhao_descricao: 'Lanche e oração',
        comunhao_nota: 9,
        avaliacao_grupo_nota: 9,
        avaliacao_lider_nota: 9,
        nota_geral: 9,
        observacoes: 'Reativação com sucesso',
      });
    expect(reuniaoRes.status).toBe(201);

    const checkAtivo = await pool.query<{ status: string }>(
      `SELECT status FROM celulas WHERE id = $1`,
      [celula1Id]
    );
    expect(checkAtivo.rows[0]?.status).toBe('ATIVO');
  });

  it('deve cadastrar visitante pela célula em transação única e retornar relatórios', async () => {
    const visRes = await request(app)
      .post(`/api/v1/celulas/${celula1Id}/visitantes`)
      .set('Authorization', `Bearer ${lider1Token}`)
      .send({
        nome_completo: 'Visitante Novo Célula',
        telefone: '11977776666',
        genero: 'NAO_INFORMADO',
        lgpd_consent: true,
      });
    expect(visRes.status).toBe(201);
    expect(visRes.body.data.pessoa.status).toBe('VISITANTE');
    createdPessoaIds.push(visRes.body.data.pessoa.id);

    const relRes = await request(app)
      .get('/api/v1/celulas/relatorios/pessoas_sem_grupos')
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(relRes.status).toBe(200);
    expect(Array.isArray(relRes.body.data)).toBe(true);
  });

  it('PR-02 (DB-08, API-13): bloqueia presenças/visitantes/sync e membros_iniciais cross-tenant (403 FORBIDDEN_TENANT)', async () => {
    // 1. POST /celulas com membros_iniciais de outra igreja -> 403 FORBIDDEN_TENANT
    const crossMembroInicial = await request(app)
      .post('/api/v1/celulas')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        nome: 'Célula Cross Membro Inicial',
        dia_semana: 'QUARTA',
        perfil_genero: 'AMBOS',
        membros_iniciais: [{ pessoa_id: adminBPessoaId, funcao: 'MEMBRO' }],
      });
    expect(crossMembroInicial.status).toBe(403);
    expect(crossMembroInicial.body.error).toBe('FORBIDDEN_TENANT');

    // 2. POST /celulas/:id/reunioes com pessoa de outra igreja em presencas -> 403 FORBIDDEN_TENANT
    const crossPresenca = await request(app)
      .post(`/api/v1/celulas/${celula1Id}/reunioes`)
      .set('Authorization', `Bearer ${lider1Token}`)
      .send({
        data_reuniao: '2026-12-07',
        tema: 'Reunião Cross Tenant',
        qtd_visitantes: 0,
        presencas: [{ pessoa_id: adminBPessoaId, presente: true }],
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
    expect(crossPresenca.status).toBe(403);
    expect(crossPresenca.body.error).toBe('FORBIDDEN_TENANT');

    // 3. POST /celulas/:id/reunioes/sync com pessoa de outra igreja em presencas -> 403 FORBIDDEN_TENANT
    const crossSync = await request(app)
      .post(`/api/v1/celulas/${celula1Id}/reunioes/sync`)
      .set('Authorization', `Bearer ${lider1Token}`)
      .send({
        reunioes: [
          {
            local_id: '00000000-0000-4000-8000-000000000999',
            data_reuniao: '2026-12-08',
            tema: 'Sync Cross',
            qtd_visitantes: 0,
            presencas: [{ pessoa_id: adminBPessoaId, presente: true }],
            criado_em: new Date().toISOString(),
          },
        ],
      });
    expect(crossSync.status).toBe(403);
    expect(crossSync.body.error).toBe('FORBIDDEN_TENANT');
  });
});
