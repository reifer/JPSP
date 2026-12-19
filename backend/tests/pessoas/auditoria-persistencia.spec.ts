import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';
import {
  resetEmailServiceForTests,
  setEmailServiceForTests,
} from '../../src/modules/auth/resend-email.service';

describe('Auditoria de Persistência e Hidratação (Pessoas, Papéis, Grupos e Acesso)', () => {
  const ts = Date.now();
  let igrejaId: string;
  let adminToken: string;
  let adminUserId: string;
  let adminPessoaId: string;
  let celulaId: string;
  let catExtraId: string;
  let targetPessoaId: string;
  let targetUserId: string;
  let legacyLiderPessoaId: string;
  let legacyLiderUserId: string;
  const createdPessoaIds: string[] = [];

  beforeAll(async () => {
    const igRes = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE deleted_at IS NULL ORDER BY created_at ASC LIMIT 1`
    );
    igrejaId = igRes.rows[0]!.id;

    const hash = await bcrypt.hash('AuditPass@123', 10);

    // ADMIN_LOCAL da igreja
    const ap = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES ($1, 'Admin Audit', $2, 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
      [igrejaId, `admin.audit.${ts}@teste.org`]
    );
    adminPessoaId = ap.rows[0]!.id;
    const au = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, primeiro_acesso_concluido)
       VALUES ($1, $2, $3, TRUE, TRUE) RETURNING id`,
      [adminPessoaId, `admin.audit.${ts}@teste.org`, hash]
    );
    adminUserId = au.rows[0]!.id;
    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo)
       SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = 'ADMIN_LOCAL'`,
      [adminUserId, igrejaId]
    );

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email_login: `admin.audit.${ts}@teste.org`,
      senha: 'AuditPass@123',
    });
    adminToken = loginRes.body.access_token as string;

    const celRes = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome) VALUES ($1, $2) RETURNING id`,
      [igrejaId, `Grupo Audit ${ts}`]
    );
    celulaId = celRes.rows[0]!.id;

    const catRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoa_categorias (escopo, igreja_id, nome)
       VALUES ('LOCAL', $1, $2) RETURNING id`,
      [igrejaId, `Cat Audit ${ts}`]
    );
    catExtraId = catRes.rows[0]!.id;

    // Pessoa com categorias + liderança (via usuario_papeis) + papel MEMBRO secundário
    const tp = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, telefone, genero, status, lgpd_consent)
       VALUES ($1, 'Lider Audit', $2, '11911112222', 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
      [igrejaId, `lider.audit.${ts}@teste.org`]
    );
    targetPessoaId = tp.rows[0]!.id;
    createdPessoaIds.push(targetPessoaId);

    const tu = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, primeiro_acesso_concluido)
       VALUES ($1, $2, $3, TRUE, TRUE) RETURNING id`,
      [targetPessoaId, `lider.audit.${ts}@teste.org`, hash]
    );
    targetUserId = tu.rows[0]!.id;

    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo)
       SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = 'MEMBRO'`,
      [targetUserId, igrejaId]
    );
    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, celula_id, ativo)
       SELECT $1, id, $2, $3, TRUE FROM papeis WHERE codigo = 'LIDER_CELULA'`,
      [targetUserId, igrejaId, celulaId]
    );
    await pool.query(
      `INSERT INTO pessoa_categoria_vinculos (pessoa_id, categoria_id) VALUES ($1, $2)`,
      [targetPessoaId, catExtraId]
    );

    // Pessoa legado: LIDER_CELULA sem grupo vinculado
    const lp = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, telefone, genero, status, lgpd_consent)
       VALUES ($1, 'Lider Legado Sem Grupo', $2, '11933334444', 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
      [igrejaId, `legado.audit.${ts}@teste.org`]
    );
    legacyLiderPessoaId = lp.rows[0]!.id;
    createdPessoaIds.push(legacyLiderPessoaId);
    const lu = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, primeiro_acesso_concluido)
       VALUES ($1, $2, $3, TRUE, TRUE) RETURNING id`,
      [legacyLiderPessoaId, `legado.audit.${ts}@teste.org`, hash]
    );
    legacyLiderUserId = lu.rows[0]!.id;
    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo)
       SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = 'LIDER_CELULA'`,
      [legacyLiderUserId, igrejaId]
    );
  });

  afterAll(async () => {
    resetEmailServiceForTests();
    const allPessoas = [...createdPessoaIds, adminPessoaId];
    await pool.query(`DELETE FROM audit_logs WHERE pessoa_id = ANY($1::uuid[]) OR entidade_id = ANY($1::uuid[]) OR usuario_id = $2`, [allPessoas, adminUserId]).catch(() => undefined);
    await pool.query(`DELETE FROM audit_logs WHERE entidade_id = ANY($1::uuid[]) OR usuario_id = $2`, [allPessoas, adminUserId]);
    await pool.query(`DELETE FROM pessoa_categoria_vinculos WHERE pessoa_id = ANY($1::uuid[])`, [allPessoas]);
    await pool.query(`DELETE FROM celula_membros WHERE pessoa_id = ANY($1::uuid[])`, [allPessoas]);
    await pool.query(`DELETE FROM usuario_papeis WHERE usuario_id = ANY($1::uuid[])`, [[adminUserId, targetUserId, legacyLiderUserId]]);
    await pool.query(`DELETE FROM usuarios WHERE pessoa_id = ANY($1::uuid[])`, [allPessoas]);
    await pool.query(`DELETE FROM pessoas WHERE id = ANY($1::uuid[])`, [allPessoas]);
    await pool.query(`DELETE FROM pessoa_categorias WHERE id = $1`, [catExtraId]);
    await pool.query(`DELETE FROM celulas WHERE id = $1`, [celulaId]);
  });

  it('GET /pessoas/:id retorna papel de maior precedência e grupos liderados vindos de usuario_papeis', async () => {
    const res = await request(app)
      .get(`/api/v1/pessoas/${targetPessoaId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaId);

    expect(res.status).toBe(200);
    expect(res.body.data.perfilAcesso).toBe('LIDER_CELULA');
    expect(res.body.data.categoria_ids).toContain(catExtraId);
    expect(res.body.data.celulas_lideradas_ids).toContain(celulaId);
  });

  it('PATCH /pessoas/:id alterando apenas email/telefone preserva vínculos e sincroniza usuarios.email_login', async () => {
    const novoEmail = `lider.audit.novo.${ts}@teste.org`;
    const patchRes = await request(app)
      .patch(`/api/v1/pessoas/${targetPessoaId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaId)
      .send({ email: novoEmail, telefone: '11999998888' });

    expect(patchRes.status).toBe(200);

    const afterGet = await request(app)
      .get(`/api/v1/pessoas/${targetPessoaId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaId);

    expect(afterGet.status).toBe(200);
    expect(afterGet.body.data.email).toBe(novoEmail);
    expect(afterGet.body.data.usuarioEmail).toBe(novoEmail);
    expect(afterGet.body.data.telefone).toBe('+5511999998888');
    expect(afterGet.body.data.categoria_ids).toContain(catExtraId);
    expect(afterGet.body.data.celulas_lideradas_ids).toContain(celulaId);
  });

  it('caso de borda: líder sem grupo permite atualizar telefone simples, mas rejeita envio explícito de celulas_lideradas_ids: []', async () => {
    const okPatch = await request(app)
      .patch(`/api/v1/pessoas/${legacyLiderPessoaId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaId)
      .send({ telefone: '11977776666' });
    expect(okPatch.status).toBe(200);

    const failPatch = await request(app)
      .patch(`/api/v1/pessoas/${legacyLiderPessoaId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaId)
      .send({ perfilAcesso: 'LIDER_CELULA', celulas_lideradas_ids: [] });
    expect(failPatch.status).toBe(400);
  });

  it('provisionUserAccessForPessoa não dispara e-mail na criação com criarAcesso=true', async () => {
    const sendSpy = vi.fn();
    setEmailServiceForTests({
      sendTemporaryPasswordEmail: sendSpy,
      sendFirstAccessPasswordEmail: sendSpy,
    });

    const res = await request(app)
      .post('/api/v1/pessoas')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaId)
      .send({
        categoriaPessoa: 'MEMBRO',
        nomeCompleto: 'Novo Sem Email No Cadastro',
        email: `sem.email.cadastro.${ts}@teste.org`,
        criarAcesso: true,
        perfilAcesso: 'MEMBRO',
        lgpdConsent: true,
      });

    expect(res.status).toBe(201);
    createdPessoaIds.push(res.body.data.id as string);
    expect(sendSpy).not.toHaveBeenCalled();
  });

  it('criar membro sem email e sem acesso -> editar informando email + criarAcesso cria usuarios com flags/timestamps zerados e sem enviar email', async () => {
    const sendSpy = vi.fn();
    setEmailServiceForTests({
      sendTemporaryPasswordEmail: sendSpy,
      sendFirstAccessPasswordEmail: sendSpy,
    });

    const createRes = await request(app)
      .post('/api/v1/pessoas')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaId)
      .send({
        categoriaPessoa: 'MEMBRO',
        nomeCompleto: 'Membro Acesso Tardio',
        criarAcesso: false,
        lgpdConsent: true,
      });
    expect(createRes.status).toBe(201);
    const pessoaId = createRes.body.data.id as string;
    createdPessoaIds.push(pessoaId);

    const emailTardio = `acesso.tardio.${ts}@teste.org`;
    const patchRes = await request(app)
      .patch(`/api/v1/pessoas/${pessoaId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaId)
      .send({
        email: emailTardio,
        criarAcesso: true,
        perfilAcesso: 'MEMBRO',
      });
    expect(patchRes.status).toBe(200);
    expect(sendSpy).not.toHaveBeenCalled();

    const usrCheck = await pool.query<{
      email_login: string;
      ativo: boolean;
      precisa_trocar_senha: boolean;
      primeiro_acesso_concluido: boolean;
      primeiro_acesso_concluido_em: string | null;
      primeiro_acesso_solicitado_em: string | null;
      senha_redefinida_em: string | null;
    }>(
      `SELECT email_login, ativo, precisa_trocar_senha, primeiro_acesso_concluido,
              primeiro_acesso_concluido_em::text, primeiro_acesso_solicitado_em::text, senha_redefinida_em::text
       FROM usuarios WHERE pessoa_id = $1`,
      [pessoaId]
    );
    expect(usrCheck.rowCount).toBe(1);
    const row = usrCheck.rows[0]!;
    expect(row.email_login).toBe(emailTardio);
    expect(row.ativo).toBe(true);
    expect(row.precisa_trocar_senha).toBe(true);
    expect(row.primeiro_acesso_concluido).toBe(false);
    expect(row.primeiro_acesso_concluido_em).toBeNull();
    expect(row.primeiro_acesso_solicitado_em).toBeNull();
    expect(row.senha_redefinida_em).toBeNull();
  });

  it('retorna 409 EMAIL_ALREADY_IN_USE ao tentar usar e-mail já pertencente a outro usuário (case-insensitive)', async () => {
    // 1. Alterando e-mail de pessoa com usuário para e-mail do admin
    const dupUpdateRes = await request(app)
      .patch(`/api/v1/pessoas/${targetPessoaId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaId)
      .send({ email: `  ADMIN.AUDIT.${ts}@TESTE.ORG  ` });
    expect(dupUpdateRes.status).toBe(409);

    // 2. Concedendo acesso tardio com e-mail já usado por outro usuário
    const pSemAcesso = await request(app)
      .post('/api/v1/pessoas')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaId)
      .send({
        categoriaPessoa: 'MEMBRO',
        nomeCompleto: 'Pessoa Conflito Email',
        criarAcesso: false,
        lgpdConsent: true,
      });
    expect(pSemAcesso.status).toBe(201);
    createdPessoaIds.push(pSemAcesso.body.data.id as string);

    const dupGrantRes = await request(app)
      .patch(`/api/v1/pessoas/${pSemAcesso.body.data.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaId)
      .send({
        email: `  ADMIN.AUDIT.${ts}@TESTE.ORG  `,
        criarAcesso: true,
        perfilAcesso: 'MEMBRO',
      });
    expect(dupGrantRes.status).toBe(409);
  });
});
