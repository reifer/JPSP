import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';

describe('Fase A4 — Pessoas: Categoria, Igreja, Célula Obrigatória e Hierarquia RBAC', () => {
  let igrejaAId: string;
  let igrejaBId: string;
  let celulaAId: string;
  let celulaBId: string;

  let adminGlobalToken: string;
  let adminAToken: string;
  let liderAToken: string;

  const createdPessoaIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdCelulaIds: string[] = [];

  beforeAll(async () => {
    const igRes = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE slug IN ('igreja-01', 'igreja-02') ORDER BY slug ASC`
    );
    igrejaAId = igRes.rows[0]!.id;
    igrejaBId = igRes.rows[1]!.id;

    const cA = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome, status) VALUES ($1, 'Célula A4 A', 'ATIVO') RETURNING id`,
      [igrejaAId]
    );
    celulaAId = cA.rows[0]!.id;
    createdCelulaIds.push(celulaAId);

    const cB = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome, status) VALUES ($1, 'Célula A4 B', 'ATIVO') RETURNING id`,
      [igrejaBId]
    );
    celulaBId = cB.rows[0]!.id;
    createdCelulaIds.push(celulaBId);

    const senhaHash = await bcrypt.hash('A4Teste@123', 10);
    const createActor = async (nome: string, email: string, papel: string) => {
      const p = await pool.query<{ id: string }>(
        `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
         VALUES ($1, $2, $3, 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
        [igrejaAId, nome, email]
      );
      createdPessoaIds.push(p.rows[0]!.id);
      const u = await pool.query<{ id: string }>(
        `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo) VALUES ($1, $2, $3, TRUE) RETURNING id`,
        [p.rows[0]!.id, email, senhaHash]
      );
      createdUserIds.push(u.rows[0]!.id);
      await pool.query(
        `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo)
         SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = $3`,
        [u.rows[0]!.id, igrejaAId, papel]
      );
    };

    await createActor('Admin Local A4', 'a4.admin@teste.org', 'ADMIN_LOCAL');
    await createActor('Lider Celula A4', 'a4.lider@teste.org', 'LIDER_CELULA');

    const [lG, lA, lL] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ email_login: 'admin@jovenspsp.org.br', senha: 'Admin@JPSP2026' }),
      request(app).post('/api/v1/auth/login').send({ email_login: 'a4.admin@teste.org', senha: 'A4Teste@123' }),
      request(app).post('/api/v1/auth/login').send({ email_login: 'a4.lider@teste.org', senha: 'A4Teste@123' }),
    ]);

    adminGlobalToken = lG.body.access_token;
    adminAToken = lA.body.access_token;
    liderAToken = lL.body.access_token;
  });

  afterAll(async () => {
    if (createdPessoaIds.length > 0) {
      await pool.query(`DELETE FROM celula_membros WHERE pessoa_id = ANY($1::uuid[])`, [createdPessoaIds]);
      await pool.query(`DELETE FROM pessoa_categoria_vinculos WHERE pessoa_id = ANY($1::uuid[])`, [createdPessoaIds]);
      await pool.query(
        `DELETE FROM usuario_papeis WHERE usuario_id IN (SELECT id FROM usuarios WHERE pessoa_id = ANY($1::uuid[]))`,
        [createdPessoaIds]
      );
      await pool.query(`DELETE FROM usuarios WHERE pessoa_id = ANY($1::uuid[])`, [createdPessoaIds]);
    }
    if (createdUserIds.length > 0) {
      await pool.query(`DELETE FROM audit_logs WHERE usuario_id = ANY($1::uuid[])`, [createdUserIds]);
    }
    if (createdPessoaIds.length > 0) {
      await pool.query(`DELETE FROM pessoas WHERE id = ANY($1::uuid[])`, [createdPessoaIds]);
    }
    if (createdCelulaIds.length > 0) {
      await pool.query(`DELETE FROM celulas WHERE id = ANY($1::uuid[])`, [createdCelulaIds]);
    }
    await pool.end();
  });

  it('deve validar hierarquia RBAC (403 RBAC_HIERARCHY_VIOLATION) e obrigatoriedade de igrejaId', async () => {
    // ADMIN_GLOBAL sem igrejaId -> 400
    const semIgreja = await request(app)
      .post('/api/v1/pessoas')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO')
      .send({
        nomeCompleto: 'Sem Igreja',
        categoriaPessoa: 'PASTOR',
        lgpdConsent: true,
      });
    expect(semIgreja.status).toBe(400);

    // ADMIN_LOCAL tentando criar ADMIN_GLOBAL -> 403 RBAC_HIERARCHY_VIOLATION
    const escAdmin = await request(app)
      .post('/api/v1/pessoas')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        nomeCompleto: 'Escalonamento Indevido',
        email: 'esc.indevido@teste.org',
        categoriaPessoa: 'PASTOR',
        perfilAcesso: 'ADMIN_GLOBAL',
        criarAcesso: true,
        lgpdConsent: true,
      });
    expect(escAdmin.status).toBe(403);
    expect(escAdmin.body.error).toBe('RBAC_HIERARCHY_VIOLATION');

    // LIDER_CELULA tentando criar LIDER_CELULA -> 403 RBAC_HIERARCHY_VIOLATION
    const escLider = await request(app)
      .post('/api/v1/pessoas')
      .set('Authorization', `Bearer ${liderAToken}`)
      .send({
        nomeCompleto: 'Lider Escalonado',
        email: 'lider.esc@teste.org',
        categoriaPessoa: 'LIDER',
        perfilAcesso: 'LIDER_CELULA',
        criarAcesso: true,
        celulaId: celulaAId,
        lgpdConsent: true,
      });
    expect(escLider.status).toBe(403);
    expect(escLider.body.error).toBe('RBAC_HIERARCHY_VIOLATION');

    // ADMIN_LOCAL tentando cadastrar para outra igreja -> 403 CROSS_TENANT_FORBIDDEN
    const crossIgreja = await request(app)
      .post('/api/v1/pessoas')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        nomeCompleto: 'Cross Igreja',
        igrejaId: igrejaBId,
        categoriaPessoa: 'MEMBRO',
        semCelula: true,
        lgpdConsent: true,
      });
    expect(crossIgreja.status).toBe(403);
    expect(crossIgreja.body.error).toBe('CROSS_TENANT_FORBIDDEN');
  });

  it('deve exigir celulaId ou semCelula=true ao criar Membro e persistir vínculos corretamente', async () => {
    // Sem celulaId e sem semCelula -> 400 CELULA_REQUIRED
    const semCel = await request(app)
      .post('/api/v1/pessoas')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        nomeCompleto: 'Membro Sem Célula Definida',
        categoriaPessoa: 'MEMBRO',
        perfilAcesso: 'MEMBRO',
        lgpdConsent: true,
      });
    expect(semCel.status).toBe(400);
    expect(semCel.body.error).toBe('CELULA_REQUIRED');

    // celulaId de outra igreja -> 403 CROSS_TENANT_FORBIDDEN
    const crossCel = await request(app)
      .post('/api/v1/pessoas')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        nomeCompleto: 'Membro Célula B',
        categoriaPessoa: 'MEMBRO',
        celulaId: celulaBId,
        lgpdConsent: true,
      });
    expect(crossCel.status).toBe(403);
    expect(crossCel.body.error).toBe('CROSS_TENANT_FORBIDDEN');

    // Cadastro válido com semCelula: true + criarAcesso: true
    const okSemCel = await request(app)
      .post('/api/v1/pessoas')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        nomeCompleto: 'Membro Sem Celula OK',
        email: 'a4.semcelula@teste.org',
        categoriaPessoa: 'MEMBRO',
        perfilAcesso: 'MEMBRO',
        criarAcesso: true,
        semCelula: true,
        lgpdConsent: true,
      });
    expect(okSemCel.status).toBe(201);
    expect(okSemCel.body.data.sem_celula).toBe(true);
    createdPessoaIds.push(okSemCel.body.data.id);

    // Cadastro válido por LIDER_CELULA com celulaId válido
    const okComCel = await request(app)
      .post('/api/v1/pessoas')
      .set('Authorization', `Bearer ${liderAToken}`)
      .send({
        nomeCompleto: 'Membro Com Celula OK',
        categoriaPessoa: 'MEMBRO',
        perfilAcesso: 'MEMBRO',
        celulaId: celulaAId,
        lgpdConsent: true,
      });
    expect(okComCel.status).toBe(201);
    expect(okComCel.body.data.sem_celula).toBe(false);
    createdPessoaIds.push(okComCel.body.data.id);
  });
});
