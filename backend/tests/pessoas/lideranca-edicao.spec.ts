import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';

describe('Pessoas — Alteração de Liderança e Promoção na Edição', () => {
  let igreja1Id: string;
  let igreja2Id: string;
  let celulaNorteId: string;
  let celulaSulId: string;
  let celulaLesteId: string;
  let celulaOutraIgrejaId: string;

  let adminLocalToken: string;
  let mariaPessoaId: string;
  let joaoPessoaId: string;

  const createdPessoaIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdCelulaIds: string[] = [];

  beforeAll(async () => {
    const igRes = await pool.query<{ id: string; slug: string }>(
      `SELECT id, slug FROM igrejas_locais WHERE slug IN ('igreja-01', 'igreja-02') ORDER BY slug ASC`
    );
    igreja1Id = igRes.rows[0]!.id;
    igreja2Id = igRes.rows[1]!.id;

    const ts = Date.now();
    const createCelula = async (igrejaId: string, nome: string) => {
      const res = await pool.query<{ id: string }>(
        `INSERT INTO celulas (igreja_id, nome) VALUES ($1, $2) RETURNING id`,
        [igrejaId, nome]
      );
      createdCelulaIds.push(res.rows[0]!.id);
      return res.rows[0]!.id;
    };

    celulaNorteId = await createCelula(igreja1Id, `Célula Norte ${ts}`);
    celulaSulId = await createCelula(igreja1Id, `Célula Sul ${ts}`);
    celulaLesteId = await createCelula(igreja1Id, `Célula Leste ${ts}`);
    celulaOutraIgrejaId = await createCelula(igreja2Id, `Célula Outra ${ts}`);

    const senhaHash = await bcrypt.hash('Lid@123456', 10);
    const createUser = async (
      igrejaId: string,
      nome: string,
      email: string,
      papel: 'ADMIN_LOCAL' | 'LIDER_CELULA' | 'MEMBRO',
      celulaId: string | null
    ) => {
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
        [userId, igrejaId, celulaId, papel]
      );

      if (celulaId && papel === 'LIDER_CELULA') {
        await pool.query(
          `INSERT INTO celula_membros (celula_id, pessoa_id, igreja_id, funcao, ativo)
           VALUES ($1, $2, $3, 'LIDER', TRUE)`,
          [celulaId, pessoaId, igrejaId]
        );
      }

      return { pessoaId, userId };
    };

    await createUser(igreja1Id, 'Admin Liderança', `lid.admin.${ts}@teste.org`, 'ADMIN_LOCAL', null);
    const maria = await createUser(igreja1Id, 'Maria Líder', `lid.maria.${ts}@teste.org`, 'LIDER_CELULA', celulaNorteId);
    mariaPessoaId = maria.pessoaId;

    const joao = await createUser(igreja1Id, 'João Membro', `lid.joao.${ts}@teste.org`, 'MEMBRO', null);
    joaoPessoaId = joao.pessoaId;

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email_login: `lid.admin.${ts}@teste.org`,
      senha: 'Lid@123456',
    });
    expect(loginRes.status).toBe(200);
    adminLocalToken = loginRes.body.access_token;
  });

  afterAll(async () => {
    if (createdPessoaIds.length > 0) {
      await pool.query(`DELETE FROM celula_membros WHERE pessoa_id = ANY($1::uuid[])`, [createdPessoaIds]);
      await pool.query(`DELETE FROM pessoa_categoria_vinculos WHERE pessoa_id = ANY($1::uuid[])`, [createdPessoaIds]);
    }
    if (createdUserIds.length > 0) {
      await pool.query(`DELETE FROM audit_logs WHERE usuario_id = ANY($1::uuid[])`, [createdUserIds]);
      await pool.query(`DELETE FROM usuario_papeis WHERE usuario_id = ANY($1::uuid[])`, [createdUserIds]);
      await pool.query(`DELETE FROM usuarios WHERE id = ANY($1::uuid[])`, [createdUserIds]);
    }
    if (createdPessoaIds.length > 0) {
      await pool.query(`DELETE FROM pessoas WHERE id = ANY($1::uuid[])`, [createdPessoaIds]);
    }
    if (createdCelulaIds.length > 0) {
      await pool.query(`DELETE FROM celulas WHERE id = ANY($1::uuid[])`, [createdCelulaIds]);
    }
    await pool.end();
  });

  it('troca a célula liderada de Maria (Célula Norte -> Célula Sul) mantendo histórico', async () => {
    const res = await request(app)
      .patch(`/api/v1/pessoas/${mariaPessoaId}`)
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .send({ celulas_lideradas_ids: [celulaSulId] });
    expect(res.status).toBe(200);

    const detail = await request(app)
      .get(`/api/v1/pessoas/${mariaPessoaId}`)
      .set('Authorization', `Bearer ${adminLocalToken}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.celulas_lideradas_ids).toEqual([celulaSulId]);

    const norteRes = await pool.query<{ ativo: boolean }>(
      `SELECT ativo FROM celula_membros WHERE pessoa_id = $1 AND celula_id = $2`,
      [mariaPessoaId, celulaNorteId]
    );
    expect(norteRes.rows[0]?.ativo).toBe(false);
  });

  it('promove João (Membro -> Líder) vinculando Célula Leste e bloqueia promoção sem célula', async () => {
    const badRes = await request(app)
      .patch(`/api/v1/pessoas/${joaoPessoaId}`)
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .send({ perfilAcesso: 'LIDER_CELULA', celulas_lideradas_ids: [] });
    expect(badRes.status).toBe(400);

    const okRes = await request(app)
      .patch(`/api/v1/pessoas/${joaoPessoaId}`)
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .send({ perfilAcesso: 'LIDER_CELULA', celulas_lideradas_ids: [celulaLesteId] });
    expect(okRes.status).toBe(200);

    const roleRes = await pool.query<{ codigo: string; celula_id: string }>(
      `SELECT p.codigo, up.celula_id
       FROM usuario_papeis up
       INNER JOIN papeis p ON p.id = up.papel_id
       INNER JOIN usuarios u ON u.id = up.usuario_id
       WHERE u.pessoa_id = $1 AND up.ativo = TRUE AND p.codigo = 'LIDER_CELULA'`,
      [joaoPessoaId]
    );
    expect(roleRes.rows[0]?.celula_id).toBe(celulaLesteId);
  });

  it('bloqueia vínculo de célula de outra igreja (403 CROSS_TENANT_FORBIDDEN)', async () => {
    const res = await request(app)
      .patch(`/api/v1/pessoas/${mariaPessoaId}`)
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .send({ celulas_lideradas_ids: [celulaOutraIgrejaId] });
    expect(res.status).toBe(403);
  });

  it('permite LIDER_CELULA editar membro da própria célula e bloqueia membro fora da célula (403 FORBIDDEN_CELULA)', async () => {
    // Maria lidera celulaSulId (após o primeiro teste). Criar 1 membro na celulaSulId e 1 membro na celulaNorteId.
    const membroDentro = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, status)
       VALUES ((SELECT igreja_id FROM celulas WHERE id = $1), 'Membro Dentro Célula', 'ATIVO')
       RETURNING id`,
      [celulaLesteId]
    );
    const membroDentroId = membroDentro.rows[0]!.id;
    createdPessoaIds.push(membroDentroId);

    const membroFora = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, status)
       VALUES ((SELECT igreja_id FROM celulas WHERE id = $1), 'Membro Fora Célula', 'ATIVO')
       RETURNING id`,
      [celulaLesteId]
    );
    const membroForaId = membroFora.rows[0]!.id;
    createdPessoaIds.push(membroForaId);

    // Vincular membroDentro à celulaLesteId (liderada por João, que virou LIDER_CELULA no teste anterior)
    await pool.query(
      `INSERT INTO celula_membros (celula_id, pessoa_id, igreja_id, funcao, ativo)
       VALUES ($1, $2, (SELECT igreja_id FROM celulas WHERE id = $1), 'MEMBRO', TRUE)`,
      [celulaLesteId, membroDentroId]
    );

    const joaoEmail = await pool.query<{ email_login: string }>(
      `SELECT email_login FROM usuarios WHERE pessoa_id = $1 LIMIT 1`,
      [joaoPessoaId]
    );
    const liderLogin = await request(app).post('/api/v1/auth/login').send({
      email_login: joaoEmail.rows[0]!.email_login,
      senha: 'Lid@123456',
    });
    expect(liderLogin.status).toBe(200);
    const liderToken = liderLogin.body.access_token as string;

    const okEdit = await request(app)
      .patch(`/api/v1/pessoas/${membroDentroId}`)
      .set('Authorization', `Bearer ${liderToken}`)
      .send({
        nome_completo: 'Membro Dentro Editado',
        telefone: '11988887777',
        anotacoes_privadas: 'Tentativa ignorada',
      });
    expect(okEdit.status).toBe(200);
    expect(okEdit.body.data.nome_completo).toBe('Membro Dentro Editado');

    const checkPriv = await pool.query<{ anotacoes_privadas: string | null }>(
      `SELECT anotacoes_privadas FROM pessoas WHERE id = $1`,
      [membroDentroId]
    );
    expect(checkPriv.rows[0]?.anotacoes_privadas).toBeNull();

    const forbiddenEdit = await request(app)
      .patch(`/api/v1/pessoas/${membroForaId}`)
      .set('Authorization', `Bearer ${liderToken}`)
      .send({ nome_completo: 'Não Pode Editar' });
    expect(forbiddenEdit.status).toBe(403);

    // LIDER_CELULA lista apenas os grupos sob sua liderança, enquanto ADMIN_LOCAL lista todos da igreja
    const liderListRes = await request(app)
      .get('/api/v1/celulas')
      .set('Authorization', `Bearer ${liderToken}`);
    expect(liderListRes.status).toBe(200);
    const liderCelulaIds = (liderListRes.body.data as Array<{ id: string }>).map((c) => c.id);
    expect(liderCelulaIds).toContain(celulaLesteId);
    expect(liderCelulaIds).not.toContain(celulaNorteId);

    const adminListRes = await request(app)
      .get('/api/v1/celulas')
      .set('Authorization', `Bearer ${adminLocalToken}`);
    expect(adminListRes.status).toBe(200);
    const adminCelulaIds = (adminListRes.body.data as Array<{ id: string }>).map((c) => c.id);
    expect(adminCelulaIds).toContain(celulaLesteId);
    expect(adminCelulaIds).toContain(celulaNorteId);
  });

  it('PR-02 (SEC-01, SEC-13, API-03, DB-08): bloqueia takeover de e-mail/CPF/cargo por LIDER_CELULA, preserva autoedição e fecha IDOR em vínculos/cônjuge/lote', async () => {
    const ts = Date.now();
    const senhaHash = await bcrypt.hash('Takeover@123', 10);

    // Criar membro com conta de usuário vinculado à celulaLesteId (liderada por João)
    const vitimaEmailOriginal = `vitima.sec01.${ts}@teste.org`;
    const vitimaRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, cpf, genero, status, lgpd_consent)
       VALUES ($1, 'Membro Vitima SEC01', $2, '52998224725', 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
      [igreja1Id, vitimaEmailOriginal]
    );
    const vitimaPessoaId = vitimaRes.rows[0]!.id;
    createdPessoaIds.push(vitimaPessoaId);

    const vitimaUserRes = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo)
       VALUES ($1, $2, $3, TRUE) RETURNING id`,
      [vitimaPessoaId, vitimaEmailOriginal, senhaHash]
    );
    const vitimaUserId = vitimaUserRes.rows[0]!.id;
    createdUserIds.push(vitimaUserId);

    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo)
       SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = 'MEMBRO'`,
      [vitimaUserId, igreja1Id]
    );
    await pool.query(
      `INSERT INTO celula_membros (celula_id, pessoa_id, igreja_id, funcao, ativo)
       VALUES ($1, $2, $3, 'MEMBRO', TRUE)`,
      [celulaLesteId, vitimaPessoaId, igreja1Id]
    );

    // Vincular também um ADMIN_LOCAL da igreja 1 à celulaLesteId para testar bloqueio hierárquico
    const admin1PessoaRes = await pool.query<{ pessoa_id: string }>(
      `SELECT u.pessoa_id FROM usuarios u
       INNER JOIN usuario_papeis up ON up.usuario_id = u.id AND up.ativo = TRUE
       INNER JOIN papeis p ON p.id = up.papel_id
       WHERE up.igreja_id = $1 AND p.codigo = 'ADMIN_LOCAL' AND u.id = ANY($2::uuid[])
       LIMIT 1`,
      [igreja1Id, createdUserIds]
    );
    const admin1PessoaId = admin1PessoaRes.rows[0]!.pessoa_id;
    await pool.query(
      `INSERT INTO celula_membros (celula_id, pessoa_id, igreja_id, funcao, ativo)
       VALUES ($1, $2, $3, 'MEMBRO', TRUE) ON CONFLICT DO NOTHING`,
      [celulaLesteId, admin1PessoaId, igreja1Id]
    );

    // Login de João (LIDER_CELULA da celulaLesteId) e da vítima (MEMBRO)
    const joaoEmail = await pool.query<{ email_login: string }>(
      `SELECT email_login FROM usuarios WHERE pessoa_id = $1 LIMIT 1`,
      [joaoPessoaId]
    );
    const [liderLogin, vitimaLogin] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({
        email_login: joaoEmail.rows[0]!.email_login,
        senha: 'Lid@123456',
      }),
      request(app).post('/api/v1/auth/login').send({
        email_login: vitimaEmailOriginal,
        senha: 'Takeover@123',
      }),
    ]);
    const liderToken = liderLogin.body.access_token as string;
    const vitimaToken = vitimaLogin.body.access_token as string;

    // 1. SEC-01: LIDER_CELULA tentando alterar email de membro do grupo -> 403 FORBIDDEN_ROLE (email e email_login intactos)
    const takeoverEmailRes = await request(app)
      .patch(`/api/v1/pessoas/${vitimaPessoaId}`)
      .set('Authorization', `Bearer ${liderToken}`)
      .send({ email: `atacante.${ts}@evil.org` });
    expect(takeoverEmailRes.status).toBe(403);
    expect(takeoverEmailRes.body.error).toBe('FORBIDDEN_ROLE');

    const checkDb = await pool.query<{ email: string; email_login: string }>(
      `SELECT p.email, u.email_login
       FROM pessoas p INNER JOIN usuarios u ON u.pessoa_id = p.id
       WHERE p.id = $1`,
      [vitimaPessoaId]
    );
    expect(checkDb.rows[0]?.email).toBe(vitimaEmailOriginal);
    expect(checkDb.rows[0]?.email_login).toBe(vitimaEmailOriginal);

    // 2. SEC-01: LIDER_CELULA tentando alterar CPF de membro do grupo -> 403 FORBIDDEN_ROLE
    const takeoverCpfRes = await request(app)
      .patch(`/api/v1/pessoas/${vitimaPessoaId}`)
      .set('Authorization', `Bearer ${liderToken}`)
      .send({ cpf: '12345678909' });
    expect(takeoverCpfRes.status).toBe(403);
    expect(takeoverCpfRes.body.error).toBe('FORBIDDEN_ROLE');

    // 3. SEC-01: LIDER_CELULA tentando editar um ADMIN_LOCAL que está no seu grupo -> 403 FORBIDDEN_ROLE
    const editAdminRes = await request(app)
      .patch(`/api/v1/pessoas/${admin1PessoaId}`)
      .set('Authorization', `Bearer ${liderToken}`)
      .send({ telefone: '11999990000' });
    expect(editAdminRes.status).toBe(403);
    expect(editAdminRes.body.error).toBe('FORBIDDEN_ROLE');

    // 4. SEC-13: LIDER_CELULA e MEMBRO tentando atribuir cargo_ids -> 403 FORBIDDEN_ROLE
    const fakeCargoId = '00000000-0000-4000-8000-000000000001';
    const liderCargoRes = await request(app)
      .patch(`/api/v1/pessoas/${vitimaPessoaId}`)
      .set('Authorization', `Bearer ${liderToken}`)
      .send({ cargo_ids: [fakeCargoId] });
    expect(liderCargoRes.status).toBe(403);
    expect(liderCargoRes.body.error).toBe('FORBIDDEN_ROLE');

    const membroCargoRes = await request(app)
      .patch(`/api/v1/pessoas/${vitimaPessoaId}`)
      .set('Authorization', `Bearer ${vitimaToken}`)
      .send({ cargo_ids: [fakeCargoId] });
    expect(membroCargoRes.status).toBe(403);
    expect(membroCargoRes.body.error).toBe('FORBIDDEN_ROLE');

    // 5. SEC-13: Autoedição de campos pessoais (inclusive reenviando email inalterado) funciona (200),
    //    mas troca de email sem senha_atual é bloqueada (403) e com senha_atual correta funciona (200)
    const selfOkSameEmail = await request(app)
      .patch(`/api/v1/pessoas/${vitimaPessoaId}`)
      .set('Authorization', `Bearer ${vitimaToken}`)
      .send({ email: vitimaEmailOriginal, anotacoes_publicas: 'Autoedição segura' });
    expect(selfOkSameEmail.status).toBe(200);

    const selfNoPass = await request(app)
      .patch(`/api/v1/pessoas/${vitimaPessoaId}`)
      .set('Authorization', `Bearer ${vitimaToken}`)
      .send({ email: `novo.self.${ts}@teste.org` });
    expect(selfNoPass.status).toBe(403);
    expect(selfNoPass.body.error).toBe('FORBIDDEN_ROLE');

    const selfWrongPass = await request(app)
      .patch(`/api/v1/pessoas/${vitimaPessoaId}`)
      .set('Authorization', `Bearer ${vitimaToken}`)
      .send({ email: `novo.self.${ts}@teste.org`, senha_atual: 'SenhaErrada@999' });
    expect(selfWrongPass.status).toBe(403);

    const selfWithPass = await request(app)
      .patch(`/api/v1/pessoas/${vitimaPessoaId}`)
      .set('Authorization', `Bearer ${vitimaToken}`)
      .send({ email: `novo.self.${ts}@teste.org`, senha_atual: 'Takeover@123' });
    expect(selfWithPass.status).toBe(200);
    expect(selfWithPass.body.data.email).toBe(`novo.self.${ts}@teste.org`);

    // 6. API-03 / DB-08 / API-13: Vínculos familiares, cônjuge e lote cross-tenant bloqueados (403 FORBIDDEN_TENANT)
    const pessoaOutraIgrejaRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, genero, status, lgpd_consent)
       VALUES ($1, 'Pessoa Outra Igreja PR02', 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
      [igreja2Id]
    );
    const pessoaOutraIgrejaId = pessoaOutraIgrejaRes.rows[0]!.id;
    createdPessoaIds.push(pessoaOutraIgrejaId);

    const vincCrossTarget = await request(app)
      .post(`/api/v1/pessoas/${vitimaPessoaId}/vinculos-familiares`)
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .send({ pessoa_relacionada_id: pessoaOutraIgrejaId, tipo_vinculo: 'SIBLING' });
    expect(vincCrossTarget.status).toBe(403);
    expect(vincCrossTarget.body.error).toBe('FORBIDDEN_TENANT');

    const vincCrossOwner = await request(app)
      .post(`/api/v1/pessoas/${pessoaOutraIgrejaId}/vinculos-familiares`)
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .send({ pessoa_relacionada_id: vitimaPessoaId, tipo_vinculo: 'SIBLING' });
    expect(vincCrossOwner.status).toBe(403);
    expect(vincCrossOwner.body.error).toBe('FORBIDDEN_TENANT');

    const pessoaOutraIgreja2Res = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, genero, status, lgpd_consent)
       VALUES ($1, 'Pessoa Outra Igreja 2 PR02', 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
      [igreja2Id]
    );
    const pessoaOutraIgreja2Id = pessoaOutraIgreja2Res.rows[0]!.id;
    createdPessoaIds.push(pessoaOutraIgreja2Id);

    const vincB = await pool.query<{ id: string }>(
      `INSERT INTO pessoa_vinculos_familiares (igreja_id, pessoa_id, pessoa_relacionada_id, tipo_vinculo)
       VALUES ($1, $2, $3, 'SIBLING') RETURNING id`,
      [igreja2Id, pessoaOutraIgrejaId, pessoaOutraIgreja2Id]
    );
    const delVincCross = await request(app)
      .delete(`/api/v1/pessoas/${pessoaOutraIgrejaId}/vinculos-familiares/${vincB.rows[0]!.id}`)
      .set('Authorization', `Bearer ${adminLocalToken}`);
    expect(delVincCross.status).toBe(403);
    expect(delVincCross.body.error).toBe('FORBIDDEN_TENANT');
    await pool.query(`DELETE FROM pessoa_vinculos_familiares WHERE id = $1`, [vincB.rows[0]!.id]);

    const conjugeCross = await request(app)
      .patch(`/api/v1/pessoas/${vitimaPessoaId}`)
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .send({ estado_civil: 'CASADO', conjuge_pessoa_id: pessoaOutraIgrejaId });
    expect(conjugeCross.status).toBe(403);
    expect(conjugeCross.body.error).toBe('FORBIDDEN_TENANT');

    const batchCross = await request(app)
      .post('/api/v1/pessoas/lote')
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .send({ pessoa_ids: [pessoaOutraIgrejaId], acao: 'ARQUIVAR' });
    expect(batchCross.status).toBe(403);
    expect(batchCross.body.error).toBe('FORBIDDEN_TENANT');
  });
});
