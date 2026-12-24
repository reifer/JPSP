import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';

describe('Estruturação RBAC — Autoedição (exceto grupo) e Designações Locais', () => {
  let igrejaId: string;
  let celulaId: string;
  let adminGlobalToken: string;
  let adminLocalToken: string;
  let liderToken: string;
  let liderPessoaId: string;
  let membroToken: string;
  let membroPessoaId: string;

  const createdPessoaIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdEstudoIds: string[] = [];

  beforeAll(async () => {
    const igRes = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE slug = 'igreja-01' LIMIT 1`
    );
    igrejaId = igRes.rows[0]!.id;

    const celRes = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome)
       VALUES ($1, $2)
       RETURNING id`,
      [igrejaId, `Célula RBAC ${Date.now()}`]
    );
    celulaId = celRes.rows[0]!.id;

    const senhaHash = await bcrypt.hash('Rbac@123456', 10);
    const ts = Date.now();

    const createLocalUser = async (nome: string, email: string, papel: 'ADMIN_LOCAL' | 'LIDER_CELULA' | 'MEMBRO') => {
      const pRes = await pool.query<{ id: string }>(
        `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
         VALUES ($1, $2, $3, 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
        [igrejaId, nome, email]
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
        `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, celula_id, ativo)
         SELECT $1, id, $2, $3, TRUE FROM papeis WHERE codigo = $4`,
        [userId, igrejaId, papel === 'LIDER_CELULA' ? celulaId : null, papel]
      );

      const loginRes = await request(app).post('/api/v1/auth/login').send({
        email_login: email,
        senha: 'Rbac@123456',
      });
      expect(loginRes.status).toBe(200);
      return { token: loginRes.body.access_token as string, pessoaId };
    };

    const gLogin = await request(app).post('/api/v1/auth/login').send({
      email_login: 'admin@jovenspsp.org.br',
      senha: 'Admin@JPSP2026',
    });
    expect(gLogin.status).toBe(200);
    adminGlobalToken = gLogin.body.access_token;

    adminLocalToken = (await createLocalUser('Admin RBAC', `rbac.admin.${ts}@teste.org`, 'ADMIN_LOCAL')).token;
    const lider = await createLocalUser('Lider RBAC', `rbac.lider.${ts}@teste.org`, 'LIDER_CELULA');
    liderToken = lider.token;
    liderPessoaId = lider.pessoaId;

    const membro = await createLocalUser('Membro RBAC', `rbac.membro.${ts}@teste.org`, 'MEMBRO');
    membroToken = membro.token;
    membroPessoaId = membro.pessoaId;
  });

  afterAll(async () => {
    if (createdEstudoIds.length > 0) {
      await pool.query(`DELETE FROM ensino_estudos WHERE id = ANY($1::uuid[])`, [createdEstudoIds]);
    }
    if (createdPessoaIds.length > 0) {
      await pool.query(`DELETE FROM igreja_designacoes WHERE pessoa_id = ANY($1::uuid[])`, [createdPessoaIds]);
    }
    if (createdUserIds.length > 0) {
      await pool.query(`DELETE FROM audit_logs WHERE usuario_id = ANY($1::uuid[])`, [createdUserIds]);
      await pool.query(`DELETE FROM usuario_papeis WHERE usuario_id = ANY($1::uuid[])`, [createdUserIds]);
      await pool.query(`DELETE FROM usuarios WHERE id = ANY($1::uuid[])`, [createdUserIds]);
    }
    if (createdPessoaIds.length > 0) {
      await pool.query(`DELETE FROM pessoas WHERE id = ANY($1::uuid[])`, [createdPessoaIds]);
    }
    if (celulaId) {
      await pool.query(`DELETE FROM celulas WHERE id = $1`, [celulaId]);
    }
    await pool.end();
  });

  it('permite autoedição de LIDER_CELULA e MEMBRO em campos pessoais, mas bloqueia alteração do próprio grupo', async () => {
    const okLider = await request(app)
      .patch(`/api/v1/pessoas/${liderPessoaId}`)
      .set('Authorization', `Bearer ${liderToken}`)
      .send({ anotacoes_publicas: 'Atualizado pelo líder' });
    expect(okLider.status).toBe(200);

    const blockLiderGrupo = await request(app)
      .patch(`/api/v1/pessoas/${liderPessoaId}`)
      .set('Authorization', `Bearer ${liderToken}`)
      .send({ celula_id: celulaId });
    expect(blockLiderGrupo.status).toBe(403);

    const okMembro = await request(app)
      .patch(`/api/v1/pessoas/${membroPessoaId}`)
      .set('Authorization', `Bearer ${membroToken}`)
      .send({ anotacoes_publicas: 'Atualizado pelo membro' });
    expect(okMembro.status).toBe(200);

    const blockMembroOutro = await request(app)
      .patch(`/api/v1/pessoas/${liderPessoaId}`)
      .set('Authorization', `Bearer ${membroToken}`)
      .send({ anotacoes_publicas: 'Tentativa indevida' });
    expect(blockMembroOutro.status).toBe(403);

    const blockMembroGrupo = await request(app)
      .patch(`/api/v1/pessoas/${membroPessoaId}`)
      .set('Authorization', `Bearer ${membroToken}`)
      .send({ sem_celula: true });
    expect(blockMembroGrupo.status).toBe(403);
  });

  it('gerencia designação FINANCEIRO: libera acesso ao membro designado, bloqueia ADMIN_GLOBAL no financeiro e permite visibilidade', async () => {
    const beforeFin = await request(app)
      .get('/api/v1/financeiro/visao-geral')
      .set('Authorization', `Bearer ${membroToken}`);
    expect(beforeFin.status).toBe(403);

    const assignFin = await request(app)
      .post(`/api/v1/igrejas/${igrejaId}/designacoes`)
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .send({ pessoa_id: membroPessoaId, tipo_designacao: 'FINANCEIRO' });
    expect(assignFin.status).toBe(201);
    const designacaoId = assignFin.body.data.id as string;

    const listGlobal = await request(app)
      .get(`/api/v1/igrejas/${igrejaId}/designacoes`)
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO');
    expect(listGlobal.status).toBe(200);
    expect(listGlobal.body.data.some((d: { pessoa_id: string; tipo_designacao: string }) =>
      d.pessoa_id === membroPessoaId && d.tipo_designacao === 'FINANCEIRO'
    )).toBe(true);

    const blockGlobalFin = await request(app)
      .get('/api/v1/financeiro/visao-geral')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaId);
    expect(blockGlobalFin.status).toBe(403);

    const afterFin = await request(app)
      .get('/api/v1/financeiro/visao-geral')
      .set('Authorization', `Bearer ${membroToken}`);
    expect(afterFin.status).toBe(200);

    const revokeFin = await request(app)
      .delete(`/api/v1/igrejas/${igrejaId}/designacoes/${designacaoId}`)
      .set('Authorization', `Bearer ${adminLocalToken}`);
    expect(revokeFin.status).toBe(200);

    const afterRevokeFin = await request(app)
      .get('/api/v1/financeiro/visao-geral')
      .set('Authorization', `Bearer ${membroToken}`);
    expect(afterRevokeFin.status).toBe(403);
  });

  it('gerencia designação ESTUDOS: permite CRUD de estudos locais ao membro designado', async () => {
    const beforeEstudo = await request(app)
      .post('/api/v1/ensino/estudos')
      .set('Authorization', `Bearer ${membroToken}`)
      .send({ titulo: 'Estudo Sem Designação' });
    expect(beforeEstudo.status).toBe(403);

    const assignEstudos = await request(app)
      .post(`/api/v1/igrejas/${igrejaId}/designacoes`)
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .send({ pessoa_id: membroPessoaId, tipo_designacao: 'ESTUDOS' });
    expect(assignEstudos.status).toBe(201);

    const afterEstudo = await request(app)
      .post('/api/v1/ensino/estudos')
      .set('Authorization', `Bearer ${membroToken}`)
      .send({ titulo: 'Estudo Com Designação' });
    expect(afterEstudo.status).toBe(201);
    createdEstudoIds.push(afterEstudo.body.data.id);
  });

  it('PR-02 (SEC-05): bloqueia atribuirPapel com usuario_id ou celula_id de outra igreja (403) e vínculo ativo duplicado (409)', async () => {
    const ig2Res = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE slug = 'igreja-02' LIMIT 1`
    );
    const igreja2Id = ig2Res.rows[0]!.id;
    const ts = Date.now();
    const senhaHash = await bcrypt.hash('Sec05@1234', 10);

    // Criar pessoa + usuário + célula na Igreja 2
    const p2 = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES ($1, 'Usuario Igreja 2 SEC05', $2, 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
      [igreja2Id, `sec05.ig2.${ts}@teste.org`]
    );
    const pessoa2Id = p2.rows[0]!.id;
    createdPessoaIds.push(pessoa2Id);

    const u2 = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo)
       VALUES ($1, $2, $3, TRUE) RETURNING id`,
      [pessoa2Id, `sec05.ig2.${ts}@teste.org`, senhaHash]
    );
    const user2Id = u2.rows[0]!.id;
    createdUserIds.push(user2Id);

    const c2 = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome) VALUES ($1, $2) RETURNING id`,
      [igreja2Id, `Celula Ig2 SEC05 ${ts}`]
    );
    const celula2Id = c2.rows[0]!.id;

    // Buscar usuario_id do membro da Igreja 1
    const uMembro1Res = await pool.query<{ id: string }>(
      `SELECT id FROM usuarios WHERE pessoa_id = $1 LIMIT 1`,
      [membroPessoaId]
    );
    const membro1UserId = uMembro1Res.rows[0]!.id;

    try {
      // 1. Atribuir papel na Igreja 1 para usuário da Igreja 2 -> 403 FORBIDDEN_TENANT
      const crossUser = await request(app)
        .post(`/api/v1/igrejas/${igrejaId}/papeis`)
        .set('Authorization', `Bearer ${adminLocalToken}`)
        .send({ usuario_id: user2Id, papel_codigo: 'MEMBRO' });
      expect(crossUser.status).toBe(403);
      expect(crossUser.body.error).toBe('FORBIDDEN_TENANT');

      // 2. Atribuir LIDER_CELULA na Igreja 1 usando celula_id da Igreja 2 -> 403 FORBIDDEN_TENANT
      const crossCelula = await request(app)
        .post(`/api/v1/igrejas/${igrejaId}/papeis`)
        .set('Authorization', `Bearer ${adminLocalToken}`)
        .send({
          usuario_id: membro1UserId,
          papel_codigo: 'LIDER_CELULA',
          celula_id: celula2Id,
        });
      expect(crossCelula.status).toBe(403);
      expect(crossCelula.body.error).toBe('FORBIDDEN_TENANT');

      // 3. Vínculo ativo duplicado (membro já possui MEMBRO ativo na Igreja 1) -> 409 ROLE_ALREADY_ASSIGNED
      const dupRole = await request(app)
        .post(`/api/v1/igrejas/${igrejaId}/papeis`)
        .set('Authorization', `Bearer ${adminLocalToken}`)
        .send({ usuario_id: membro1UserId, papel_codigo: 'MEMBRO' });
      expect(dupRole.status).toBe(409);
      expect(dupRole.body.error).toBe('ROLE_ALREADY_ASSIGNED');
    } finally {
      await pool.query(`DELETE FROM celulas WHERE id = $1`, [celula2Id]);
    }
  });
});
