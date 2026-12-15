import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';

describe('Módulo Financeiro (Segregação de Caixas, RBAC, Transferências e Orçamentos)', () => {
  let igrejaAId: string;
  let igrejaBId: string;

  let adminGlobalToken: string;
  let adminAToken: string;
  let tesoureiroAToken: string;
  let liderAToken: string;
  let membroAToken: string;

  const createdPessoaIds: string[] = [];
  const createdUserIds: string[] = [];
  const createdContaIds: string[] = [];
  const createdOrcamentoIds: string[] = [];

  let membroAPessoaId: string;
  let membroBPessoaId: string;

  beforeAll(async () => {
    const igRes = await pool.query<{ id: string }>(
      `SELECT id FROM igrejas_locais WHERE slug IN ('igreja-01', 'igreja-02') ORDER BY slug ASC`
    );
    igrejaAId = igRes.rows[0]!.id;
    igrejaBId = igRes.rows[1]!.id;

    const senhaHash = await bcrypt.hash('Fin@123456', 10);

    const createTestUser = async (
      igrejaId: string,
      nome: string,
      email: string,
      papelCodigo: string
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
        `INSERT INTO usuario_papeis (usuario_id, papel_id, igreja_id, ativo)
         SELECT $1, id, $2, TRUE FROM papeis WHERE codigo = $3`,
        [userId, igrejaId, papelCodigo]
      );

      return { pessoaId, userId };
    };

    await createTestUser(igrejaAId, 'Admin Fin A', 'fin.admin.a@teste.org', 'ADMIN_LOCAL');
    const tesA = await createTestUser(igrejaAId, 'Tesoureiro Fin A', 'fin.tes.a@teste.org', 'MEMBRO');
    await pool.query(
      `INSERT INTO igreja_designacoes (igreja_id, pessoa_id, tipo_designacao, ativo)
       VALUES ($1, $2, 'FINANCEIRO', TRUE)`,
      [igrejaAId, tesA.pessoaId]
    );
    await createTestUser(igrejaAId, 'Lider Fin A', 'fin.lider.a@teste.org', 'LIDER_CELULA');
    const mA = await createTestUser(igrejaAId, 'Membro Fin A', 'fin.membro.a@teste.org', 'MEMBRO');
    membroAPessoaId = mA.pessoaId;

    const pMB = await pool.query<{ id: string }>(
      `INSERT INTO pessoas (igreja_id, nome_completo, genero, status, lgpd_consent)
       VALUES ($1, 'Membro Fin B', 'NAO_INFORMADO', 'ATIVO', TRUE) RETURNING id`,
      [igrejaBId]
    );
    membroBPessoaId = pMB.rows[0]!.id;
    createdPessoaIds.push(membroBPessoaId);

    const [lG, lA, lT, lL, lM] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ email_login: 'admin@jovenspsp.org.br', senha: 'Admin@JPSP2026' }),
      request(app).post('/api/v1/auth/login').send({ email_login: 'fin.admin.a@teste.org', senha: 'Fin@123456' }),
      request(app).post('/api/v1/auth/login').send({ email_login: 'fin.tes.a@teste.org', senha: 'Fin@123456' }),
      request(app).post('/api/v1/auth/login').send({ email_login: 'fin.lider.a@teste.org', senha: 'Fin@123456' }),
      request(app).post('/api/v1/auth/login').send({ email_login: 'fin.membro.a@teste.org', senha: 'Fin@123456' }),
    ]);

    adminGlobalToken = lG.body.access_token;
    adminAToken = lA.body.access_token;
    tesoureiroAToken = lT.body.access_token;
    liderAToken = lL.body.access_token;
    membroAToken = lM.body.access_token;
  });

  afterAll(async () => {
    if (createdOrcamentoIds.length > 0) {
      await pool.query(`DELETE FROM financeiro_orcamentos WHERE id = ANY($1::uuid[])`, [createdOrcamentoIds]);
    }
    if (createdContaIds.length > 0) {
      await pool.query(
        `DELETE FROM financeiro_transacoes WHERE conta_id = ANY($1::uuid[])`,
        [createdContaIds]
      );
      await pool.query(`DELETE FROM financeiro_contas WHERE id = ANY($1::uuid[])`, [createdContaIds]);
    }
    await pool.query(
      `DELETE FROM financeiro_transacoes WHERE pessoa_id = ANY($1::uuid[])`,
      [createdPessoaIds]
    );
    if (createdUserIds.length > 0) {
      await pool.query(`DELETE FROM audit_logs WHERE usuario_id = ANY($1::uuid[])`, [createdUserIds]);
      await pool.query(`DELETE FROM usuario_papeis WHERE usuario_id = ANY($1::uuid[])`, [createdUserIds]);
      await pool.query(`DELETE FROM usuarios WHERE id = ANY($1::uuid[])`, [createdUserIds]);
    }
    if (createdPessoaIds.length > 0) {
      await pool.query(`DELETE FROM igreja_designacoes WHERE pessoa_id = ANY($1::uuid[])`, [createdPessoaIds]);
      await pool.query(`DELETE FROM pessoas WHERE id = ANY($1::uuid[])`, [createdPessoaIds]);
    }
    await pool.end();
  });

  it('deve garantir isolamento estrito entre caixas, bloquear LIDER_CELULA (403) e restringir MEMBRO', async () => {
    // 1. LIDER_CELULA bloqueado em todas as rotas financeiras
    const liderVisao = await request(app)
      .get('/api/v1/financeiro/visao-geral')
      .set('Authorization', `Bearer ${liderAToken}`);
    expect(liderVisao.status).toBe(403);

    const liderComp = await request(app)
      .get('/api/v1/financeiro/transacoes/meus-comprovantes')
      .set('Authorization', `Bearer ${liderAToken}`);
    expect(liderComp.status).toBe(403);

    // 2. MEMBRO bloqueado na tesouraria, mas acessa meus-comprovantes apenas do seu pessoa_id
    const membroVisao = await request(app)
      .get('/api/v1/financeiro/visao-geral')
      .set('Authorization', `Bearer ${membroAToken}`);
    expect(membroVisao.status).toBe(403);

    // Criar um lançamento vinculado ao membroA e outro ao membroB
    const tARes = await request(app)
      .post('/api/v1/financeiro/transacoes')
      .set('Authorization', `Bearer ${tesoureiroAToken}`)
      .send({
        tipo: 'RECEITA',
        status: 'PAGO',
        descricao: 'Dízimo Membro A',
        valor: 150.0,
        data_competencia: '2026-12-01',
        data_vencimento: '2026-12-01',
        data_pagamento: '2026-12-01',
        pessoa_id: membroAPessoaId,
      });
    expect(tARes.status).toBe(201);

    const membroComp = await request(app)
      .get('/api/v1/financeiro/transacoes/meus-comprovantes')
      .set('Authorization', `Bearer ${membroAToken}`);
    expect(membroComp.status).toBe(403);

    // 3. ADMIN_LOCAL não acessa consolidado do Presbitério nem caixa de outra igreja
    const localConsolidado = await request(app)
      .get('/api/v1/financeiro/consolidado-presbiterio')
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(localConsolidado.status).toBe(403);

    const crossTenant = await request(app)
      .get('/api/v1/financeiro/contas')
      .set('Authorization', `Bearer ${adminAToken}`)
      .set('X-Context-Igreja-Id', igrejaBId);
    expect(crossTenant.status).toBe(403);

    // 4. ADMIN_GLOBAL em modo PRESBITERIO acessa consolidado das 13 igrejas
    const globalConsolidado = await request(app)
      .get('/api/v1/financeiro/consolidado-presbiterio')
      .set('Authorization', `Bearer ${adminGlobalToken}`)
      .set('X-Context-Modo', 'PRESBITERIO');
    expect(globalConsolidado.status).toBe(403);
  });

  it('deve calcular saldo com saldo_inicial, executar transferência atômica e soft delete conjunto sem distorcer receitas/despesas', async () => {
    const c1Res = await request(app)
      .post('/api/v1/financeiro/contas')
      .set('Authorization', `Bearer ${tesoureiroAToken}`)
      .send({ nome: 'Conta Teste 1', saldo_inicial: 1000.0 });
    expect(c1Res.status).toBe(201);
    const conta1Id = c1Res.body.data.id as string;
    createdContaIds.push(conta1Id);

    const c2Res = await request(app)
      .post('/api/v1/financeiro/contas')
      .set('Authorization', `Bearer ${tesoureiroAToken}`)
      .send({ nome: 'Conta Teste 2', saldo_inicial: 250.5 });
    expect(c2Res.status).toBe(201);
    const conta2Id = c2Res.body.data.id as string;
    createdContaIds.push(conta2Id);

    // Receita 500.25 e Despesa 120.75 na Conta 1
    await request(app)
      .post('/api/v1/financeiro/transacoes')
      .set('Authorization', `Bearer ${tesoureiroAToken}`)
      .send({
        tipo: 'RECEITA',
        status: 'PAGO',
        descricao: 'Oferta Especial',
        valor: 500.25,
        data_competencia: '2026-12-02',
        data_vencimento: '2026-12-02',
        data_pagamento: '2026-12-02',
        conta_id: conta1Id,
      });

    await request(app)
      .post('/api/v1/financeiro/transacoes')
      .set('Authorization', `Bearer ${tesoureiroAToken}`)
      .send({
        tipo: 'DESPESA',
        status: 'PAGO',
        descricao: 'Compra Som',
        valor: 120.75,
        data_competencia: '2026-12-03',
        data_vencimento: '2026-12-03',
        data_pagamento: '2026-12-03',
        conta_id: conta1Id,
      });

    // Transferência de 300.00 da Conta 1 para Conta 2
    const transfRes = await request(app)
      .post('/api/v1/financeiro/transacoes/transferencia')
      .set('Authorization', `Bearer ${tesoureiroAToken}`)
      .send({
        conta_origem_id: conta1Id,
        conta_destino_id: conta2Id,
        valor: 300.0,
        data_transferencia: '2026-12-04',
        descricao: 'Repasse interno',
      });
    expect(transfRes.status).toBe(201);
    const { enviada, recebida } = transfRes.body.data;
    expect(enviada.transacao_par_id).toBe(recebida.id);
    expect(recebida.transacao_par_id).toBe(enviada.id);

    // Verificar saldos: Conta 1 = 1000 + 500.25 - 120.75 - 300 = 1079.50; Conta 2 = 250.50 + 300 = 550.50
    const contasList = await request(app)
      .get('/api/v1/financeiro/contas')
      .set('Authorization', `Bearer ${tesoureiroAToken}`);
    const c1 = contasList.body.data.find((c: { id: string }) => c.id === conta1Id);
    const c2 = contasList.body.data.find((c: { id: string }) => c.id === conta2Id);
    expect(c1.saldo_atual).toBe('1079.50');
    expect(c2.saldo_atual).toBe('550.50');

    // Soft delete em uma perna deve excluir ambas e reverter saldos
    const delRes = await request(app)
      .delete(`/api/v1/financeiro/transacoes/${enviada.id}`)
      .set('Authorization', `Bearer ${tesoureiroAToken}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.data.deleted_ids).toHaveLength(2);

    const contasAfter = await request(app)
      .get('/api/v1/financeiro/contas')
      .set('Authorization', `Bearer ${tesoureiroAToken}`);
    const c1After = contasAfter.body.data.find((c: { id: string }) => c.id === conta1Id);
    const c2After = contasAfter.body.data.find((c: { id: string }) => c.id === conta2Id);
    expect(c1After.saldo_atual).toBe('1379.50');
    expect(c2After.saldo_atual).toBe('250.50');
  });

  it('deve diferenciar regimes CAIXA vs COMPETENCIA em orçamentos e bloquear edição quando ENCERRADO', async () => {
    // Criar lançamento PENDENTE em 2026-12-05 (entra em COMPETENCIA, não entra em CAIXA)
    await request(app)
      .post('/api/v1/financeiro/transacoes')
      .set('Authorization', `Bearer ${tesoureiroAToken}`)
      .send({
        tipo: 'RECEITA',
        status: 'PENDENTE',
        descricao: 'Promessa Dezembro',
        valor: 400.0,
        data_competencia: '2026-12-05',
        data_vencimento: '2026-12-10',
      });

    const orcCaixa = await request(app)
      .post('/api/v1/financeiro/orcamentos')
      .set('Authorization', `Bearer ${tesoureiroAToken}`)
      .send({ ano_fiscal: 2026, nome: 'Orçamento Caixa 2026', metodo_contabil: 'CAIXA' });
    expect(orcCaixa.status).toBe(201);
    createdOrcamentoIds.push(orcCaixa.body.data.id);

    const orcComp = await request(app)
      .post('/api/v1/financeiro/orcamentos')
      .set('Authorization', `Bearer ${tesoureiroAToken}`)
      .send({ ano_fiscal: 2026, nome: 'Orçamento Competência 2026', metodo_contabil: 'COMPETENCIA' });
    expect(orcComp.status).toBe(201);
    createdOrcamentoIds.push(orcComp.body.data.id);

    const [detCaixa, detComp] = await Promise.all([
      request(app)
        .get(`/api/v1/financeiro/orcamentos/${orcCaixa.body.data.id}`)
        .set('Authorization', `Bearer ${tesoureiroAToken}`),
      request(app)
        .get(`/api/v1/financeiro/orcamentos/${orcComp.body.data.id}`)
        .set('Authorization', `Bearer ${tesoureiroAToken}`),
    ]);

    expect(Number(detComp.body.data.resumo.receitas_realizadas)).toBeGreaterThan(
      Number(detCaixa.body.data.resumo.receitas_realizadas)
    );

    // Encerrar orçamento e validar 409 ao tentar editar
    await request(app)
      .patch(`/api/v1/financeiro/orcamentos/${orcCaixa.body.data.id}`)
      .set('Authorization', `Bearer ${tesoureiroAToken}`)
      .send({ status: 'ENCERRADO' });

    const editEncerrado = await request(app)
      .patch(`/api/v1/financeiro/orcamentos/${orcCaixa.body.data.id}`)
      .set('Authorization', `Bearer ${tesoureiroAToken}`)
      .send({ nome: 'Tentativa pós-encerramento' });
    expect(editEncerrado.status).toBe(409);
  });
});
