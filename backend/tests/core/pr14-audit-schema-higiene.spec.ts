import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';
import { seedCore } from '../../src/database/seeds/seed_core';
import * as auditModule from '../../src/shared/middlewares/audit-log.interceptor';

describe('PR-14 [P3] — Governança de audit_logs, Mascaramento PII e Higiene de Schema', () => {
  const ts = Date.now();
  let presbiterioId = '';
  let igrejaId = '';
  let adminGlobalToken = '';
  let adminLocalToken = '';
  let adminLocalUserId = '';
  let adminLocalPessoaId = '';
  let celulaId = '';
  let createdPessoaIds: string[] = [];
  let createdCargoIds: string[] = [];
  let createdCampoIds: string[] = [];
  let createdEscolaIds: string[] = [];
  let createdTurmaIds: string[] = [];
  let createdAcompIds: string[] = [];
  let createdEstudoCatIds: string[] = [];
  let createdAgendaCatIds: string[] = [];
  let createdAtivIds: string[] = [];
  let createdMuralIds: string[] = [];
  let createdFinCatIds: string[] = [];
  let createdFinCcIds: string[] = [];
  let createdFinContaIds: string[] = [];
  let createdFinContatoCatIds: string[] = [];

  beforeAll(async () => {
    const presbRes = await pool.query<{ id: string }>(`SELECT id FROM presbiterios LIMIT 1`);
    presbiterioId = presbRes.rows[0]!.id;

    const igRes = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE slug = 'igreja-01' AND deleted_at IS NULL LIMIT 1`
    );
    igrejaId = igRes.rows[0]!.id;

    const globalLogin = await request(app).post('/api/v1/auth/login').send({
      email_login: 'admin@jovenspsp.org.br',
      senha: 'Admin@JPSP2026',
    });
    expect(globalLogin.status).toBe(200);
    adminGlobalToken = globalLogin.body.access_token as string;

    const hash = await bcrypt.hash('Pr14Pass@123', 10);
    const emailLocal = `pr14.admin.local.${ts}@teste.org`;
    const pRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES ($1, 'Admin Local PR14', $2, 'NAO_INFORMADO', 'ATIVO', TRUE)
       RETURNING id`,
      [igrejaId, emailLocal]
    );
    adminLocalPessoaId = pRes.rows[0]!.id;

    const uRes = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, primeiro_acesso_concluido)
       VALUES ($1, $2, $3, TRUE, TRUE)
       RETURNING id`,
      [adminLocalPessoaId, emailLocal, hash]
    );
    adminLocalUserId = uRes.rows[0]!.id;

    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo)
       SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = 'ADMIN_LOCAL'`,
      [adminLocalUserId, igrejaId]
    );

    const localLogin = await request(app).post('/api/v1/auth/login').send({
      email_login: emailLocal,
      senha: 'Pr14Pass@123',
    });
    expect(localLogin.status).toBe(200);
    adminLocalToken = localLogin.body.access_token as string;

    const celRes = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome) VALUES ($1, $2) RETURNING id`,
      [igrejaId, `Grupo PR14 ${ts}`]
    );
    celulaId = celRes.rows[0]!.id;
  });

  afterAll(async () => {
    if (createdAtivIds.length > 0) {
      await pool.query(`DELETE FROM agenda_atividades WHERE id = ANY($1::uuid[])`, [createdAtivIds]);
    }
    if (createdAgendaCatIds.length > 0) {
      await pool.query(`DELETE FROM agenda_categorias WHERE id = ANY($1::uuid[])`, [createdAgendaCatIds]);
    }
    if (createdMuralIds.length > 0) {
      await pool.query(`DELETE FROM agenda_murais WHERE id = ANY($1::uuid[])`, [createdMuralIds]);
    }
    if (createdAcompIds.length > 0) {
      await pool.query(`DELETE FROM ensino_acompanhamentos WHERE id = ANY($1::uuid[])`, [createdAcompIds]);
    }
    if (createdTurmaIds.length > 0) {
      await pool.query(`DELETE FROM ensino_turmas WHERE id = ANY($1::uuid[])`, [createdTurmaIds]);
    }
    if (createdEscolaIds.length > 0) {
      await pool.query(`DELETE FROM ensino_escolas WHERE id = ANY($1::uuid[])`, [createdEscolaIds]);
    }
    if (createdEstudoCatIds.length > 0) {
      await pool.query(`DELETE FROM ensino_estudo_categorias WHERE id = ANY($1::uuid[])`, [createdEstudoCatIds]);
    }
    if (createdFinCatIds.length > 0) {
      await pool.query(`DELETE FROM financeiro_categorias WHERE id = ANY($1::uuid[])`, [createdFinCatIds]);
    }
    if (createdFinCcIds.length > 0) {
      await pool.query(`DELETE FROM financeiro_centros_custos WHERE id = ANY($1::uuid[])`, [createdFinCcIds]);
    }
    if (createdFinContaIds.length > 0) {
      await pool.query(`DELETE FROM financeiro_contas WHERE id = ANY($1::uuid[])`, [createdFinContaIds]);
    }
    if (createdFinContatoCatIds.length > 0) {
      await pool.query(`DELETE FROM financeiro_contato_categorias WHERE id = ANY($1::uuid[])`, [createdFinContatoCatIds]);
    }
    if (createdCargoIds.length > 0) {
      await pool.query(`DELETE FROM pessoa_cargos WHERE id = ANY($1::uuid[])`, [createdCargoIds]);
    }
    if (createdCampoIds.length > 0) {
      await pool.query(`DELETE FROM pessoa_campos_adicionais WHERE id = ANY($1::uuid[])`, [createdCampoIds]);
    }
    if (celulaId) {
      await pool.query(`DELETE FROM celulas WHERE id = $1`, [celulaId]);
    }
    const allPessoas = [...createdPessoaIds, adminLocalPessoaId].filter(Boolean);
    if (allPessoas.length > 0) {
      await pool.query(`DELETE FROM pessoa_vinculos_familiares WHERE pessoa_id = ANY($1::uuid[]) OR pessoa_relacionada_id = ANY($1::uuid[])`, [allPessoas]);
      await pool.query(`DELETE FROM celula_membros WHERE pessoa_id = ANY($1::uuid[])`, [allPessoas]);
      await pool.query(`DELETE FROM usuarios WHERE pessoa_id = ANY($1::uuid[])`, [allPessoas]);
      await pool.query(`DELETE FROM pessoas WHERE id = ANY($1::uuid[])`, [allPessoas]);
    }
  });

  it('DB-11 & API-20: remove auditLogInterceptor, bloqueia UPDATE/DELETE/TRUNCATE em audit_logs e preserva ON DELETE SET NULL', async () => {
    expect((auditModule as Record<string, unknown>).auditLogInterceptor).toBeUndefined();
    expect(auditModule.AUDIT_LOG_RETENTION_DAYS).toBe(730);

    // Cria pessoa com usuário sem histórico operacional para testar log + hardDelete (ON DELETE SET NULL)
    const emailTemp = `pr14.temp.${ts}@teste.org`;
    const tempPassHash = await bcrypt.hash('Temp@12345', 10);
    const tp = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES ($1, 'Pessoa Temp Audit', $2, 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
      [igrejaId, emailTemp]
    );
    const tempPessoaId = tp.rows[0]!.id;
    const tu = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, primeiro_acesso_concluido)
       VALUES ($1, $2, $3, TRUE, TRUE) RETURNING id`,
      [tempPessoaId, emailTemp, tempPassHash]
    );
    const tempUserId = tu.rows[0]!.id;

    await auditModule.recordAuditLog({
      usuario_id: tempUserId,
      presbiterio_id: presbiterioId,
      igreja_id: igrejaId,
      entidade: 'usuarios',
      entidade_id: tempUserId,
      acao: 'PR14_IMMUTABILITY_TEST',
      dados_novos: { ok: true },
    });

    const rowRes = await pool.query<{ id: string }>(
      `SELECT id FROM audit_logs WHERE entidade_id = $1 AND acao = 'PR14_IMMUTABILITY_TEST' LIMIT 1`,
      [tempUserId]
    );
    const auditId = rowRes.rows[0]!.id;

    await expect(
      pool.query(`UPDATE audit_logs SET acao = 'TAMPERED' WHERE id = $1`, [auditId])
    ).rejects.toMatchObject({ code: '55000' });

    await expect(
      pool.query(`UPDATE audit_logs SET usuario_id = NULL WHERE id = $1`, [auditId])
    ).rejects.toMatchObject({ code: '55000' });

    await expect(
      pool.query(`DELETE FROM audit_logs WHERE id = $1`, [auditId])
    ).rejects.toMatchObject({ code: '55000' });

    await expect(pool.query(`TRUNCATE audit_logs`)).rejects.toMatchObject({ code: '55000' });

    // Hard delete da pessoa remove usuario pai -> ON DELETE SET NULL deve funcionar preservando o registro
    const delRes = await request(app)
      .delete(`/api/v1/pessoas/${tempPessoaId}`)
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaId);
    expect(delRes.status).toBe(200);

    const preserved = await pool.query<{ usuario_id: string | null; acao: string }>(
      `SELECT usuario_id, acao FROM audit_logs WHERE id = $1`,
      [auditId]
    );
    expect(preserved.rowCount).toBe(1);
    expect(preserved.rows[0]!.usuario_id).toBeNull();
    expect(preserved.rows[0]!.acao).toBe('PR14_IMMUTABILITY_TEST');
  });

  it('SEC-19 & API-20: sanitizeAuditPayload e mutações HTTP mascaram PII sem expor CPF/e-mail/endereço/segredos', async () => {
    const sampleDate = new Date('2026-05-10T12:00:00.000Z');
    const circular: Record<string, unknown> = { ok: true };
    circular.self = circular;
    const sanitized = auditModule.sanitizeAuditPayload({
      cpf: '123.456.789-01',
      documento_2: 'RG9876543',
      email: 'joao.silva@igreja.org.br',
      telefone: '(11) 98765-4321',
      endereco_logradouro: 'Rua das Flores',
      endereco_numero: '123',
      endereco_bairro: 'Centro',
      endereco_cep: '01310-100',
      anotacoes_privadas: 'Nota pastoral confidencial',
      data_nascimento: '1998-04-15',
      senha_hash: '$2b$10$secret',
      token: 'raw-secret-token',
      created_at: sampleDate,
      circular,
    }) as Record<string, unknown>;

    expect(sanitized.cpf).toBe('***.456.789-**');
    expect(sanitized.documento_2).toBe('***43');
    expect(sanitized.email).toBe('j***@igreja.org.br');
    expect(sanitized.telefone).toBe('***4321');
    expect(sanitized.endereco_logradouro).toBe('[MASCARADO]');
    expect(sanitized.endereco_numero).toBe('[MASCARADO]');
    expect(sanitized.endereco_bairro).toBe('[MASCARADO]');
    expect(sanitized.endereco_cep).toBe('01***-***');
    expect(sanitized.anotacoes_privadas).toBe('[MASCARADO]');
    expect(sanitized.data_nascimento).toBe('1998-**-**');
    expect(sanitized.senha_hash).toBeUndefined();
    expect(sanitized.token).toBeUndefined();
    expect(sanitized.created_at).toBe('2026-05-10T12:00:00.000Z');
    expect((sanitized.circular as Record<string, unknown>).self).toBe('[CIRCULAR]');

    // Mutação HTTP real em POST /pessoas
    const cpfRaw = `419${String(ts).slice(-6)}91`;
    const emailRaw = `joao.pr14.${ts}@igreja.org.br`;
    const createRes = await request(app)
      .post('/api/v1/pessoas')
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaId)
      .send({
        categoriaPessoa: 'MEMBRO',
        nomeCompleto: 'João Mascarado PR14',
        cpf: cpfRaw,
        email: emailRaw,
        telefone: '11998877665',
        dataNascimento: '1999-08-21',
        endereco_logradouro: 'Avenida Paulista',
        endereco_numero: '1000',
        endereco_bairro: 'Bela Vista',
        endereco_cep: '01310-100',
        anotacoes_privadas: 'Observação restrita PR14',
        semCelula: true,
        lgpdConsent: true,
      });
    expect(createRes.status).toBe(201);
    const pessoaId = createRes.body.data.id as string;
    createdPessoaIds.push(pessoaId);

    const auditPessoa = await pool.query<{ dados_novos: Record<string, unknown> }>(
      `SELECT dados_novos FROM audit_logs WHERE entidade = 'pessoas' AND entidade_id = $1 AND acao = 'CREATE' LIMIT 1`,
      [pessoaId]
    );
    expect(auditPessoa.rowCount).toBe(1);
    const dn = auditPessoa.rows[0]!.dados_novos;
    const dnText = JSON.stringify(dn);
    expect(dnText).not.toContain(cpfRaw);
    expect(dnText).not.toContain(emailRaw);
    expect(dnText).not.toContain('Avenida Paulista');
    expect(dnText).not.toContain('Observação restrita PR14');
    expect(dn.email).toBe('j***@igreja.org.br');
    expect(dn.endereco_logradouro).toBe('[MASCARADO]');
    expect(dn.anotacoes_privadas).toBe('[MASCARADO]');
    expect(dn.status).toBe('ATIVO');

    // Endpoints que antes não auditavam (API-20): lote, cargos, ensino, agenda
    const cargoRes = await request(app)
      .post('/api/v1/pessoas/cargos')
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaId)
      .send({ nome: `Cargo PR14 ${ts}` });
    expect(cargoRes.status).toBe(201);
    createdCargoIds.push(cargoRes.body.data.id as string);

    const batchRes = await request(app)
      .post('/api/v1/pessoas/lote')
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaId)
      .send({
        pessoa_ids: [pessoaId],
        acao: 'ATRIBUIR_CARGO',
        referencia_id: cargoRes.body.data.id,
      });
    expect(batchRes.status).toBe(200);

    const escolaRes = await request(app)
      .post('/api/v1/ensino/escolas')
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaId)
      .send({ nome: `Escola PR14 ${ts}` });
    expect(escolaRes.status).toBe(201);
    createdEscolaIds.push(escolaRes.body.data.id as string);

    const muralRes = await request(app)
      .post('/api/v1/agenda/murais')
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaId)
      .send({ tipo_item: 'TEXTO', titulo: `Aviso PR14 ${ts}`, conteudo_texto: 'Texto do mural' });
    expect(muralRes.status).toBe(201);
    createdMuralIds.push(muralRes.body.data.id as string);

    const auditNewEndpoints = await pool.query<{ entidade: string; acao: string }>(
      `SELECT entidade, acao FROM audit_logs
       WHERE entidade_id = ANY($1::uuid[])
       ORDER BY created_at ASC`,
      [[cargoRes.body.data.id, pessoaId, escolaRes.body.data.id, muralRes.body.data.id]]
    );
    const pairs = auditNewEndpoints.rows.map((r) => `${r.entidade}:${r.acao}`);
    expect(pairs).toContain('pessoa_cargos:CREATE');
    expect(pairs).toContain('pessoas:BATCH_ATRIBUIR_CARGO');
    expect(pairs).toContain('ensino_escolas:CREATE');
    expect(pairs).toContain('agenda_murais:CREATE');
  });

  it('DB-09: garante unicidade case-insensitive com TRIM em taxonomias/cadastros e idempotência do seedCore()', async () => {
    // 1. ensino_estudo_categorias
    const estCat = await request(app)
      .post('/api/v1/ensino/estudos/categorias')
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaId)
      .send({ nome: `Estudo Cat ${ts}` });
    expect(estCat.status).toBe(201);
    createdEstudoCatIds.push(estCat.body.data.id as string);

    const estCatDup = await request(app)
      .post('/api/v1/ensino/estudos/categorias')
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaId)
      .send({ nome: `  ESTUDO CAT ${ts}  ` });
    expect(estCatDup.status).toBe(409);

    // 2. agenda_categorias
    const agCat = await request(app)
      .post('/api/v1/agenda/categorias')
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaId)
      .send({ nome: `Agenda Cat ${ts}`, cor_hex: '#1E3A8A' });
    expect(agCat.status).toBe(201);
    createdAgendaCatIds.push(agCat.body.data.id as string);

    const agCatDup = await request(app)
      .post('/api/v1/agenda/categorias')
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaId)
      .send({ nome: `  agenda cat ${ts} `, cor_hex: '#1E3A8A' });
    expect(agCatDup.status).toBe(409);

    // 3. pessoa_cargos & pessoa_campos_adicionais
    const cargo = await pool.query<{ id: string }>(
      `INSERT INTO pessoa_cargos (escopo, igreja_id, nome) VALUES ('LOCAL', $1, $2) RETURNING id`,
      [igrejaId, `Cargo Unique ${ts}`]
    );
    createdCargoIds.push(cargo.rows[0]!.id);
    await expect(
      pool.query(`INSERT INTO pessoa_cargos (escopo, igreja_id, nome) VALUES ('LOCAL', $1, $2)`, [
        igrejaId,
        `  CARGO UNIQUE ${ts} `,
      ])
    ).rejects.toMatchObject({ code: '23505' });

    const campo = await pool.query<{ id: string }>(
      `INSERT INTO pessoa_campos_adicionais (escopo, igreja_id, rotulo, tipo_campo)
       VALUES ('LOCAL', $1, $2, 'SHORT_TEXT') RETURNING id`,
      [igrejaId, `Campo Unique ${ts}`]
    );
    createdCampoIds.push(campo.rows[0]!.id);
    await expect(
      pool.query(
        `INSERT INTO pessoa_campos_adicionais (escopo, igreja_id, rotulo, tipo_campo)
         VALUES ('LOCAL', $1, $2, 'SHORT_TEXT')`,
        [igrejaId, `  campo unique ${ts}  `]
      )
    ).rejects.toMatchObject({ code: '23505' });

    // 4. ensino_escolas, financeiro_*, celula_categorias(sistema) e presbiterios(sigla)
    const esc = await pool.query<{ id: string }>(
      `INSERT INTO ensino_escolas (escopo, igreja_id, nome) VALUES ('LOCAL', $1, $2) RETURNING id`,
      [igrejaId, `Escola Unique ${ts}`]
    );
    createdEscolaIds.push(esc.rows[0]!.id);
    await expect(
      pool.query(`INSERT INTO ensino_escolas (escopo, igreja_id, nome) VALUES ('LOCAL', $1, $2)`, [
        igrejaId,
        `  ESCOLA UNIQUE ${ts} `,
      ])
    ).rejects.toMatchObject({ code: '23505' });

    const fc = await pool.query<{ id: string }>(
      `INSERT INTO financeiro_categorias (escopo, igreja_id, nome, tipo) VALUES ('LOCAL', $1, $2, 'DESPESA') RETURNING id`,
      [igrejaId, `FinCat ${ts}`]
    );
    createdFinCatIds.push(fc.rows[0]!.id);
    await expect(
      pool.query(
        `INSERT INTO financeiro_categorias (escopo, igreja_id, nome, tipo) VALUES ('LOCAL', $1, $2, 'DESPESA')`,
        [igrejaId, `  fincat ${ts} `]
      )
    ).rejects.toMatchObject({ code: '23505' });

    const fcc = await pool.query<{ id: string }>(
      `INSERT INTO financeiro_centros_custos (escopo, igreja_id, nome) VALUES ('LOCAL', $1, $2) RETURNING id`,
      [igrejaId, `FinCC ${ts}`]
    );
    createdFinCcIds.push(fcc.rows[0]!.id);
    await expect(
      pool.query(
        `INSERT INTO financeiro_centros_custos (escopo, igreja_id, nome) VALUES ('LOCAL', $1, $2)`,
        [igrejaId, `  FINCC ${ts} `]
      )
    ).rejects.toMatchObject({ code: '23505' });

    const fconta = await pool.query<{ id: string }>(
      `INSERT INTO financeiro_contas (escopo, igreja_id, nome) VALUES ('LOCAL', $1, $2) RETURNING id`,
      [igrejaId, `Conta Unique ${ts}`]
    );
    createdFinContaIds.push(fconta.rows[0]!.id);
    await expect(
      pool.query(
        `INSERT INTO financeiro_contas (escopo, igreja_id, nome) VALUES ('LOCAL', $1, $2)`,
        [igrejaId, `  conta unique ${ts} `]
      )
    ).rejects.toMatchObject({ code: '23505' });

    const fconCat = await pool.query<{ id: string }>(
      `INSERT INTO financeiro_contato_categorias (escopo, igreja_id, nome) VALUES ('LOCAL', $1, $2) RETURNING id`,
      [igrejaId, `ContatoCat ${ts}`]
    );
    createdFinContatoCatIds.push(fconCat.rows[0]!.id);
    await expect(
      pool.query(
        `INSERT INTO financeiro_contato_categorias (escopo, igreja_id, nome) VALUES ('LOCAL', $1, $2)`,
        [igrejaId, `  CONTATOCAT ${ts} `]
      )
    ).rejects.toMatchObject({ code: '23505' });

    await expect(
      pool.query(
        `INSERT INTO celula_categorias (presbiterio_id, igreja_id, nome, is_sistema)
         VALUES (NULL, NULL, '  jovens  ', TRUE)`
      )
    ).rejects.toMatchObject({ code: '23505' });

    await expect(
      pool.query(`INSERT INTO presbiterios (nome, sigla) VALUES ('Outro', ' psp ')`)
    ).rejects.toMatchObject({ code: '23505' });

    // Reexecução de seedCore() deve permanecer 100% idempotente
    await expect(seedCore()).resolves.toBeUndefined();
  });

  it('DB-20 & DB-22: valida CHECK de biometria/cores hex e ausência de defaults geográficos hardcoded', async () => {
    await expect(
      pool.query(
        `UPDATE usuarios SET biometria_habilitada = TRUE, credencial_biometria_id = NULL WHERE id = $1`,
        [adminLocalUserId]
      )
    ).rejects.toMatchObject({ code: '23514' });

    await expect(
      pool.query(
        `INSERT INTO igrejas_locais (presbiterio_id, nome_igreja, nome_juventude, slug, cor_primaria)
         VALUES ($1, 'Teste Hex', 'Teste Hex', $2, 'azul')`,
        [presbiterioId, `hex-invalido-${ts}`]
      )
    ).rejects.toMatchObject({ code: '23514' });

    await expect(
      pool.query(
        `INSERT INTO agenda_categorias (escopo, igreja_id, nome, cor_hex)
         VALUES ('LOCAL', $1, $2, '#12345')`,
        [igrejaId, `Hex Invalido ${ts}`]
      )
    ).rejects.toMatchObject({ code: '23514' });

    const minPessoa = await pool.query<{
      id: string;
      endereco_cidade: string | null;
      endereco_estado: string | null;
      endereco_pais: string | null;
    }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, lgpd_consent)
       VALUES ($1, 'Pessoa Sem Default Geo', TRUE)
       RETURNING id, endereco_cidade, endereco_estado, endereco_pais`,
      [igrejaId]
    );
    createdPessoaIds.push(minPessoa.rows[0]!.id);
    expect(minPessoa.rows[0]!.endereco_cidade).toBeNull();
    expect(minPessoa.rows[0]!.endereco_estado).toBeNull();
    expect(minPessoa.rows[0]!.endereco_pais).toBeNull();

    const minCel = await pool.query<{
      id: string;
      cidade: string | null;
      estado: string | null;
      pais: string | null;
    }>(
      `INSERT INTO celulas (igreja_id, nome)
       VALUES ($1, $2)
       RETURNING id, cidade, estado, pais`,
      [igrejaId, `Celula Sem Default Geo ${ts}`]
    );
    const minCelId = minCel.rows[0]!.id;
    expect(minCel.rows[0]!.cidade).toBeNull();
    expect(minCel.rows[0]!.estado).toBeNull();
    expect(minCel.rows[0]!.pais).toBeNull();
    await pool.query(`DELETE FROM celulas WHERE id = $1`, [minCelId]);
  });

  it('DB-19 & DB-14: sincroniza pessoas.sem_celula em addMembro/updateMembro e mantém simetria SPOUSE/visitantes', async () => {
    const p1Res = await request(app)
      .post('/api/v1/pessoas')
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaId)
      .send({
        categoriaPessoa: 'MEMBRO',
        nomeCompleto: 'Pessoa Sync Sem Celula',
        semCelula: true,
        lgpdConsent: true,
      });
    expect(p1Res.status).toBe(201);
    expect(p1Res.body.data.sem_celula).toBe(true);
    const p1Id = p1Res.body.data.id as string;
    createdPessoaIds.push(p1Id);

    const addRes = await request(app)
      .post(`/api/v1/celulas/${celulaId}/membros`)
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaId)
      .send({ pessoa_id: p1Id, funcao: 'MEMBRO' });
    expect(addRes.status).toBe(201);
    const membroId = addRes.body.data.id as string;

    const afterAdd = await pool.query<{ sem_celula: boolean }>(
      `SELECT sem_celula FROM pessoas WHERE id = $1`,
      [p1Id]
    );
    expect(afterAdd.rows[0]!.sem_celula).toBe(false);

    const deactRes = await request(app)
      .patch(`/api/v1/celulas/${celulaId}/membros/${membroId}`)
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaId)
      .send({ ativo: false });
    expect(deactRes.status).toBe(200);

    const afterDeact = await pool.query<{ sem_celula: boolean }>(
      `SELECT sem_celula FROM pessoas WHERE id = $1`,
      [p1Id]
    );
    expect(afterDeact.rows[0]!.sem_celula).toBe(true);

    // Sincronia SPOUSE bidirecional
    const p2Res = await request(app)
      .post('/api/v1/pessoas')
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaId)
      .send({
        categoriaPessoa: 'MEMBRO',
        nomeCompleto: 'Conjuge Sync PR14',
        estadoCivil: 'CASADO',
        conjugePessoaId: p1Id,
        semCelula: true,
        lgpdConsent: true,
      });
    expect(p2Res.status).toBe(201);
    const p2Id = p2Res.body.data.id as string;
    createdPessoaIds.push(p2Id);

    const spouseLinks = await pool.query<{ pessoa_id: string; pessoa_relacionada_id: string }>(
      `SELECT pessoa_id, pessoa_relacionada_id
       FROM pessoa_vinculos_familiares
       WHERE tipo_vinculo = 'SPOUSE'
         AND ((pessoa_id = $1 AND pessoa_relacionada_id = $2) OR (pessoa_id = $2 AND pessoa_relacionada_id = $1))`,
      [p1Id, p2Id]
    );
    expect(spouseLinks.rowCount).toBe(2);

    // Regra qtd_visitantes >= COUNT(celula_reuniao_visitantes)
    const reuniaoRes = await request(app)
      .post(`/api/v1/celulas/${celulaId}/reunioes`)
      .set('Authorization', `Bearer ${adminLocalToken}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igrejaId)
      .send({
        data_reuniao: '2026-12-20',
        tema: 'Reunião Visitantes PR14',
        qtd_visitantes: 1,
        visitantes: [{ nome: 'Vis 1' }, { nome: 'Vis 2' }, { nome: 'Vis 3' }],
        presencas: [{ pessoa_id: p1Id, presente: true }],
        recepcao_descricao: 'Recepção OK',
        recepcao_nota: 8,
        quebra_gelo_descricao: 'Quebra-gelo OK',
        quebra_gelo_nota: 8,
        musica_descricao: 'Música OK',
        musica_nota: 9,
        mensagem_descricao: 'Mensagem OK',
        mensagem_nota: 9,
        comunhao_descricao: 'Comunhão OK',
        comunhao_nota: 9,
        avaliacao_grupo_nota: 9,
        avaliacao_lider_nota: 9,
        nota_geral: 9,
        observacoes: 'Observações OK',
      });
    expect(reuniaoRes.status).toBe(201);
    expect(reuniaoRes.body.data.qtd_visitantes).toBe(3);

    void adminGlobalToken;
  });
});
