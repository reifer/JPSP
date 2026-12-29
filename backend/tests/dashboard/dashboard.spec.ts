import crypto from 'crypto';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';
import { shiftIsoDate, todaySaoPauloISO } from '../../src/shared/utils/timezone';

describe('Módulo Dashboards & Sync Offline (Assiduidade, Ranking, Evasão, Idempotência e RBAC)', () => {
  let igrejaAId: string;
  let adminGlobalToken: string;
  let adminAToken: string;
  let financeiroAToken: string;
  let liderAToken: string;
  let membroAToken: string;

  let celula1Id: string;
  let celula2Id: string;
  let pessoaAtencaoId: string;
  let pessoaCriticoId: string;
  let pessoaRecuperadaId: string;

  const createdPessoaIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdCelulaIds: string[] = [];
  const createdEscolaIds: string[] = [];
  const createdTurmaIds: string[] = [];

  beforeAll(async () => {
    const igRes = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE slug = 'igreja-01' LIMIT 1`
    );
    igrejaAId = igRes.rows[0]!.id;

    const senhaHash = await bcrypt.hash('Dash@12345', 10);

    const createUser = async (nome: string, email: string, papel: string) => {
      const pRes = await pool.query<{ id: string }>(
        `INSERT INTO pessoas (igreja_id, nome_completo, email, telefone, genero, status, lgpd_consent)
         VALUES ($1, $2, $3, '+5511999990001', 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
        [igrejaAId, nome, email]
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
        [userId, igrejaAId, papel]
      );
      return { pessoaId, userId };
    };

    await createUser('Admin Dash A', 'dash.admin.a@teste.org', 'ADMIN_LOCAL');
    const financeiro = await createUser('Financeiro Dash A', 'dash.fin.a@teste.org', 'MEMBRO');
    await pool.query(
      `INSERT INTO igreja_designacoes (igreja_id, pessoa_id, tipo_designacao, ativo)
       VALUES ($1, $2, 'FINANCEIRO', TRUE)`,
      [igrejaAId, financeiro.pessoaId]
    );
    const lider = await createUser('Lider Dash A', 'dash.lider.a@teste.org', 'LIDER_CELULA');
    await createUser('Membro Dash A', 'dash.membro.a@teste.org', 'MEMBRO');

    // Criar 3 jovens para testar Radar de Evasão (3 faltas, 5 faltas, recuperado)
    const jovensIds: string[] = [];
    for (const nome of ['Jovem Atenção 3', 'Jovem Crítico 5', 'Jovem Recuperado']) {
      const p = await pool.query<{ id: string }>(
        `INSERT INTO pessoas (igreja_id, nome_completo, telefone, genero, status, lgpd_consent)
         VALUES ($1, $2, '+5511988887777', 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
        [igrejaAId, nome]
      );
      createdPessoaIds.push(p.rows[0]!.id);
      jovensIds.push(p.rows[0]!.id);
    }
    pessoaAtencaoId = jovensIds[0]!;
    pessoaCriticoId = jovensIds[1]!;
    pessoaRecuperadaId = jovensIds[2]!;

    // Criar 2 células; líder lidera apenas celula1Id
    const c1 = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome, status) VALUES ($1, 'Célula Dash 1', 'ATIVO') RETURNING id`,
      [igrejaAId]
    );
    celula1Id = c1.rows[0]!.id;
    createdCelulaIds.push(celula1Id);

    const c2 = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome, status) VALUES ($1, 'Célula Dash 2', 'ATIVO') RETURNING id`,
      [igrejaAId]
    );
    celula2Id = c2.rows[0]!.id;
    createdCelulaIds.push(celula2Id);

    // Vincular líder e os 3 jovens à celula1Id
    await pool.query(
      `INSERT INTO celula_membros (igreja_id, celula_id, pessoa_id, funcao, ativo)
       VALUES ($1, $2, $3, 'LIDER', TRUE),
              ($1, $2, $4, 'MEMBRO', TRUE),
              ($1, $2, $5, 'MEMBRO', TRUE),
              ($1, $2, $6, 'MEMBRO', TRUE)`,
      [igrejaAId, celula1Id, lider.pessoaId, pessoaAtencaoId, pessoaCriticoId, pessoaRecuperadaId]
    );

    const [lG, lA, lF, lL, lM] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ email_login: 'admin@jovenspsp.org.br', senha: 'Admin@JPSP2026' }),
      request(app).post('/api/v1/auth/login').send({ email_login: 'dash.admin.a@teste.org', senha: 'Dash@12345' }),
      request(app).post('/api/v1/auth/login').send({ email_login: 'dash.fin.a@teste.org', senha: 'Dash@12345' }),
      request(app).post('/api/v1/auth/login').send({ email_login: 'dash.lider.a@teste.org', senha: 'Dash@12345' }),
      request(app).post('/api/v1/auth/login').send({ email_login: 'dash.membro.a@teste.org', senha: 'Dash@12345' }),
    ]);

    adminGlobalToken = lG.body.access_token;
    adminAToken = lA.body.access_token;
    financeiroAToken = lF.body.access_token;
    liderAToken = lL.body.access_token;
    membroAToken = lM.body.access_token;
  });

  afterAll(async () => {
    if (createdTurmaIds.length > 0) {
      await pool.query(`DELETE FROM ensino_turma_matriculas WHERE turma_id = ANY($1::uuid[])`, [createdTurmaIds]);
      await pool.query(`DELETE FROM ensino_turmas WHERE id = ANY($1::uuid[])`, [createdTurmaIds]);
    }
    if (createdEscolaIds.length > 0) {
      await pool.query(`DELETE FROM ensino_escolas WHERE id = ANY($1::uuid[])`, [createdEscolaIds]);
    }
    if (createdCelulaIds.length > 0) {
      await pool.query(`DELETE FROM celula_reunioes WHERE celula_id = ANY($1::uuid[])`, [createdCelulaIds]);
      await pool.query(`DELETE FROM celula_membros WHERE celula_id = ANY($1::uuid[])`, [createdCelulaIds]);
      await pool.query(`DELETE FROM celulas WHERE id = ANY($1::uuid[])`, [createdCelulaIds]);
    }
    if (createdUserIds.length > 0) {
      await pool.query(`DELETE FROM audit_logs WHERE usuario_id = ANY($1::uuid[])`, [createdUserIds]);
      await pool.query(`DELETE FROM usuario_papeis WHERE usuario_id = ANY($1::uuid[])`, [createdUserIds]);
      await pool.query(`DELETE FROM usuarios WHERE id = ANY($1::uuid[])`, [createdUserIds]);
    }
    if (createdPessoaIds.length > 0) {
      await pool.query(`DELETE FROM igreja_designacoes WHERE pessoa_id = ANY($1::uuid[])`, [createdPessoaIds]);
      await pool.query(`DELETE FROM pessoas WHERE id = ANY($1::uuid[])`, [createdPessoaIds]);
    }
    await pool.end();
  });

  it('deve retornar assiduidade null quando denominador = 0 e respeitar bloqueios RBAC (403)', async () => {
    // Divisão por zero -> null
    const emptyCel = await request(app)
      .get(`/api/v1/dashboard/celula/${celula1Id}?periodo=30d`)
      .set('Authorization', `Bearer ${liderAToken}`);
    expect(emptyCel.status).toBe(200);
    expect(emptyCel.body.data.kpis.assiduidade_celula_pct).toBeNull();

    // ADMIN_LOCAL bloqueado no dashboard do Presbitério
    const localPresb = await request(app)
      .get('/api/v1/dashboard/presbiterio')
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(localPresb.status).toBe(403);

    // LIDER_CELULA bloqueado no dashboard da igreja e em célula que não lidera
    const liderIgreja = await request(app)
      .get('/api/v1/dashboard/igreja')
      .set('Authorization', `Bearer ${liderAToken}`);
    expect(liderIgreja.status).toBe(403);

    const liderOutraCelula = await request(app)
      .get(`/api/v1/dashboard/celula/${celula2Id}`)
      .set('Authorization', `Bearer ${liderAToken}`);
    expect(liderOutraCelula.status).toBe(403);

    // MEMBRO bloqueado
    const membroIgreja = await request(app)
      .get('/api/v1/dashboard/igreja')
      .set('Authorization', `Bearer ${membroAToken}`);
    expect(membroIgreja.status).toBe(403);

    // Período custom > 366 dias -> 400
    const badPeriodo = await request(app)
      .get(`/api/v1/dashboard/celula/${celula1Id}?periodo=custom&data_inicio=2025-01-01&data_fim=2026-12-01`)
      .set('Authorization', `Bearer ${liderAToken}`);
    expect(badPeriodo.status).toBe(400);
  });

  it('deve sincronizar reuniões offline de forma idempotente, calcular assiduidade, ranking e radar de evasão (3 e 5 faltas)', async () => {
    const todayIso = todaySaoPauloISO();
    const daysAgo = (n: number) => shiftIsoDate(todayIso, -n);

    // 5 reuniões consecutivas:
    // - pessoaCriticoId: 5 faltas seguidas
    // - pessoaAtencaoId: presente na mais antiga (25d), 3 faltas nas últimas 3? Vamos fazer 5 reuniões:
    //   25d(P), 20d(P), 15d(F), 10d(F), 5d(F) -> 3 faltas consecutivas recentes!
    // - pessoaRecuperadaId: 25d(F), 20d(F), 15d(F), 10d(F), 5d(P) -> 0 faltas recentes!
    const reunioesPayload = [
      {
        local_id: crypto.randomUUID(),
        data_reuniao: daysAgo(25),
        tema: 'Encontro 1',
        qtd_visitantes: 1,
        presencas: [
          { pessoa_id: pessoaCriticoId, presente: false },
          { pessoa_id: pessoaAtencaoId, presente: true },
          { pessoa_id: pessoaRecuperadaId, presente: false },
        ],
        criado_em: new Date().toISOString(),
      },
      {
        local_id: crypto.randomUUID(),
        data_reuniao: daysAgo(20),
        tema: 'Encontro 2',
        qtd_visitantes: 0,
        presencas: [
          { pessoa_id: pessoaCriticoId, presente: false },
          { pessoa_id: pessoaAtencaoId, presente: true },
          { pessoa_id: pessoaRecuperadaId, presente: false },
        ],
        criado_em: new Date().toISOString(),
      },
      {
        local_id: crypto.randomUUID(),
        data_reuniao: daysAgo(15),
        tema: 'Encontro 3',
        qtd_visitantes: 2,
        presencas: [
          { pessoa_id: pessoaCriticoId, presente: false },
          { pessoa_id: pessoaAtencaoId, presente: false },
          { pessoa_id: pessoaRecuperadaId, presente: false },
        ],
        criado_em: new Date().toISOString(),
      },
      {
        local_id: crypto.randomUUID(),
        data_reuniao: daysAgo(10),
        tema: 'Encontro 4',
        qtd_visitantes: 0,
        presencas: [
          { pessoa_id: pessoaCriticoId, presente: false },
          { pessoa_id: pessoaAtencaoId, presente: false },
          { pessoa_id: pessoaRecuperadaId, presente: false },
        ],
        criado_em: new Date().toISOString(),
      },
      {
        local_id: crypto.randomUUID(),
        data_reuniao: daysAgo(5),
        tema: 'Encontro 5',
        qtd_visitantes: 1,
        presencas: [
          { pessoa_id: pessoaCriticoId, presente: false },
          { pessoa_id: pessoaAtencaoId, presente: false },
          { pessoa_id: pessoaRecuperadaId, presente: true },
        ],
        criado_em: new Date().toISOString(),
      },
    ];

    // 1ª sincronização
    const sync1 = await request(app)
      .post(`/api/v1/celulas/${celula1Id}/reunioes/sync`)
      .set('Authorization', `Bearer ${liderAToken}`)
      .send({ reunioes: reunioesPayload });
    expect(sync1.status).toBe(200);
    expect(sync1.body.data.sincronizadas).toBe(5);
    expect(sync1.body.data.ja_existentes).toBe(0);

    // 2ª sincronização (idempotente)
    const sync2 = await request(app)
      .post(`/api/v1/celulas/${celula1Id}/reunioes/sync`)
      .set('Authorization', `Bearer ${liderAToken}`)
      .send({ reunioes: reunioesPayload });
    expect(sync2.status).toBe(200);
    expect(sync2.body.data.sincronizadas).toBe(0);
    expect(sync2.body.data.ja_existentes).toBe(5);

    // Consultar dashboard da célula
    const dashRes = await request(app)
      .get(`/api/v1/dashboard/celula/${celula1Id}?periodo=30d`)
      .set('Authorization', `Bearer ${liderAToken}`);
    expect(dashRes.status).toBe(200);

    const { kpis, ranking_mais_presentes, radar_evasao } = dashRes.body.data;
    // 3 presenças em 15 chamadas = 20.00%
    expect(kpis.assiduidade_celula_pct).toBe(20);

    // Ranking: pessoaAtencaoId (2 presenças) > pessoaRecuperadaId (1 presença); pessoaCriticoId (0) fora
    expect(ranking_mais_presentes).toHaveLength(2);
    expect(ranking_mais_presentes[0].pessoa_id).toBe(pessoaAtencaoId);
    expect(ranking_mais_presentes[1].pessoa_id).toBe(pessoaRecuperadaId);

    // Radar de Evasão: pessoaCriticoId (5 -> CRITICO), pessoaAtencaoId (3 -> ATENCAO), pessoaRecuperadaId fora
    expect(radar_evasao).toHaveLength(2);
    const crit = radar_evasao.find((r: { pessoa_id: string }) => r.pessoa_id === pessoaCriticoId);
    const aten = radar_evasao.find((r: { pessoa_id: string }) => r.pessoa_id === pessoaAtencaoId);
    expect(crit.faltas_consecutivas).toBe(5);
    expect(crit.nivel_alerta).toBe('CRITICO');
    expect(aten.faltas_consecutivas).toBe(3);
    expect(aten.nivel_alerta).toBe('ATENCAO');
  });

  it('API-01: deve retornar 200 OK em GET /dashboard/igreja para ADMIN_LOCAL, FINANCEIRO e ADMIN_GLOBAL (LOCAL) com alunos_ensino_ativos alinhado ao status_turma_enum', async () => {
    const baselineRes = await request(app)
      .get('/api/v1/dashboard/igreja?periodo=30d')
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(baselineRes.status).toBe(200);
    const baselineAlunos = Number(baselineRes.body.data.kpis.alunos_ensino_ativos);

    const escolaRes = await pool.query<{ id: string }>(
      `INSERT INTO ensino_escolas (escopo, igreja_id, nome)
       VALUES ('LOCAL', $1, 'Escola Dash API-01') RETURNING id`,
      [igrejaAId]
    );
    const escolaId = escolaRes.rows[0]!.id;
    createdEscolaIds.push(escolaId);

    const [tPrep, tAnd, tFin, tDel] = await Promise.all([
      pool.query<{ id: string }>(
        `INSERT INTO ensino_turmas (escopo, igreja_id, escola_id, nome, status)
         VALUES ('LOCAL', $1, $2, 'Turma Preparando', 'PREPARANDO') RETURNING id`,
        [igrejaAId, escolaId]
      ),
      pool.query<{ id: string }>(
        `INSERT INTO ensino_turmas (escopo, igreja_id, escola_id, nome, status)
         VALUES ('LOCAL', $1, $2, 'Turma Em Andamento', 'EM_ANDAMENTO') RETURNING id`,
        [igrejaAId, escolaId]
      ),
      pool.query<{ id: string }>(
        `INSERT INTO ensino_turmas (escopo, igreja_id, escola_id, nome, status)
         VALUES ('LOCAL', $1, $2, 'Turma Finalizada', 'FINALIZADA') RETURNING id`,
        [igrejaAId, escolaId]
      ),
      pool.query<{ id: string }>(
        `INSERT INTO ensino_turmas (escopo, igreja_id, escola_id, nome, status, deleted_at)
         VALUES ('LOCAL', $1, $2, 'Turma Deletada', 'EM_ANDAMENTO', NOW()) RETURNING id`,
        [igrejaAId, escolaId]
      ),
    ]);
    const turmaPrepId = tPrep.rows[0]!.id;
    const turmaAndId = tAnd.rows[0]!.id;
    const turmaFinId = tFin.rows[0]!.id;
    const turmaDelId = tDel.rows[0]!.id;
    createdTurmaIds.push(turmaPrepId, turmaAndId, turmaFinId, turmaDelId);

    // Matrículas:
    // - pessoaAtencaoId: ATIVO em PREPARANDO (conta +1)
    // - pessoaCriticoId: ATIVO em EM_ANDAMENTO (conta +1)
    // - pessoaRecuperadaId: EVADIDO em EM_ANDAMENTO + ATIVO em FINALIZADA + ATIVO em deletada (não conta)
    await pool.query(
      `INSERT INTO ensino_turma_matriculas (turma_id, pessoa_id, igreja_id, papel, status_matricula)
       VALUES ($1, $5, $8, 'ALUNO', 'ATIVO'),
              ($2, $6, $8, 'ALUNO', 'ATIVO'),
              ($2, $7, $8, 'ALUNO', 'EVADIDO'),
              ($3, $7, $8, 'ALUNO', 'ATIVO'),
              ($4, $7, $8, 'ALUNO', 'ATIVO')`,
      [
        turmaPrepId,
        turmaAndId,
        turmaFinId,
        turmaDelId,
        pessoaAtencaoId,
        pessoaCriticoId,
        pessoaRecuperadaId,
        igrejaAId,
      ]
    );

    const [adminRes, finRes, globalLocalRes] = await Promise.all([
      request(app)
        .get('/api/v1/dashboard/igreja?periodo=30d')
        .set('Authorization', `Bearer ${adminAToken}`),
      request(app)
        .get('/api/v1/dashboard/igreja?periodo=30d')
        .set('Authorization', `Bearer ${financeiroAToken}`),
      request(app)
        .get('/api/v1/dashboard/igreja?periodo=30d')
        .set('Authorization', `Bearer ${adminGlobalToken}`)
        .set('X-Context-Modo', 'LOCAL')
        .set('X-Context-Igreja-Id', igrejaAId),
    ]);

    expect(adminRes.status).toBe(200);
    expect(finRes.status).toBe(200);
    expect(globalLocalRes.status).toBe(200);

    expect(adminRes.body.data.kpis.alunos_ensino_ativos).toBe(baselineAlunos + 2);
    expect(finRes.body.data.kpis.alunos_ensino_ativos).toBe(baselineAlunos + 2);
    expect(globalLocalRes.body.data.kpis.alunos_ensino_ativos).toBe(baselineAlunos + 2);
  });
});
