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
});
