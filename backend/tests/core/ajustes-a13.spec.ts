import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';
import { getUploadsRootDir } from '../../src/modules/uploads/uploads.routes';
import {
  resetEmailServiceForTests,
  setEmailServiceForTests,
} from '../../src/modules/auth/resend-email.service';

const VALID_PNG_1X1_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

describe('Fase A13 — Testes Automatizados e Validação Final (T26–T30)', () => {
  let igreja1Id: string;
  let igreja2Id: string;
  let presbiterioId: string;
  let origPresbNomeMinisterio: string;
  let origPresbLogoUrl: string | null;

  let adminGlobalToken: string;
  let adminLocal1Token: string;
  let adminLocal2Token: string;

  const createdUserIds: string[] = [];
  const createdPessoaIds: string[] = [];
  const createdCelulaIds: string[] = [];
  const uploadedFiles: string[] = [];

  beforeAll(async () => {
    const igRes = await pool.query<{ id: string; slug: string }>(
      `SELECT id, slug FROM igrejas_locais WHERE slug IN ('igreja-01', 'igreja-02') ORDER BY slug ASC`
    );
    igreja1Id = igRes.rows[0]!.id;
    igreja2Id = igRes.rows[1]!.id;

    const presbRes = await pool.query<{
      id: string;
      nome_ministerio: string;
      logo_url: string | null;
    }>(`SELECT id, nome_ministerio, logo_url FROM presbiterios LIMIT 1`);
    presbiterioId = presbRes.rows[0]!.id;
    origPresbNomeMinisterio = presbRes.rows[0]!.nome_ministerio;
    origPresbLogoUrl = presbRes.rows[0]!.logo_url;

    const senhaHash = await bcrypt.hash('A13Teste@123', 10);
    const ts = Date.now();

    const createUser = async (
      nome: string,
      email: string,
      papel: 'ADMIN_GLOBAL' | 'ADMIN_LOCAL',
      igrejaId: string | null,
      presbId: string | null
    ) => {
      const pRes = await pool.query<{ id: string }>(
        `INSERT INTO pessoas (igreja_id, nome_completo, email, foto_url, genero, status, lgpd_consent)
         VALUES ($1, $2, $3, '/uploads/avatars/test-avatar.png', 'NAO_INFORMADO', 'ATIVO', TRUE)
         RETURNING id`,
        [igrejaId, nome, email]
      );
      createdPessoaIds.push(pRes.rows[0]!.id);

      const uRes = await pool.query<{ id: string }>(
        `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, precisa_trocar_senha)
         VALUES ($1, $2, $3, TRUE, FALSE) RETURNING id`,
        [pRes.rows[0]!.id, email, senhaHash]
      );
      createdUserIds.push(uRes.rows[0]!.id);

      await pool.query(
        `INSERT INTO usuario_papeis (usuario_id, papel_id, presbiterio_id, igreja_id, ativo)
         SELECT $1, id, $2, $3, TRUE FROM papeis WHERE codigo = $4`,
        [uRes.rows[0]!.id, presbId, presbId ? null : igrejaId, papel]
      );

      const loginRes = await request(app).post('/api/v1/auth/login').send({
        email_login: email,
        senha: 'A13Teste@123',
      });
      expect(loginRes.status).toBe(200);
      return loginRes.body.access_token as string;
    };

    adminGlobalToken = await createUser(
      'Admin Global A13',
      `a13.global.${ts}@jovenspsp.org.br`,
      'ADMIN_GLOBAL',
      null,
      presbiterioId
    );
    adminLocal1Token = await createUser(
      'Admin Local 1 A13',
      `a13.local1.${ts}@jovenspsp.org.br`,
      'ADMIN_LOCAL',
      igreja1Id,
      null
    );
    adminLocal2Token = await createUser(
      'Admin Local 2 A13',
      `a13.local2.${ts}@jovenspsp.org.br`,
      'ADMIN_LOCAL',
      igreja2Id,
      null
    );
  });

  afterAll(async () => {
    for (const relUrl of uploadedFiles) {
      const fullPath = path.join(getUploadsRootDir(), relUrl.replace(/^\/uploads\//, ''));
      if (fs.existsSync(fullPath)) {
        fs.unlinkSync(fullPath);
      }
    }

    await pool.query(
      `UPDATE presbiterios SET nome_ministerio = $2, logo_url = $3 WHERE id = $1`,
      [presbiterioId, origPresbNomeMinisterio, origPresbLogoUrl]
    );

    if (createdCelulaIds.length > 0) {
      await pool.query(`DELETE FROM celulas WHERE id = ANY($1::uuid[])`, [createdCelulaIds]);
    }
    if (createdUserIds.length > 0) {
      await pool.query(`DELETE FROM audit_logs WHERE usuario_id = ANY($1::uuid[])`, [createdUserIds]);
      await pool.query(`DELETE FROM usuario_papeis WHERE usuario_id = ANY($1::uuid[])`, [createdUserIds]);
      await pool.query(`DELETE FROM usuarios WHERE id = ANY($1::uuid[])`, [createdUserIds]);
    }
    if (createdPessoaIds.length > 0) {
      await pool.query(
        `DELETE FROM usuario_papeis WHERE usuario_id IN (SELECT id FROM usuarios WHERE pessoa_id = ANY($1::uuid[]))`,
        [createdPessoaIds]
      );
      await pool.query(`DELETE FROM usuarios WHERE pessoa_id = ANY($1::uuid[])`, [createdPessoaIds]);
      await pool.query(`DELETE FROM pessoas WHERE id = ANY($1::uuid[])`, [createdPessoaIds]);
    }
  });

  it('T26 — PATCH /:id/status (desativar/reativar) vs DELETE /:id (hard delete com snapshot e liberação de CPF/e-mail)', async () => {
    const ts = Date.now().toString().slice(-6);
    const cpf = `519${ts}01`;
    const email = `a13.t26.${ts}@jovenspsp.org.br`;

    const createRes = await request(app)
      .post('/api/v1/pessoas')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id)
      .send({
        categoriaPessoa: 'MEMBRO',
        nomeCompleto: 'Pessoa Ciclo Vida A13',
        cpf,
        email,
        criarAcesso: true,
        perfilAcesso: 'MEMBRO',
        lgpdConsent: true,
      });

    expect(createRes.status).toBe(201);
    const pessoaId = createRes.body.data.id as string;
    createdPessoaIds.push(pessoaId);

    // Desativar
    const deactRes = await request(app)
      .patch(`/api/v1/pessoas/${pessoaId}/status`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id)
      .send({ status: 'INATIVO' });
    expect(deactRes.status).toBe(200);
    expect(deactRes.body.data.status).toBe('INATIVO');

    // CPF não é chave única: permite cadastrar outra pessoa com o mesmo CPF -> 201
    const dupInactiveRes = await request(app)
      .post('/api/v1/pessoas')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id)
      .send({
        categoriaPessoa: 'MEMBRO',
        nomeCompleto: 'Pessoa Mesmo CPF Permitido',
        cpf,
        lgpdConsent: true,
      });
    expect(dupInactiveRes.status).toBe(201);
    createdPessoaIds.push(dupInactiveRes.body.data.id);

    // Reativar
    const reactRes = await request(app)
      .patch(`/api/v1/pessoas/${pessoaId}/status`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id)
      .send({ status: 'ATIVO' });
    expect(reactRes.status).toBe(200);
    expect(reactRes.body.data.status).toBe('ATIVO');

    // ADMIN_LOCAL de outra igreja não pode excluir -> 403
    const crossDeleteRes = await request(app)
      .delete(`/api/v1/pessoas/${pessoaId}`)
      .set('Authorization', `Bearer ${adminLocal2Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja2Id);
    expect(crossDeleteRes.status).toBe(403);

    // Hard delete pela própria igreja -> 200
    const delRes = await request(app)
      .delete(`/api/v1/pessoas/${pessoaId}`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id);
    expect(delRes.status).toBe(200);
    expect(delRes.body.data.deleted).toBe(true);

    // Verifica audit_logs HARD_DELETE
    const auditRes = await pool.query<{ acao: string }>(
      `SELECT acao FROM audit_logs WHERE entidade = 'pessoas' AND entidade_id = $1 AND acao = 'HARD_DELETE'`,
      [pessoaId]
    );
    expect(auditRes.rowCount).toBeGreaterThanOrEqual(1);

    // Recadastro imediato com mesmo CPF e e-mail -> 201
    const recreateRes = await request(app)
      .post('/api/v1/pessoas')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id)
      .send({
        categoriaPessoa: 'MEMBRO',
        nomeCompleto: 'Pessoa Recadastrada A13',
        cpf,
        email,
        lgpdConsent: true,
      });
    expect(recreateRes.status).toBe(201);
    createdPessoaIds.push(recreateRes.body.data.id);
  });

  it('T27 — POST /:id/transferir-celula dentro da mesma igreja e bloqueio 403 CROSS_TENANT_FORBIDDEN', async () => {
    const c1A = await request(app)
      .post('/api/v1/celulas')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id)
      .send({ nome: 'Célula A13 Origem', dia_semana: 'QUARTA', perfil_genero: 'AMBOS' });
    expect(c1A.status).toBe(201);
    createdCelulaIds.push(c1A.body.data.id);

    const c1B = await request(app)
      .post('/api/v1/celulas')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id)
      .send({ nome: 'Célula A13 Destino', dia_semana: 'SEXTA', perfil_genero: 'AMBOS' });
    expect(c1B.status).toBe(201);
    createdCelulaIds.push(c1B.body.data.id);

    const c2A = await request(app)
      .post('/api/v1/celulas')
      .set('Authorization', `Bearer ${adminLocal2Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja2Id)
      .send({ nome: 'Célula A13 Outra Igreja', dia_semana: 'SABADO', perfil_genero: 'AMBOS' });
    expect(c2A.status).toBe(201);
    createdCelulaIds.push(c2A.body.data.id);

    const pessoaRes = await request(app)
      .post('/api/v1/pessoas')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id)
      .send({
        categoriaPessoa: 'MEMBRO',
        nomeCompleto: 'Jovem Transferência Célula A13',
        celulaId: c1A.body.data.id,
        lgpdConsent: true,
      });
    expect(pessoaRes.status).toBe(201);
    const pessoaId = pessoaRes.body.data.id as string;
    createdPessoaIds.push(pessoaId);

    // Transferência válida na mesma igreja
    const transferOk = await request(app)
      .post(`/api/v1/pessoas/${pessoaId}/transferir-celula`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id)
      .send({ celulaDestinoId: c1B.body.data.id, funcao: 'MEMBRO', motivo: 'Mudança de horário' });
    expect(transferOk.status).toBe(200);

    const vinculosRes = await pool.query<{ celula_id: string; ativo: boolean }>(
      `SELECT celula_id, ativo FROM celula_membros WHERE pessoa_id = $1`,
      [pessoaId]
    );
    const origVinculo = vinculosRes.rows.find((r) => r.celula_id === c1A.body.data.id);
    const destVinculo = vinculosRes.rows.find((r) => r.celula_id === c1B.body.data.id);
    expect(origVinculo?.ativo).toBe(false);
    expect(destVinculo?.ativo).toBe(true);

    // Transferência para célula de outra igreja -> 403 CROSS_TENANT_FORBIDDEN
    const transferCross = await request(app)
      .post(`/api/v1/pessoas/${pessoaId}/transferir-celula`)
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO')
      .send({ celulaDestinoId: c2A.body.data.id });
    expect(transferCross.status).toBe(403);
    expect(transferCross.body.error).toBe('CROSS_TENANT_FORBIDDEN');
  });

  it('T28 — POST /api/v1/uploads/imagem valida auth, magic bytes, limites (3MB avatars / 5MB grupos) e serve /uploads com CORP cross-origin', async () => {
    const unauth = await request(app)
      .post('/api/v1/uploads/imagem')
      .send({ dataUrl: `data:image/png;base64,${VALID_PNG_1X1_BASE64}` });
    expect(unauth.status).toBe(401);

    const fakeMime = await request(app)
      .post('/api/v1/uploads/imagem')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({
        dataUrl: `data:image/png;base64,${Buffer.from('not-a-real-png-file').toString('base64')}`,
      });
    expect(fakeMime.status).toBe(400);
    expect(fakeMime.body.error).toBe('INVALID_IMAGE_FORMAT');

    const oversizedBuffer = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(3 * 1024 * 1024 + 10),
    ]);
    const tooLarge = await request(app)
      .post('/api/v1/uploads/imagem')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({ dataUrl: `data:image/png;base64,${oversizedBuffer.toString('base64')}` });
    expect(tooLarge.status).toBe(400);
    expect(tooLarge.body.error).toBe('FILE_TOO_LARGE');

    const validGrupo35Mb = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(Math.floor(3.5 * 1024 * 1024)),
    ]);
    const validGrupoRes = await request(app)
      .post('/api/v1/uploads/imagem')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({
        dataUrl: `data:image/png;base64,${validGrupo35Mb.toString('base64')}`,
        categoria: 'grupos',
      });
    expect(validGrupoRes.status).toBe(201);
    uploadedFiles.push(validGrupoRes.body.data.url as string);

    const oversizedGrupoBuffer = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(5 * 1024 * 1024 + 10),
    ]);
    const tooLargeGrupo = await request(app)
      .post('/api/v1/uploads/imagem')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({
        dataUrl: `data:image/png;base64,${oversizedGrupoBuffer.toString('base64')}`,
        categoria: 'grupos',
      });
    expect(tooLargeGrupo.status).toBe(400);
    expect(tooLargeGrupo.body.error).toBe('FILE_TOO_LARGE');

    const validRes = await request(app)
      .post('/api/v1/uploads/imagem')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .send({
        dataUrl: `data:image/png;base64,${VALID_PNG_1X1_BASE64}`,
        categoria: 'avatars',
      });
    expect(validRes.status).toBe(201);
    const assetUrl = validRes.body.data.url as string;
    expect(assetUrl).toMatch(/^\/uploads\/avatars\/.+\.png$/);
    uploadedFiles.push(assetUrl);

    const getAsset = await request(app).get(assetUrl);
    expect(getAsset.status).toBe(200);
    expect(getAsset.headers['cross-origin-resource-policy']).toBe('cross-origin');
  });

  it('T29 — GET/PATCH /presbiterio/branding e enriquecimento de /auth/me', async () => {
    const getRes = await request(app)
      .get('/api/v1/presbiterio/branding')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id);
    expect(getRes.status).toBe(200);

    const forbiddenPatch = await request(app)
      .patch('/api/v1/presbiterio/branding')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id)
      .send({ nomeMinisterio: 'Tentativa Local' });
    expect(forbiddenPatch.status).toBe(403);

    const patchRes = await request(app)
      .patch('/api/v1/presbiterio/branding')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO')
      .send({
        nomeMinisterio: 'Sistema Jovens PSP Oficial',
        logoUrl: '/uploads/logos/presbiterio-a13.png',
      });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.nome_ministerio).toBe('Sistema Jovens PSP Oficial');
    expect(patchRes.body.data.logo_url).toBe('/uploads/logos/presbiterio-a13.png');

    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO');
    expect(meRes.status).toBe(200);
    expect(meRes.body.usuario.fotoUrl).toBe('/uploads/avatars/test-avatar.png');
    expect(meRes.body.presbiterio.logo_url).toBe('/uploads/logos/presbiterio-a13.png');
    expect(Array.isArray(meRes.body.celulas_lideradas)).toBe(true);
  });

  it('T30 — Regressão: isolamento multi-tenant e bloqueio 403 do ADMIN_GLOBAL no Financeiro', async () => {
    const finGlobalPresb = await request(app)
      .get('/api/v1/financeiro/transacoes')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO');
    expect(finGlobalPresb.status).toBe(403);

    const finGlobalLocal = await request(app)
      .get('/api/v1/financeiro/transacoes')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id);
    expect(finGlobalLocal.status).toBe(403);

    const finLocalOwn = await request(app)
      .get('/api/v1/financeiro/transacoes')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id);
    expect(finLocalOwn.status).toBe(200);

    const finLocalCross = await request(app)
      .get('/api/v1/financeiro/transacoes')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja2Id);
    expect(finLocalCross.status).toBe(403);
  });

  it('Provisionamento de acesso (criação e edição) normaliza e-mail, dispara Resend, faz rollback em erro e login aceita espaços/maiúsculas', async () => {
    const ts = Date.now();
    const sentEmails: Array<{ to: string; senhaProvisoria: string }> = [];

    try {
      // 1. Provisionamento com criarAcesso=true NÃO dispara e-mail (mesmo com Resend indisponível)
      setEmailServiceForTests({
        async sendTemporaryPasswordEmail() {
          throw new Error('Resend unavailable');
        },
        async sendFirstAccessPasswordEmail() {
          throw new Error('Resend unavailable');
        },
      });

      const emailCreateNoSend = `  NoSend.User.${ts}@JovensPSP.ORG.BR `;
      const createWithAccess = await request(app)
        .post('/api/v1/pessoas')
        .set('Authorization', `Bearer ${adminLocal1Token}`)
        .set('X-Context-Modo', 'LOCAL')
        .set('X-Context-Igreja-Id', igreja1Id)
        .send({
          categoriaPessoa: 'MEMBRO',
          nomeCompleto: 'Pessoa Sem Envio No Cadastro',
          email: emailCreateNoSend,
          criarAcesso: true,
          perfilAcesso: 'MEMBRO',
          lgpdConsent: true,
        });
      expect(createWithAccess.status).toBe(201);
      createdPessoaIds.push(createWithAccess.body.data.id as string);

      // 2. Cria pessoa sem usuário, depois concede acesso via PATCH (sem disparar e-mail)
      const sendFirstAccessSpy = async (params: { to: string; senhaInicial: string }) => {
        sentEmails.push({ to: params.to, senhaProvisoria: params.senhaInicial });
        return { id: 'mock-msg-id' };
      };
      setEmailServiceForTests({
        async sendTemporaryPasswordEmail(params) {
          sentEmails.push({ to: params.to, senhaProvisoria: params.senhaProvisoria });
          return { id: 'mock-msg-id' };
        },
        sendFirstAccessPasswordEmail: sendFirstAccessSpy,
      });

      const rawEmail = `  Conceder.Acesso.${ts}@JovensPSP.ORG.BR  `;
      const expectedEmail = `conceder.acesso.${ts}@jovenspsp.org.br`;

      const createNoUser = await request(app)
        .post('/api/v1/pessoas')
        .set('Authorization', `Bearer ${adminLocal1Token}`)
        .set('X-Context-Modo', 'LOCAL')
        .set('X-Context-Igreja-Id', igreja1Id)
        .send({
          categoriaPessoa: 'LIDER',
          nomeCompleto: 'Pessoa Sem Usuario Inicial',
          email: rawEmail.trim(),
          criarAcesso: false,
          lgpdConsent: true,
        });
      expect(createNoUser.status).toBe(201);
      const pessoaId = createNoUser.body.data.id as string;
      createdPessoaIds.push(pessoaId);

      const detailBefore = await request(app)
        .get(`/api/v1/pessoas/${pessoaId}`)
        .set('Authorization', `Bearer ${adminLocal1Token}`)
        .set('X-Context-Modo', 'LOCAL')
        .set('X-Context-Igreja-Id', igreja1Id);
      expect(detailBefore.status).toBe(200);
      expect(detailBefore.body.data.possuiUsuario).toBe(false);

      const grantRes = await request(app)
        .patch(`/api/v1/pessoas/${pessoaId}`)
        .set('Authorization', `Bearer ${adminLocal1Token}`)
        .set('X-Context-Modo', 'LOCAL')
        .set('X-Context-Igreja-Id', igreja1Id)
        .send({
          criarAcesso: true,
          perfilAcesso: 'LIDER_CELULA',
        });
      expect(grantRes.status).toBe(200);
      expect(sentEmails.length).toBe(0);

      const detailAfter = await request(app)
        .get(`/api/v1/pessoas/${pessoaId}`)
        .set('Authorization', `Bearer ${adminLocal1Token}`)
        .set('X-Context-Modo', 'LOCAL')
        .set('X-Context-Igreja-Id', igreja1Id);
      expect(detailAfter.status).toBe(200);
      expect(detailAfter.body.data.possuiUsuario).toBe(true);
      expect(detailAfter.body.data.usuarioEmail).toBe(expectedEmail);

      // 3. E-mail de token de uso único é enviado somente via POST /api/v1/auth/first-access
      const firstAccessRes = await request(app)
        .post('/api/v1/auth/first-access')
        .send({ email: rawEmail });
      expect(firstAccessRes.status).toBe(200);
      expect(sentEmails.length).toBe(1);
      expect(sentEmails[0]!.to).toBe(expectedEmail);
      expect(sentEmails[0]!.senhaProvisoria.length).toBeGreaterThanOrEqual(20);

      // 3b. Confirmar token de primeiro acesso via POST /api/v1/auth/reset-password
      const confirmRes = await request(app).post('/api/v1/auth/reset-password').send({
        token: sentEmails[0]!.senhaProvisoria,
        newPassword: 'SenhaPrimeiroAcesso@2026',
        confirmNewPassword: 'SenhaPrimeiroAcesso@2026',
      });
      expect(confirmRes.status).toBe(200);

      // 4. Login com espaços e maiúsculas deve funcionar via LOWER(TRIM(...))
      const loginRes = await request(app).post('/api/v1/auth/login').send({
        email_login: `  ${expectedEmail.toUpperCase()}  `,
        senha: 'SenhaPrimeiroAcesso@2026',
      });
      expect(loginRes.status).toBe(200);
      expect(loginRes.body.usuario.mustChangePassword).toBe(false);
      expect(loginRes.body.usuario.primeiro_acesso_concluido).toBe(true);
    } finally {
      resetEmailServiceForTests();
    }
  });

  it('T34 — GET /public/manifest retorna logo_url após PATCH /presbiterio/branding e POST /presbiterio/branding/logo', async () => {
    const patchRes = await request(app)
      .patch('/api/v1/presbiterio/branding')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .send({ logoUrl: 'https://cdn.exemplo.com/lighthouse-logo.png' });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.logo_url).toBe('https://cdn.exemplo.com/lighthouse-logo.png');

    const manifestRes = await request(app).get('/api/v1/public/manifest');
    expect(manifestRes.status).toBe(200);
    expect(manifestRes.body.logo_url).toBe('https://cdn.exemplo.com/lighthouse-logo.png');

    const png1x1Base64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const uploadLogoRes = await request(app)
      .post('/api/v1/presbiterio/branding/logo')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .send({ dataUrl: `data:image/png;base64,${png1x1Base64}` });
    expect(uploadLogoRes.status).toBe(200);
    expect(uploadLogoRes.body.data.logo_url).toMatch(/^\/uploads\/logos\/.+\.png$/);

    const manifestAfterUpload = await request(app).get('/api/v1/public/manifest.webmanifest');
    expect(manifestAfterUpload.status).toBe(200);
    expect(manifestAfterUpload.body.logo_url).toBe(uploadLogoRes.body.data.logo_url);
  });
});
