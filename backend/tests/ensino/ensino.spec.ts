import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';
import { runAcompanhamentosAtrasoJob } from '../../src/modules/ensino/jobs/acompanhamento-atraso.cron';

describe('Módulo Ensino (Escopo Híbrido, Matrículas, Transferência, Acompanhamentos e Push)', () => {
  let igrejaAId: string;
  let igrejaBId: string;
  let adminGlobalToken: string;
  let adminAToken: string;

  let adminAPessoaId: string;
  let adminAUserId: string;
  let jovemAPessoaId: string;
  let jovemBPessoaId: string;

  let escolaGlobalId: string;
  let turmaGlobalId: string;
  let estudoGlobalId: string;
  let acompId: string;

  beforeAll(async () => {
    const igRes = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE slug IN ('igreja-01', 'igreja-02') ORDER BY slug ASC`
    );
    igrejaAId = igRes.rows[0]!.id;
    igrejaBId = igRes.rows[1]!.id;

    const senhaHash = await bcrypt.hash('Ensino@123', 10);

    const pA = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES ($1, 'Admin Ensino A', 'admin.ens.a@teste.org', 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
      [igrejaAId]
    );
    adminAPessoaId = pA.rows[0]!.id;
    const uA = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo) VALUES ($1, 'admin.ens.a@teste.org', $2, TRUE) RETURNING id`,
      [adminAPessoaId, senhaHash]
    );
    adminAUserId = uA.rows[0]!.id;
    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo) SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = 'ADMIN_LOCAL'`,
      [adminAUserId, igrejaAId]
    );

    const pJA = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, genero, status, lgpd_consent)
       VALUES ($1, 'Jovem Ensino A', 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
      [igrejaAId]
    );
    jovemAPessoaId = pJA.rows[0]!.id;

    const pJB = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, genero, status, lgpd_consent)
       VALUES ($1, 'Jovem Ensino B', 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
      [igrejaBId]
    );
    jovemBPessoaId = pJB.rows[0]!.id;

    const [lG, lA] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ email_login: 'admin@jovenspsp.org.br', senha: 'Admin@JPSP2026' }),
      request(app).post('/api/v1/auth/login').send({ email_login: 'admin.ens.a@teste.org', senha: 'Ensino@123' }),
    ]);
    adminGlobalToken = lG.body.access_token;
    adminAToken = lA.body.access_token;
  });

  afterAll(async () => {
    const allPessoas = [adminAPessoaId, jovemAPessoaId, jovemBPessoaId];
    if (acompId) {
      await pool.query(`DELETE FROM ensino_acompanhamentos WHERE id = $1`, [acompId]);
    }
    if (turmaGlobalId) {
      await pool.query(`DELETE FROM ensino_turmas WHERE id = $1`, [turmaGlobalId]);
    }
    if (escolaGlobalId) {
      await pool.query(`DELETE FROM ensino_escolas WHERE id = $1`, [escolaGlobalId]);
    }
    if (estudoGlobalId) {
      await pool.query(`DELETE FROM ensino_estudos WHERE id = $1`, [estudoGlobalId]);
    }
    await pool.query(`DELETE FROM pessoa_transferencias WHERE pessoa_id = ANY($1::uuid[])`, [allPessoas]);
    await pool.query(`DELETE FROM usuario_papeis WHERE usuario_id = $1`, [adminAUserId]);
    await pool.query(`DELETE FROM usuarios WHERE id = $1`, [adminAUserId]);
    await pool.query(`DELETE FROM pessoas WHERE id = ANY($1::uuid[])`, [allPessoas]);
    await pool.end();
  });

  it('deve publicar estudo global, bloquear mutação local (403), e matricular jovem local em turma PRESBITERIO', async () => {
    const estRes = await request(app)
      .post('/api/v1/ensino/estudos')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO')
      .send({
        escopo: 'PRESBITERIO',
        titulo: 'Série Lighthouse 01',
        conteudo_html: '<p>Conteúdo do estudo</p>',
      });
    expect(estRes.status).toBe(201);
    estudoGlobalId = estRes.body.data.id;

    // ADMIN_LOCAL recebe 403 ao editar estudo PRESBITERIO
    const editLocal = await request(app)
      .patch(`/api/v1/ensino/estudos/${estudoGlobalId}`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ titulo: 'Hack' });
    expect(editLocal.status).toBe(403);

    // Escola + Turma PRESBITERIO
    const escRes = await request(app)
      .post('/api/v1/ensino/escolas')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO')
      .send({ escopo: 'PRESBITERIO', nome: 'Escola Teológica PSP' });
    expect(escRes.status).toBe(201);
    escolaGlobalId = escRes.body.data.id;

    const turRes = await request(app)
      .post('/api/v1/ensino/turmas')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO')
      .send({
        escopo: 'PRESBITERIO',
        escola_id: escolaGlobalId,
        nome: 'Turma 2026',
        status: 'EM_ANDAMENTO',
      });
    expect(turRes.status).toBe(201);
    turmaGlobalId = turRes.body.data.id;

    // Bloqueio 409 ao tentar arquivar escola com turma ativa
    const delEscola = await request(app)
      .delete(`/api/v1/ensino/escolas/${escolaGlobalId}`)
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO');
    expect(delEscola.status).toBe(409);

    // ADMIN_LOCAL matricula jovem A (própria igreja) -> 201
    const matA = await request(app)
      .post(`/api/v1/ensino/turmas/${turmaGlobalId}/matriculas`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ pessoa_id: jovemAPessoaId, papel: 'ALUNO' });
    expect(matA.status).toBe(201);

    // ADMIN_LOCAL tenta matricular jovem B (outra igreja) -> 403
    const matB = await request(app)
      .post(`/api/v1/ensino/turmas/${turmaGlobalId}/matriculas`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ pessoa_id: jovemBPessoaId, papel: 'ALUNO' });
    expect(matB.status).toBe(403);

    // Transferência do jovem A para Igreja B preserva matrícula
    const transf = await request(app)
      .post(`/api/v1/pessoas/${jovemAPessoaId}/transferir`)
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO')
      .send({ igreja_destino_id: igrejaBId, motivo: 'Transferência teste ensino' });
    expect(transf.status).toBe(200);

    const matCheck = await pool.query(
      `SELECT 1 FROM ensino_turma_matriculas WHERE turma_id = $1 AND pessoa_id = $2`,
      [turmaGlobalId, jovemAPessoaId]
    );
    expect(matCheck.rowCount).toBe(1);
  });

  it('deve bloquear matrícula em turma FINALIZADA (409) e transicionar acompanhamentos para CONCLUIDO/ATRASADO', async () => {
    await request(app)
      .patch(`/api/v1/ensino/turmas/${turmaGlobalId}`)
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO')
      .send({ status: 'FINALIZADA' });

    const matFin = await request(app)
      .post(`/api/v1/ensino/turmas/${turmaGlobalId}/matriculas`)
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO')
      .send({ pessoa_id: jovemBPessoaId, papel: 'ALUNO' });
    expect(matFin.status).toBe(409);

    // Acompanhamento com data_limite vencida -> ATRASADO via job
    const acompRes = await request(app)
      .post('/api/v1/ensino/acompanhamentos')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        titulo: 'Discipulado Inicial',
        progresso_percentual: 50,
        data_limite: '2026-01-01',
        participantes: [{ pessoa_id: adminAPessoaId, papel: 'MEMBRO' }],
      });
    expect(acompRes.status).toBe(201);
    acompId = acompRes.body.data.id;

    const updatedCount = await runAcompanhamentosAtrasoJob(new Date('2026-12-06'));
    expect(updatedCount).toBeGreaterThanOrEqual(1);

    // Atualizar para 100% -> CONCLUIDO automático
    const conclRes = await request(app)
      .patch(`/api/v1/ensino/acompanhamentos/${acompId}`)
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({ progresso_percentual: 100 });
    expect(conclRes.status).toBe(200);
    expect(conclRes.body.data.status).toBe('CONCLUIDO');
  });

  it('PR-02 (API-03, API-13): bloqueia createTurma/updateMatricula/deleteMatricula e acompanhamentos cross-tenant ou fora da célula (403)', async () => {
    const ts = Date.now();
    const senhaHash = await bcrypt.hash('EnsPr02@123', 10);

    // Criar escola LOCAL na Igreja B
    const escBRes = await pool.query<{ id: string }>(
      `INSERT INTO ensino_escolas (escopo, igreja_id, nome) VALUES ('LOCAL', $1, $2) RETURNING id`,
      [igrejaBId, `Escola Local B ${ts}`]
    );
    const escolaLocalBId = escBRes.rows[0]!.id;

    // Criar turma PRESBITERIO aberta e matricular jovem B (Igreja B) via ADMIN_GLOBAL
    const turPresb2 = await request(app)
      .post('/api/v1/ensino/turmas')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO')
      .send({
        escopo: 'PRESBITERIO',
        escola_id: escolaGlobalId,
        nome: `Turma Presb PR02 ${ts}`,
        status: 'EM_ANDAMENTO',
      });
    expect(turPresb2.status).toBe(201);
    const turmaPresb2Id = turPresb2.body.data.id as string;

    const matBGlobal = await request(app)
      .post(`/api/v1/ensino/turmas/${turmaPresb2Id}/matriculas`)
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO')
      .send({ pessoa_id: jovemBPessoaId, papel: 'ALUNO' });
    expect(matBGlobal.status).toBe(201);

    // Criar 2 células na Igreja A e 1 LIDER_CELULA da célula 1
    const c1 = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome) VALUES ($1, $2) RETURNING id`,
      [igrejaAId, `Cel Ens 1 ${ts}`]
    );
    const c2 = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome) VALUES ($1, $2) RETURNING id`,
      [igrejaAId, `Cel Ens 2 ${ts}`]
    );
    const cel1Id = c1.rows[0]!.id;
    const cel2Id = c2.rows[0]!.id;

    const pLider = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES ($1, 'Lider Ensino A', $2, 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
      [igrejaAId, `lider.ens.${ts}@teste.org`]
    );
    const liderPessoaId = pLider.rows[0]!.id;
    const uLider = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo)
       VALUES ($1, $2, $3, TRUE) RETURNING id`,
      [liderPessoaId, `lider.ens.${ts}@teste.org`, senhaHash]
    );
    const liderUserId = uLider.rows[0]!.id;
    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, celula_id, ativo)
       SELECT $1, id, $2, $3, TRUE FROM papeis WHERE codigo = 'LIDER_CELULA'`,
      [liderUserId, igrejaAId, cel1Id]
    );

    const liderLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email_login: `lider.ens.${ts}@teste.org`, senha: 'EnsPr02@123' });
    const liderToken = liderLogin.body.access_token as string;

    try {
      // 1. ADMIN_LOCAL A tentando criar turma usando escola_id LOCAL da Igreja B -> 403 FORBIDDEN_TENANT
      const crossTurma = await request(app)
        .post('/api/v1/ensino/turmas')
        .set('Authorization', `Bearer ${adminAToken}`)
        .send({
          escopo: 'LOCAL',
          escola_id: escolaLocalBId,
          nome: 'Turma Cross Tenant',
        });
      expect(crossTurma.status).toBe(403);
      expect(crossTurma.body.error).toBe('FORBIDDEN_TENANT');

      // 2. ADMIN_LOCAL A tentando PATCH na matrícula de jovem da Igreja B em turma PRESBITERIO -> 403 FORBIDDEN_TENANT
      const patchMatCross = await request(app)
        .patch(`/api/v1/ensino/turmas/${turmaPresb2Id}/matriculas/${jovemBPessoaId}`)
        .set('Authorization', `Bearer ${adminAToken}`)
        .send({ papel: 'PROFESSOR' });
      expect(patchMatCross.status).toBe(403);
      expect(patchMatCross.body.error).toBe('FORBIDDEN_TENANT');

      // 3. ADMIN_LOCAL A tentando DELETE na matrícula de jovem da Igreja B em turma PRESBITERIO -> 403 FORBIDDEN_TENANT
      const delMatCross = await request(app)
        .delete(`/api/v1/ensino/turmas/${turmaPresb2Id}/matriculas/${jovemBPessoaId}`)
        .set('Authorization', `Bearer ${adminAToken}`);
      expect(delMatCross.status).toBe(403);
      expect(delMatCross.body.error).toBe('FORBIDDEN_TENANT');

      // 4. LIDER_CELULA tentando criar acompanhamento em célula que não lidera -> 403 FORBIDDEN_CELULA
      const acompWrongCel = await request(app)
        .post('/api/v1/ensino/acompanhamentos')
        .set('Authorization', `Bearer ${liderToken}`)
        .send({
          celula_id: cel2Id,
          titulo: 'Acompanhamento Indevido',
          participantes: [{ pessoa_id: liderPessoaId, papel: 'MEMBRO' }],
        });
      expect(acompWrongCel.status).toBe(403);
      expect(acompWrongCel.body.error).toBe('FORBIDDEN_CELULA');

      // 5. ADMIN_LOCAL A tentando criar acompanhamento com participante de outra igreja -> 403 FORBIDDEN_TENANT
      const acompCrossPart = await request(app)
        .post('/api/v1/ensino/acompanhamentos')
        .set('Authorization', `Bearer ${adminAToken}`)
        .send({
          titulo: 'Acompanhamento Cross Participante',
          participantes: [{ pessoa_id: jovemBPessoaId, papel: 'MEMBRO' }],
        });
      expect(acompCrossPart.status).toBe(403);
      expect(acompCrossPart.body.error).toBe('FORBIDDEN_TENANT');
    } finally {
      await pool.query(`DELETE FROM ensino_turmas WHERE id = $1`, [turmaPresb2Id]);
      await pool.query(`DELETE FROM ensino_escolas WHERE id = $1`, [escolaLocalBId]);
      await pool.query(`DELETE FROM audit_logs WHERE usuario_id = $1`, [liderUserId]);
      await pool.query(`DELETE FROM usuario_papeis WHERE usuario_id = $1`, [liderUserId]);
      await pool.query(`DELETE FROM usuarios WHERE id = $1`, [liderUserId]);
      await pool.query(`DELETE FROM pessoas WHERE id = $1`, [liderPessoaId]);
      await pool.query(`DELETE FROM celulas WHERE id = ANY($1::uuid[])`, [[cel1Id, cel2Id]]);
    }
  });
});
