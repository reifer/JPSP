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
});
