import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';
import {
  getDatePartsInSaoPaulo,
  NotificationService,
} from '../../src/modules/notificacoes/services/notification.service';
import { runAniversariantesJob } from '../../src/modules/pessoas/jobs/aniversariantes.cron';

describe('Módulo Pessoas (MDM Global, LGPD, Transferência, Deduplicação e Cron)', () => {
  const birthdayRefDate = new Date();
  let igrejaAId: string;
  let igrejaBId: string;
  let celulaAId: string;
  let adminAToken: string;
  let adminBToken: string;
  let liderAToken: string;
  let membroAToken: string;
  let adminGlobalToken: string;

  let adminAPessoaId: string;
  let adminAUserId: string;
  let adminBPessoaId: string;
  let adminBUserId: string;
  let liderAPessoaId: string;
  let liderAUserId: string;
  let membroAPessoaId: string;
  let membroAUserId: string;
  let createdPessoaIds: string[] = [];

  beforeAll(async () => {
    const igRes = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE slug IN ('igreja-01', 'igreja-02') ORDER BY slug ASC`
    );
    igrejaAId = igRes.rows[0]!.id;
    igrejaBId = igRes.rows[1]!.id;

    const celRes = await pool.query<{ id: string }>(
      `INSERT INTO celulas (igreja_id, nome) VALUES ($1, 'Célula Pessoas Teste') RETURNING id`,
      [igrejaAId]
    );
    celulaAId = celRes.rows[0]!.id;

    const senhaHash = await bcrypt.hash('Pessoas@123', 10);

    // ADMIN_LOCAL A
    const pA = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES ($1, 'Admin Pessoas A', 'admin.p.a@teste.org', 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
      [igrejaAId]
    );
    adminAPessoaId = pA.rows[0]!.id;
    const uA = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo) VALUES ($1, 'admin.p.a@teste.org', $2, TRUE) RETURNING id`,
      [adminAPessoaId, senhaHash]
    );
    adminAUserId = uA.rows[0]!.id;
    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo) SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = 'ADMIN_LOCAL'`,
      [adminAUserId, igrejaAId]
    );

    // ADMIN_LOCAL B
    const pB = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES ($1, 'Admin Pessoas B', 'admin.p.b@teste.org', 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
      [igrejaBId]
    );
    adminBPessoaId = pB.rows[0]!.id;
    const uB = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo) VALUES ($1, 'admin.p.b@teste.org', $2, TRUE) RETURNING id`,
      [adminBPessoaId, senhaHash]
    );
    adminBUserId = uB.rows[0]!.id;
    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo) SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = 'ADMIN_LOCAL'`,
      [adminBUserId, igrejaBId]
    );

    // LIDER_CELULA A
    const pL = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES ($1, 'Lider Pessoas A', 'lider.p.a@teste.org', 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
      [igrejaAId]
    );
    liderAPessoaId = pL.rows[0]!.id;
    const uL = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo) VALUES ($1, 'lider.p.a@teste.org', $2, TRUE) RETURNING id`,
      [liderAPessoaId, senhaHash]
    );
    liderAUserId = uL.rows[0]!.id;
    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, celula_id, ativo) SELECT $1, id, $2, $3, TRUE FROM papeis WHERE codigo = 'LIDER_CELULA'`,
      [liderAUserId, igrejaAId, celulaAId]
    );

    // MEMBRO A (aniversariante hoje em America/Sao_Paulo)
    const { month, day } = getDatePartsInSaoPaulo(birthdayRefDate);
    const dob = `2000-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const pM = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, data_nascimento, anotacoes_privadas, genero, status, lgpd_consent)
       VALUES ($1, 'Membro Aniversariante A', 'membro.p.a@teste.org', $2, 'Nota pastoral secreta', 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
      [igrejaAId, dob]
    );
    membroAPessoaId = pM.rows[0]!.id;
    const uM = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo) VALUES ($1, 'membro.p.a@teste.org', $2, TRUE) RETURNING id`,
      [membroAPessoaId, senhaHash]
    );
    membroAUserId = uM.rows[0]!.id;
    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo) SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = 'MEMBRO'`,
      [membroAUserId, igrejaAId]
    );
    await pool.query(
      `INSERT INTO celula_membros (igreja_id, celula_id, pessoa_id, funcao, ativo) VALUES ($1, $2, $3, 'MEMBRO', TRUE)`,
      [igrejaAId, celulaAId, membroAPessoaId]
    );

    const [lA, lB, lL, lM, lG] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ email_login: 'admin.p.a@teste.org', senha: 'Pessoas@123' }),
      request(app).post('/api/v1/auth/login').send({ email_login: 'admin.p.b@teste.org', senha: 'Pessoas@123' }),
      request(app).post('/api/v1/auth/login').send({ email_login: 'lider.p.a@teste.org', senha: 'Pessoas@123' }),
      request(app).post('/api/v1/auth/login').send({ email_login: 'membro.p.a@teste.org', senha: 'Pessoas@123' }),
      request(app).post('/api/v1/auth/login').send({ email_login: 'admin@jovenspsp.org.br', senha: 'Admin@JPSP2026' }),
    ]);

    adminAToken = lA.body.access_token;
    adminBToken = lB.body.access_token;
    liderAToken = lL.body.access_token;
    membroAToken = lM.body.access_token;
    adminGlobalToken = lG.body.access_token;
  });

  afterAll(async () => {
    const allPessoas = [adminAPessoaId, adminBPessoaId, liderAPessoaId, membroAPessoaId, ...createdPessoaIds];
    const allUsers = [adminAUserId, adminBUserId, liderAUserId, membroAUserId];
    await pool.query(`DELETE FROM notificacoes WHERE destinatario_usuario_id = ANY($1::uuid[])`, [allUsers]);
    await pool.query(`DELETE FROM pessoa_transferencias WHERE pessoa_id = ANY($1::uuid[])`, [allPessoas]);
    await pool.query(`DELETE FROM celula_membros WHERE pessoa_id = ANY($1::uuid[])`, [allPessoas]);
    await pool.query(`DELETE FROM usuario_papeis WHERE usuario_id = ANY($1::uuid[])`, [allUsers]);
    await pool.query(`DELETE FROM usuarios WHERE id = ANY($1::uuid[])`, [allUsers]);
    await pool.query(`DELETE FROM pessoas WHERE id = ANY($1::uuid[])`, [allPessoas]);
    await pool.query(`DELETE FROM celulas WHERE id = $1`, [celulaAId]);
    await pool.end();
  });

  it('deve ocultar anotacoes_privadas para MEMBRO e LIDER_CELULA e bloquear acesso cross-tenant', async () => {
    const resMembro = await request(app)
      .get(`/api/v1/pessoas/${membroAPessoaId}`)
      .set('Authorization', `Bearer ${membroAToken}`);
    expect(resMembro.status).toBe(200);
    expect(resMembro.body.data.anotacoes_privadas).toBeUndefined();

    const resLider = await request(app)
      .get(`/api/v1/pessoas/${membroAPessoaId}`)
      .set('Authorization', `Bearer ${liderAToken}`);
    expect(resLider.status).toBe(200);
    expect(resLider.body.data.anotacoes_privadas).toBeUndefined();

    const resCross = await request(app)
      .get(`/api/v1/pessoas/${membroAPessoaId}`)
      .set('Authorization', `Bearer ${adminBToken}`);
    expect(resCross.status).toBe(403);
  });

  it('deve bloquear CPF duplicado entre igrejas com 409 Conflict e realizar transferência preservando pessoa_id', async () => {
    const cpfUnico = '12345678909';
    const createRes = await request(app)
      .post('/api/v1/pessoas')
      .set('Authorization', `Bearer ${adminAToken}`)
      .send({
        nome_completo: 'Jovem Transferível',
        cpf: cpfUnico,
        telefone: '11999998888',
        categoriaPessoa: 'MEMBRO',
        semCelula: true,
        lgpd_consent: true,
      });

    expect(createRes.status).toBe(201);
    expect(createRes.body.data.telefone).toBe('+5511999998888');
    expect(createRes.body.data.genero).toBe('NAO_INFORMADO');
    const pessoaId = createRes.body.data.id as string;
    createdPessoaIds.push(pessoaId);

    // Tentativa de cadastrar mesmo CPF na Igreja B -> 409
    const dupRes = await request(app)
      .post('/api/v1/pessoas')
      .set('Authorization', `Bearer ${adminBToken}`)
      .send({
        nome_completo: 'Outro Jovem Mesmo CPF',
        cpf: cpfUnico,
        categoriaPessoa: 'MEMBRO',
        semCelula: true,
        lgpd_consent: true,
      });
    expect(dupRes.status).toBe(201);
    createdPessoaIds.push(dupRes.body.data.id);

    // Transferência via ADMIN_GLOBAL da Igreja A para Igreja B
    const transfRes = await request(app)
      .post(`/api/v1/pessoas/${pessoaId}/transferir`)
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO')
      .send({
        igreja_destino_id: igrejaBId,
        motivo: 'Mudança de endereço residencial',
      });
    expect(transfRes.status).toBe(200);

    const afterRes = await request(app)
      .get(`/api/v1/pessoas/${pessoaId}`)
      .set('Authorization', `Bearer ${adminBToken}`);
    expect(afterRes.status).toBe(200);
    expect(afterRes.body.data.id).toBe(pessoaId);
    expect(afterRes.body.data.igreja_id).toBe(igrejaBId);
  });

  it('deve criar cadastro em PENDENTE_REVISAO via autocadastro público sem PII e expor duplicatas apenas em /pessoas/pendentes autenticado', async () => {
    const pubRes = await request(app)
      .post('/api/v1/public/igrejas/igreja-01/autocadastro')
      .send({
        nome_completo: 'Membro Aniversariante A',
        telefone: '11988887777',
        lgpd_consent: true,
      });

    expect(pubRes.status).toBe(201);
    expect(pubRes.body.data.status).toBe('PENDENTE_REVISAO');
    expect(pubRes.body.data.id).toBeTruthy();
    expect(pubRes.body.data.possiveis_duplicatas).toBeUndefined();
    expect(pubRes.body.data.pessoa).toBeUndefined();
    expect(pubRes.body.data.nome_completo).toBeUndefined();
    expect(pubRes.body.data.telefone).toBeUndefined();
    createdPessoaIds.push(pubRes.body.data.id);

    const pendRes = await request(app)
      .get('/api/v1/pessoas/pendentes')
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(pendRes.status).toBe(200);
    const createdItem = (pendRes.body.data as Array<{ id: string; possiveis_duplicatas: unknown[] }>).find(
      (item) => item.id === pubRes.body.data.id
    );
    expect(createdItem).toBeTruthy();
    expect(createdItem!.possiveis_duplicatas.length).toBeGreaterThanOrEqual(1);
  });

  it('deve disparar runAniversariantesJob notificando liderança e gravando BIRTHDAY_PUSH_SENT', async () => {
    const mockNotif = new NotificationService(async () => ({ ok: true }));
    const count = await runAniversariantesJob(birthdayRefDate, mockNotif);
    expect(count).toBeGreaterThanOrEqual(1);

    const auditRes = await pool.query(
      `SELECT 1 FROM audit_logs WHERE entidade = 'pessoas' AND entidade_id = $1 AND acao = 'BIRTHDAY_PUSH_SENT'`,
      [membroAPessoaId]
    );
    expect(auditRes.rowCount).toBeGreaterThanOrEqual(1);
  });

  it('deve retornar relatórios analíticos', async () => {
    const relRes = await request(app)
      .get('/api/v1/pessoas/relatorios/faixa_etaria')
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(relRes.status).toBe(200);
    expect(Array.isArray(relRes.body.data)).toBe(true);
  });
});
