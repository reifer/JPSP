import bcrypt from 'bcrypt';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { app } from '../../src/app';
import { pool } from '../../src/config/database';
import { formatRelatorioPdfBuffer } from '../../src/modules/financeiro/services/relatorios.service';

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

  it('deve garantir isolamento estrito entre caixas, liberar /meus-comprovantes apenas ao titular e manter 403 nas operações financeiras gerais (API-08)', async () => {
    // 1. LIDER_CELULA bloqueado nas operações financeiras gerais, mas acessa apenas seus próprios comprovantes
    const [liderVisao, liderTransacoes, liderContas, liderCreate] = await Promise.all([
      request(app).get('/api/v1/financeiro/visao-geral').set('Authorization', `Bearer ${liderAToken}`),
      request(app).get('/api/v1/financeiro/transacoes').set('Authorization', `Bearer ${liderAToken}`),
      request(app).get('/api/v1/financeiro/contas').set('Authorization', `Bearer ${liderAToken}`),
      request(app)
        .post('/api/v1/financeiro/transacoes')
        .set('Authorization', `Bearer ${liderAToken}`)
        .send({
          tipo: 'RECEITA',
          status: 'PAGO',
          descricao: 'Tentativa Líder',
          valor: 50,
          data_competencia: '2026-12-01',
          data_vencimento: '2026-12-01',
        }),
    ]);
    expect(liderVisao.status).toBe(403);
    expect(liderTransacoes.status).toBe(403);
    expect(liderContas.status).toBe(403);
    expect(liderCreate.status).toBe(403);

    const liderComp = await request(app)
      .get('/api/v1/financeiro/transacoes/meus-comprovantes')
      .set('Authorization', `Bearer ${liderAToken}`);
    expect(liderComp.status).toBe(200);
    expect(liderComp.body.data).toEqual([]);

    // 2. MEMBRO bloqueado na tesouraria, mas acessa meus-comprovantes apenas do seu pessoa_id
    const [membroVisao, membroTransacoes, membroContas] = await Promise.all([
      request(app).get('/api/v1/financeiro/visao-geral').set('Authorization', `Bearer ${membroAToken}`),
      request(app).get('/api/v1/financeiro/transacoes').set('Authorization', `Bearer ${membroAToken}`),
      request(app).get('/api/v1/financeiro/contas').set('Authorization', `Bearer ${membroAToken}`),
    ]);
    expect(membroVisao.status).toBe(403);
    expect(membroTransacoes.status).toBe(403);
    expect(membroContas.status).toBe(403);

    // Criar um lançamento vinculado ao membroA e outro vinculado ao membroB (em outra igreja)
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

    await pool.query(
      `INSERT INTO financeiro_transacoes (
         escopo, igreja_id, pessoa_id, tipo, status, descricao, valor,
         data_competencia, data_vencimento, data_pagamento
       ) VALUES ('LOCAL', $1, $2, 'RECEITA', 'PAGO', 'Dízimo Membro B', 200.00, '2026-12-01', '2026-12-01', '2026-12-01')`,
      [igrejaBId, membroBPessoaId]
    );

    const membroComp = await request(app)
      .get('/api/v1/financeiro/transacoes/meus-comprovantes')
      .set('Authorization', `Bearer ${membroAToken}`);
    expect(membroComp.status).toBe(200);
    expect(membroComp.body.data).toHaveLength(1);
    expect(membroComp.body.data[0].descricao).toBe('Dízimo Membro A');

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

    // 4. ADMIN_GLOBAL segue estritamente bloqueado (403) nas operações financeiras gerais (PRESBITERIO e LOCAL)
    const [
      globalConsolidado,
      globalVisaoPresb,
      globalTransacoesPresb,
      globalContasLocal,
      globalOrcamentosLocal,
      globalCreateLocal,
    ] = await Promise.all([
      request(app)
        .get('/api/v1/financeiro/consolidado-presbiterio')
        .set('Authorization', `Bearer ${adminGlobalToken}`)
        .set('X-Context-Modo', 'PRESBITERIO'),
      request(app)
        .get('/api/v1/financeiro/visao-geral')
        .set('Authorization', `Bearer ${adminGlobalToken}`)
        .set('X-Context-Modo', 'PRESBITERIO'),
      request(app)
        .get('/api/v1/financeiro/transacoes')
        .set('Authorization', `Bearer ${adminGlobalToken}`)
        .set('X-Context-Modo', 'PRESBITERIO'),
      request(app)
        .get('/api/v1/financeiro/contas')
        .set('Authorization', `Bearer ${adminGlobalToken}`)
        .set('X-Context-Modo', 'LOCAL')
        .set('X-Context-Igreja-Id', igrejaAId),
      request(app)
        .get('/api/v1/financeiro/orcamentos')
        .set('Authorization', `Bearer ${adminGlobalToken}`)
        .set('X-Context-Modo', 'LOCAL')
        .set('X-Context-Igreja-Id', igrejaAId),
      request(app)
        .post('/api/v1/financeiro/transacoes')
        .set('Authorization', `Bearer ${adminGlobalToken}`)
        .set('X-Context-Modo', 'LOCAL')
        .set('X-Context-Igreja-Id', igrejaAId)
        .send({
          tipo: 'RECEITA',
          status: 'PAGO',
          descricao: 'Tentativa Admin Global',
          valor: 100,
          data_competencia: '2026-12-01',
          data_vencimento: '2026-12-01',
        }),
    ]);
    expect(globalConsolidado.status).toBe(403);
    expect(globalVisaoPresb.status).toBe(403);
    expect(globalTransacoesPresb.status).toBe(403);
    expect(globalContasLocal.status).toBe(403);
    expect(globalOrcamentosLocal.status).toBe(403);
    expect(globalCreateLocal.status).toBe(403);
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

  it('PR-02 (API-03, API-13): bloqueia liquidação de inscricao_evento_id cross-tenant/CANCELADA, pessoa_id cross-tenant e FKs de orçamento/contato', async () => {
    const ts = Date.now();

    // Criar evento local na Igreja A e inscrições (1 ativa na Igreja B e 1 CANCELADA na Igreja A)
    const evRes = await pool.query<{ id: string }>(
      `INSERT INTO agenda_eventos (escopo, igreja_id, titulo, inicio_em, pago, valor_inscricao, status)
       VALUES ('LOCAL', $1, $2, NOW() + INTERVAL '5 days', TRUE, 50.00, 'PUBLICADO') RETURNING id`,
      [igrejaAId, `Evento Fin PR02 ${ts}`]
    );
    const evId = evRes.rows[0]!.id;

    const inscBRes = await pool.query<{ id: string }>(
      `INSERT INTO agenda_evento_inscricoes (evento_id, igreja_id, pessoa_id, status_inscricao, codigo_checkin)
       VALUES ($1, $2, $3, 'PENDENTE', $4) RETURNING id`,
      [evId, igrejaBId, membroBPessoaId, `FINB${String(ts).slice(-6)}`]
    );
    const inscBId = inscBRes.rows[0]!.id;

    const inscCancelARes = await pool.query<{ id: string }>(
      `INSERT INTO agenda_evento_inscricoes (evento_id, igreja_id, pessoa_id, status_inscricao, codigo_checkin)
       VALUES ($1, $2, $3, 'CANCELADA', $4) RETURNING id`,
      [evId, igrejaAId, membroAPessoaId, `FINC${String(ts).slice(-6)}`]
    );
    const inscCancelAId = inscCancelARes.rows[0]!.id;

    // Categoria financeira e categoria de contato na Igreja B
    const catFinBRes = await pool.query<{ id: string }>(
      `INSERT INTO financeiro_categorias (escopo, igreja_id, nome, tipo)
       VALUES ('LOCAL', $1, $2, 'RECEITA') RETURNING id`,
      [igrejaBId, `Cat Fin B ${ts}`]
    );
    const catFinBId = catFinBRes.rows[0]!.id;

    const catConBRes = await pool.query<{ id: string }>(
      `INSERT INTO financeiro_contato_categorias (escopo, igreja_id, nome)
       VALUES ('LOCAL', $1, $2) RETURNING id`,
      [igrejaBId, `Cat Contato B ${ts}`]
    );
    const catConBId = catConBRes.rows[0]!.id;

    const orcARes = await request(app)
      .post('/api/v1/financeiro/orcamentos')
      .set('Authorization', `Bearer ${tesoureiroAToken}`)
      .send({ ano_fiscal: 2027, nome: `Orçamento PR02 ${ts}`, metodo_contabil: 'CAIXA' });
    expect(orcARes.status).toBe(201);
    const orcAId = orcARes.body.data.id as string;
    createdOrcamentoIds.push(orcAId);

    try {
      // 1. Liquidação de inscricao_evento_id de outra igreja -> 403 FORBIDDEN_TENANT (e inscrição segue PENDENTE)
      const liqCross = await request(app)
        .post('/api/v1/financeiro/transacoes')
        .set('Authorization', `Bearer ${tesoureiroAToken}`)
        .send({
          tipo: 'RECEITA',
          status: 'PAGO',
          descricao: 'Liquidação Cross Tenant',
          valor: 50,
          data_competencia: '2026-12-01',
          data_vencimento: '2026-12-01',
          data_pagamento: '2026-12-01',
          inscricao_evento_id: inscBId,
        });
      expect(liqCross.status).toBe(403);
      expect(liqCross.body.error).toBe('FORBIDDEN_TENANT');

      const inscBCheck = await pool.query<{ status_inscricao: string }>(
        `SELECT status_inscricao::text FROM agenda_evento_inscricoes WHERE id = $1`,
        [inscBId]
      );
      expect(inscBCheck.rows[0]?.status_inscricao).toBe('PENDENTE');

      // 2. Liquidação de inscrição CANCELADA -> 409 INSCRIPTION_CANCELED
      const liqCanceled = await request(app)
        .post('/api/v1/financeiro/transacoes')
        .set('Authorization', `Bearer ${tesoureiroAToken}`)
        .send({
          tipo: 'RECEITA',
          status: 'PAGO',
          descricao: 'Liquidação Cancelada',
          valor: 50,
          data_competencia: '2026-12-01',
          data_vencimento: '2026-12-01',
          data_pagamento: '2026-12-01',
          inscricao_evento_id: inscCancelAId,
        });
      expect(liqCanceled.status).toBe(409);
      expect(liqCanceled.body.error).toBe('INSCRIPTION_CANCELED');

      // 3. Transação com pessoa_id de outra igreja -> 403 FORBIDDEN_TENANT
      const txCrossPessoa = await request(app)
        .post('/api/v1/financeiro/transacoes')
        .set('Authorization', `Bearer ${tesoureiroAToken}`)
        .send({
          tipo: 'RECEITA',
          status: 'PAGO',
          descricao: 'Pessoa Cross Tenant',
          valor: 30,
          data_competencia: '2026-12-01',
          data_vencimento: '2026-12-01',
          data_pagamento: '2026-12-01',
          pessoa_id: membroBPessoaId,
        });
      expect(txCrossPessoa.status).toBe(403);
      expect(txCrossPessoa.body.error).toBe('FORBIDDEN_TENANT');

      // 4. Orçamento com categoria_id de outra igreja -> 403 FORBIDDEN_TENANT
      const orcCross = await request(app)
        .patch(`/api/v1/financeiro/orcamentos/${orcAId}/linhas`)
        .set('Authorization', `Bearer ${tesoureiroAToken}`)
        .send({
          linhas: [{ categoria_id: catFinBId, mes: 1, valor_planejado: 100 }],
        });
      expect(orcCross.status).toBe(403);
      expect(orcCross.body.error).toBe('FORBIDDEN_TENANT');

      // 5. Contato com categoria_id de outra igreja -> 403 FORBIDDEN_TENANT
      const contatoCross = await request(app)
        .post('/api/v1/financeiro/contatos')
        .set('Authorization', `Bearer ${tesoureiroAToken}`)
        .send({
          nome: 'Fornecedor Cross',
          tipo_pessoa: 'PJ',
          categoria_id: catConBId,
        });
      expect(contatoCross.status).toBe(403);
      expect(contatoCross.body.error).toBe('FORBIDDEN_TENANT');
    } finally {
      await pool.query(`DELETE FROM agenda_evento_inscricoes WHERE id = ANY($1::uuid[])`, [
        [inscBId, inscCancelAId],
      ]);
      await pool.query(`DELETE FROM agenda_eventos WHERE id = $1`, [evId]);
      await pool.query(`DELETE FROM financeiro_categorias WHERE id = $1`, [catFinBId]);
      await pool.query(`DELETE FROM financeiro_contato_categorias WHERE id = $1`, [catConBId]);
    }
  });

  it('PR-05 (API-18): gera PDF multipágina válido (> 50 linhas) com acentuação WinAnsi e tabela xref alinhada', async () => {
    const linhas = Array.from({ length: 60 }, (_, idx) => ({
      indice: idx + 1,
      descricao: `Lançamento nº ${idx + 1} — Doação Missões (áéíóúçãõ ÁÉÍÓÚÇÃÕ)`,
      valor: `${(idx + 1) * 10}.00`,
    }));

    const pdfBuf = formatRelatorioPdfBuffer(
      'Relatório de Doações & Ações',
      ['indice', 'descricao', 'valor'],
      linhas
    );
    const pdfStr = pdfBuf.toString('ascii');

    expect(pdfStr.startsWith('%PDF-1.4\n')).toBe(true);
    expect(pdfStr.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(pdfStr).toContain('/Encoding /WinAnsiEncoding');
    // 60 linhas com 42 linhas/página => 2 páginas sem truncar na linha 45
    expect(pdfStr).toContain('/Count 2');
    expect(pdfStr.match(/\/Type \/Page\b/g)?.length).toBe(2);
    expect(pdfStr).toContain('60 | Lan\\347amento n\\272 60');
    // Verifica acentos em WinAnsi octal: á=\341 é=\351 í=\355 ó=\363 ú=\372 ç=\347 ã=\343 õ=\365
    expect(pdfStr).toContain('\\341\\351\\355\\363\\372\\347\\343\\365');

    // Valida startxref e todos os offsets da tabela xref
    const startXrefMatch = /startxref\n(\d+)\n%%EOF/.exec(pdfStr);
    expect(startXrefMatch).not.toBeNull();
    const startXref = Number(startXrefMatch![1]);
    expect(pdfBuf.subarray(startXref, startXref + 4).toString('ascii')).toBe('xref');

    const xrefSection = pdfStr.slice(startXref, pdfStr.indexOf('trailer', startXref));
    const xrefLines = xrefSection.trim().split('\n');
    const entries = xrefLines.slice(3); // pula "xref", "0 N", "0000000000 65535 f"
    expect(entries.length).toBeGreaterThanOrEqual(8);
    entries.forEach((entry, idx) => {
      const objId = idx + 1;
      const objOffset = Number(entry.slice(0, 10));
      const actualPrefix = pdfBuf
        .subarray(objOffset, objOffset + `${objId} 0 obj`.length)
        .toString('ascii');
      expect(actualPrefix).toBe(`${objId} 0 obj`);
    });

    // Valida também o endpoint HTTP autenticado ?formato=pdf
    const httpPdf = await request(app)
      .get('/api/v1/financeiro/relatorios/fluxo-caixa-mensal?formato=pdf')
      .set('Authorization', `Bearer ${tesoureiroAToken}`);
    expect(httpPdf.status).toBe(200);
    expect(httpPdf.headers['content-type']).toContain('application/pdf');
    expect(httpPdf.headers['content-disposition']).toContain('fluxo-caixa-mensal.pdf');
  });
});
