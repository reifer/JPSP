import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';

describe('Fase 1 — Parte 1: Pessoa (codigo auto-incremental, CPF não único e campos condicionais)', () => {
  let igreja1Id: string;
  let adminLocal1Token: string;

  const createdUserIds: string[] = [];
  const createdPessoaIds: string[] = [];

  beforeAll(async () => {
    const igRes = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE slug = 'igreja-01' LIMIT 1`
    );
    igreja1Id = igRes.rows[0]!.id;

    const senhaHash = await bcrypt.hash('F1P1Teste@123', 10);
    const email = `f1p1.local.${Date.now()}@jovenspsp.org.br`;

    const pRes = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, email, genero, status, lgpd_consent)
       VALUES ($1, 'Admin Local F1P1', $2, 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
      [igreja1Id, email]
    );
    createdPessoaIds.push(pRes.rows[0]!.id);

    const uRes = await pool.query<{ id: string }>(
      `INSERT INTO usuarios (pessoa_id, email_login, senha_hash, ativo, precisa_trocar_senha)
       VALUES ($1, $2, $3, TRUE, FALSE) RETURNING id`,
      [pRes.rows[0]!.id, email, senhaHash]
    );
    createdUserIds.push(uRes.rows[0]!.id);

    await pool.query(
      `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo)
       SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = 'ADMIN_LOCAL'`,
      [uRes.rows[0]!.id, igreja1Id]
    );

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      email_login: email,
      senha: 'F1P1Teste@123',
    });
    expect(loginRes.status).toBe(200);
    adminLocal1Token = loginRes.body.access_token as string;
  });

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await pool.query(`DELETE FROM audit_logs WHERE usuario_id = ANY($1::uuid[])`, [createdUserIds]);
      await pool.query(`DELETE FROM usuario_papeis WHERE usuario_id = ANY($1::uuid[])`, [createdUserIds]);
      await pool.query(`DELETE FROM usuarios WHERE id = ANY($1::uuid[])`, [createdUserIds]);
    }
    if (createdPessoaIds.length > 0) {
      await pool.query(`DELETE FROM pessoas WHERE id = ANY($1::uuid[])`, [createdPessoaIds]);
    }
  });

  it('gera codigo numérico auto-incremental, permite cadastro sem CPF e com mesmo CPF, e valida formato apenas quando preenchido', async () => {
    const p1 = await request(app)
      .post('/api/v1/pessoas')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id)
      .send({
        categoriaPessoa: 'MEMBRO',
        nome: 'Lucas',
        sobrenome: 'Oliveira',
        documento_1: '',
        lgpdConsent: true,
      });
    expect(p1.status).toBe(201);
    expect(Number(p1.body.data.codigo)).toBeGreaterThan(0);
    expect(p1.body.data.nome_completo).toBe('Lucas Oliveira');
    createdPessoaIds.push(p1.body.data.id);

    const cpfCompartilhado = '52998224725';
    const p2 = await request(app)
      .post('/api/v1/pessoas')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id)
      .send({
        categoriaPessoa: 'MEMBRO',
        nomeCompleto: 'Pessoa CPF A',
        cpf: cpfCompartilhado,
        documento2: 'RG-123456',
        lgpdConsent: true,
      });
    expect(p2.status).toBe(201);
    expect(Number(p2.body.data.codigo)).toBeGreaterThan(Number(p1.body.data.codigo));
    createdPessoaIds.push(p2.body.data.id);

    const p3 = await request(app)
      .post('/api/v1/pessoas')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id)
      .send({
        categoriaPessoa: 'MEMBRO',
        nomeCompleto: 'Pessoa CPF B',
        cpf: cpfCompartilhado,
        lgpdConsent: true,
      });
    expect(p3.status).toBe(201);
    createdPessoaIds.push(p3.body.data.id);

    const invalidCpf = await request(app)
      .post('/api/v1/pessoas')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id)
      .send({
        categoriaPessoa: 'MEMBRO',
        nomeCompleto: 'Pessoa CPF Invalido',
        cpf: '11111111111',
        lgpdConsent: true,
      });
    expect(invalidCpf.status).toBe(400);
  });

  it('salva e limpa campos condicionais de Casado(a) e Batizado(a) validando data_batismo >= data_conversao', async () => {
    // Batismo anterior à conversão -> 400
    const badBatismo = await request(app)
      .post('/api/v1/pessoas')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id)
      .send({
        categoriaPessoa: 'MEMBRO',
        nomeCompleto: 'Pessoa Batismo Invalido',
        dataConversao: '2024-06-01',
        batizado: true,
        dataBatismo: '2024-01-01',
        lgpdConsent: true,
      });
    expect(badBatismo.status).toBe(400);

    // Casado + Batizado válido -> 201
    const okRes = await request(app)
      .post('/api/v1/pessoas')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id)
      .send({
        categoriaPessoa: 'MEMBRO',
        nomeCompleto: 'Pessoa Casada Batizada',
        estadoCivil: 'CASADO',
        nomeConjuge: 'Maria Oliveira',
        conjugeConvertido: true,
        dataConversao: '2023-01-10',
        batizado: true,
        dataBatismo: '2023-05-20',
        localBatismo: 'IPR São Miguel',
        lgpdConsent: true,
      });
    expect(okRes.status).toBe(201);
    expect(okRes.body.data.nome_conjuge).toBe('Maria Oliveira');
    expect(okRes.body.data.conjuge_convertido).toBe(true);
    expect(okRes.body.data.local_batismo).toBe('IPR São Miguel');
    const pessoaId = okRes.body.data.id as string;
    createdPessoaIds.push(pessoaId);

    // Alterar para SOLTEIRO e batizado=false deve limpar campos condicionais
    const patchRes = await request(app)
      .patch(`/api/v1/pessoas/${pessoaId}`)
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id)
      .send({
        estadoCivil: 'SOLTEIRO',
        batizado: false,
      });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.data.nome_conjuge).toBeNull();
    expect(patchRes.body.data.conjuge_convertido).toBeNull();
    expect(patchRes.body.data.data_batismo).toBeNull();
    expect(patchRes.body.data.local_batismo).toBeNull();
  });

  it('exige aceite LGPD obrigatório na criação', async () => {
    const res = await request(app)
      .post('/api/v1/pessoas')
      .set('Authorization', `Bearer ${adminLocal1Token}`)
      .set('X-Context-Modo', 'LOCAL')
      .set('X-Context-Igreja-Id', igreja1Id)
      .send({
        categoriaPessoa: 'MEMBRO',
        nomeCompleto: 'Sem LGPD',
        lgpdConsent: false,
      });
    expect(res.status).toBe(400);
  });
});
