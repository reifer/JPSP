import { Request } from 'express';
import { pool, withTransaction } from '../../../config/database';
import { AppError } from '../../../shared/errors/AppError';
import { recordAuditLog } from '../../../shared/middlewares/audit-log.interceptor';
import { assertSameFinanceiroScope, FinanceiroScope, resolveFinanceiroScope } from '../financeiro-scope';
import * as cadastrosRepo from '../repositories/cadastros.repository';
import * as transacaoRepo from '../repositories/transacao.repository';
import {
  BatchStatusTransacaoInput,
  CreateTransacaoInput,
  ListTransacoesQuery,
  UpdateTransacaoInput,
} from '../schemas/financeiro.schemas';

async function validateForeignKeysScope(
  scope: FinanceiroScope,
  refs: {
    conta_id?: string | null;
    categoria_id?: string | null;
    centro_custo_id?: string | null;
    contato_id?: string | null;
    celula_id?: string | null;
    pessoa_id?: string | null;
  }
) {
  if (refs.conta_id) {
    const conta = await cadastrosRepo.findContaByIdRaw(refs.conta_id);
    if (!conta) throw new AppError(404, 'Conta não encontrada.', 'NOT_FOUND');
    assertSameFinanceiroScope(conta, scope);
  }
  if (refs.categoria_id) {
    const cat = await cadastrosRepo.findCategoriaByIdRaw(refs.categoria_id);
    if (!cat) throw new AppError(404, 'Categoria não encontrada.', 'NOT_FOUND');
    assertSameFinanceiroScope(cat, scope);
  }
  if (refs.centro_custo_id) {
    const cc = await cadastrosRepo.findCentroCustoByIdRaw(refs.centro_custo_id);
    if (!cc) throw new AppError(404, 'Centro de custo não encontrado.', 'NOT_FOUND');
    assertSameFinanceiroScope(cc, scope);
  }
  if (refs.contato_id) {
    const con = await cadastrosRepo.findContatoByIdRaw(refs.contato_id);
    if (!con) throw new AppError(404, 'Contato não encontrado.', 'NOT_FOUND');
    assertSameFinanceiroScope(con, scope);
  }
  if (refs.celula_id && scope.escopo === 'LOCAL') {
    const celRes = await pool.query<{ igreja_id: string }>(
      `SELECT igreja_id FROM celulas WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
      [refs.celula_id]
    );
    if (!celRes.rows[0]) throw new AppError(404, 'Grupo não encontrado.', 'NOT_FOUND');
    if (celRes.rows[0].igreja_id !== scope.igrejaId) {
      throw new AppError(403, 'Grupo não pertence à igreja ativa.', 'FORBIDDEN_TENANT');
    }
  }
  if (refs.pessoa_id) {
    const pesRes = await pool.query<{ id: string; igreja_id: string | null }>(
      `SELECT id, igreja_id FROM pessoas WHERE id = $1 AND deleted_at IS NULL LIMIT 1`,
      [refs.pessoa_id]
    );
    if (!pesRes.rows[0]) throw new AppError(404, 'Pessoa não encontrada.', 'NOT_FOUND');
    if (scope.escopo === 'LOCAL' && pesRes.rows[0].igreja_id !== scope.igrejaId) {
      throw new AppError(403, 'Pessoa não pertence à igreja ativa.', 'FORBIDDEN_TENANT');
    }
  }
}

export async function getVisaoGeral(req: Request, janela?: string) {
  const scope = resolveFinanceiroScope(req);
  const [overview, contas] = await Promise.all([
    transacaoRepo.getVisaoGeral(scope, janela),
    cadastrosRepo.listContasComSaldo(scope),
  ]);

  const saldoTotal = contas.reduce((acc, c) => acc + Number(c.saldo_atual), 0);

  return {
    escopo: scope.escopo,
    moeda: 'BRL' as const,
    saldo_total: saldoTotal.toFixed(2),
    contas,
    ...overview,
  };
}

export async function getConsolidadoPresbiterio(req: Request, anoFiscal?: number) {
  if (req.contextModo !== 'PRESBITERIO' || !req.presbiterioId) {
    throw new AppError(
      403,
      'Painel consolidado disponível apenas no contexto PRESBITERIO.',
      'FORBIDDEN_SCOPE'
    );
  }
  return transacaoRepo.getConsolidadoPresbiterio(req.presbiterioId, anoFiscal);
}

export async function listTransacoes(req: Request, query: ListTransacoesQuery) {
  const scope = resolveFinanceiroScope(req);
  return transacaoRepo.listTransacoes(scope, query);
}

export async function listMeusComprovantes(req: Request) {
  if (!req.user?.pessoa_id) {
    throw new AppError(403, 'Usuário sem pessoa vinculada.', 'FORBIDDEN');
  }
  return transacaoRepo.listMeusComprovantes(req.user.pessoa_id);
}

export async function createTransacao(req: Request, input: CreateTransacaoInput) {
  const scope = resolveFinanceiroScope(req);
  await validateForeignKeysScope(scope, input);

  return withTransaction(async (client) => {
    if (input.inscricao_evento_id) {
      const inscRes = await client.query<{
        id: string;
        igreja_id: string;
        status_inscricao: string;
      }>(
        `SELECT i.id, i.igreja_id, i.status_inscricao::text AS status_inscricao
         FROM agenda_evento_inscricoes i
         INNER JOIN agenda_eventos e ON e.id = i.evento_id AND e.deleted_at IS NULL
         WHERE i.id = $1
         FOR UPDATE OF i`,
        [input.inscricao_evento_id]
      );
      const insc = inscRes.rows[0];
      if (!insc) {
        throw new AppError(404, 'Inscrição de evento não encontrada.', 'NOT_FOUND');
      }
      if (scope.escopo === 'LOCAL' && insc.igreja_id !== scope.igrejaId) {
        throw new AppError(
          403,
          'Inscrição de evento pertence a outra igreja.',
          'FORBIDDEN_TENANT'
        );
      }
      if (insc.status_inscricao === 'CANCELADA') {
        throw new AppError(
          409,
          'Não é possível liquidar inscrição cancelada.',
          'INSCRIPTION_CANCELED'
        );
      }
    }

    const res = await client.query(
      `INSERT INTO financeiro_transacoes (
         escopo, presbiterio_id, igreja_id, celula_id, conta_id, categoria_id,
         centro_custo_id, contato_id, pessoa_id, tipo, status, descricao,
         valor, data_competencia, data_vencimento, data_pagamento
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
       RETURNING *, valor::text`,
      [
        scope.escopo,
        scope.presbiterioId,
        scope.igrejaId,
        input.celula_id ?? null,
        input.conta_id ?? null,
        input.categoria_id ?? null,
        input.centro_custo_id ?? null,
        input.contato_id ?? null,
        input.pessoa_id ?? null,
        input.tipo,
        input.status,
        input.descricao,
        input.valor,
        input.data_competencia,
        input.data_vencimento,
        input.status === 'PAGO' ? input.data_pagamento ?? input.data_vencimento : null,
      ]
    );
    const created = res.rows[0];

    if (input.inscricao_evento_id) {
      await client.query(
        `UPDATE agenda_evento_inscricoes
         SET transacao_financeira_id = $1,
             status_inscricao = CASE
               WHEN $2 = 'PAGO' AND status_inscricao <> 'CANCELADA' THEN 'CONFIRMADA'::status_inscricao_enum
               ELSE status_inscricao
             END,
             updated_at = NOW()
         WHERE id = $3
           AND ($4::uuid IS NULL OR igreja_id = $4)
           AND status_inscricao <> 'CANCELADA'`,
        [created.id, input.status, input.inscricao_evento_id, scope.igrejaId]
      );
    }

    await recordAuditLog(
      {
        usuario_id: req.user?.id,
        presbiterio_id: scope.presbiterioId,
        igreja_id: scope.igrejaId,
        entidade: 'financeiro_transacoes',
        entidade_id: created.id,
        acao: 'CREATE',
        dados_novos: created,
        ip_address: req.ip ?? null,
      },
      client
    );

    return created;
  });
}

export async function updateTransacao(req: Request, id: string, input: UpdateTransacaoInput) {
  const scope = resolveFinanceiroScope(req);
  const existing = await transacaoRepo.findTransacaoByIdRaw(id);
  if (!existing) throw new AppError(404, 'Transação não encontrada.', 'NOT_FOUND');
  assertSameFinanceiroScope(existing, scope);

  if (existing.tipo === 'TRANSF_ENVIADA' || existing.tipo === 'TRANSF_RECEBIDA') {
    throw new AppError(
      400,
      'Transferências entre contas não podem ser editadas diretamente; exclua e refaça a transferência.',
      'INVALID_OPERATION'
    );
  }

  await validateForeignKeysScope(scope, input);

  return withTransaction(async (client) => {
    const nextStatus = input.status ?? existing.status;
    const nextDataPag =
      nextStatus === 'PENDENTE'
        ? null
        : input.data_pagamento ?? existing.data_pagamento ?? existing.data_vencimento;

    const res = await client.query(
      `UPDATE financeiro_transacoes
       SET tipo = COALESCE($2, tipo),
           status = COALESCE($3, status),
           descricao = COALESCE($4, descricao),
           valor = COALESCE($5, valor),
           data_competencia = COALESCE($6, data_competencia),
           data_vencimento = COALESCE($7, data_vencimento),
           data_pagamento = $8,
           conta_id = CASE WHEN $9::boolean THEN $10 ELSE conta_id END,
           categoria_id = CASE WHEN $11::boolean THEN $12 ELSE categoria_id END,
           centro_custo_id = CASE WHEN $13::boolean THEN $14 ELSE centro_custo_id END,
           contato_id = CASE WHEN $15::boolean THEN $16 ELSE contato_id END,
           pessoa_id = CASE WHEN $17::boolean THEN $18 ELSE pessoa_id END,
           celula_id = CASE WHEN $19::boolean THEN $20 ELSE celula_id END,
           updated_at = NOW()
       WHERE id = $1 AND deleted_at IS NULL
       RETURNING *, valor::text`,
      [
        id,
        input.tipo ?? null,
        input.status ?? null,
        input.descricao ?? null,
        input.valor ?? null,
        input.data_competencia ?? null,
        input.data_vencimento ?? null,
        nextDataPag,
        input.conta_id !== undefined,
        input.conta_id ?? null,
        input.categoria_id !== undefined,
        input.categoria_id ?? null,
        input.centro_custo_id !== undefined,
        input.centro_custo_id ?? null,
        input.contato_id !== undefined,
        input.contato_id ?? null,
        input.pessoa_id !== undefined,
        input.pessoa_id ?? null,
        input.celula_id !== undefined,
        input.celula_id ?? null,
      ]
    );
    const updated = res.rows[0];

    await recordAuditLog(
      {
        usuario_id: req.user?.id,
        presbiterio_id: scope.presbiterioId,
        igreja_id: scope.igrejaId,
        entidade: 'financeiro_transacoes',
        entidade_id: id,
        acao: 'UPDATE',
        dados_anteriores: existing,
        dados_novos: updated,
        ip_address: req.ip ?? null,
      },
      client
    );

    return updated;
  });
}

export async function batchUpdateStatus(req: Request, input: BatchStatusTransacaoInput) {
  const scope = resolveFinanceiroScope(req);
  return withTransaction(async (client) => {
    const scopeCond =
      scope.escopo === 'PRESBITERIO'
        ? `escopo = 'PRESBITERIO' AND presbiterio_id = $2 AND igreja_id IS NULL`
        : `escopo = 'LOCAL' AND igreja_id = $2`;
    const scopeParam = scope.escopo === 'PRESBITERIO' ? scope.presbiterioId : scope.igrejaId;

    const transfCheck = await client.query<{ id: string }>(
      `SELECT id
       FROM financeiro_transacoes
       WHERE id = ANY($1::uuid[])
         AND ${scopeCond}
         AND deleted_at IS NULL
         AND tipo IN ('TRANSF_ENVIADA', 'TRANSF_RECEBIDA')
       LIMIT 1`,
      [input.ids, scopeParam]
    );
    if (transfCheck.rows[0]) {
      throw new AppError(
        400,
        'Transferências entre contas não podem ter o status alterado em lote; exclua e refaça a transferência.',
        'INVALID_OPERATION'
      );
    }

    const res = await client.query(
      `UPDATE financeiro_transacoes
       SET status = $3,
           data_pagamento = CASE WHEN $3 = 'PAGO' THEN $4::date ELSE NULL END,
           updated_at = NOW()
       WHERE id = ANY($1::uuid[])
         AND ${scopeCond}
         AND deleted_at IS NULL
         AND tipo NOT IN ('TRANSF_ENVIADA', 'TRANSF_RECEBIDA')
       RETURNING id`,
      [
        input.ids,
        scopeParam,
        input.status,
        input.status === 'PAGO' ? input.data_pagamento ?? null : null,
      ]
    );

    await recordAuditLog(
      {
        usuario_id: req.user?.id,
        presbiterio_id: scope.presbiterioId,
        igreja_id: scope.igrejaId,
        entidade: 'financeiro_transacoes',
        entidade_id: input.ids[0]!,
        acao: 'BATCH_STATUS',
        dados_novos: { ids: res.rows.map((r) => r.id), status: input.status },
        ip_address: req.ip ?? null,
      },
      client
    );

    return { updated_count: res.rowCount ?? 0 };
  });
}

export async function deleteTransacao(req: Request, id: string) {
  const scope = resolveFinanceiroScope(req);
  const existing = await transacaoRepo.findTransacaoByIdRaw(id);
  if (!existing) throw new AppError(404, 'Transação não encontrada.', 'NOT_FOUND');
  assertSameFinanceiroScope(existing, scope);

  return withTransaction(async (client) => {
    const idsToDelete = existing.transacao_par_id ? [existing.id, existing.transacao_par_id] : [existing.id];

    await client.query(
      `UPDATE financeiro_transacoes
       SET deleted_at = NOW(), updated_at = NOW()
       WHERE id = ANY($1::uuid[]) AND deleted_at IS NULL`,
      [idsToDelete]
    );

    await recordAuditLog(
      {
        usuario_id: req.user?.id,
        presbiterio_id: scope.presbiterioId,
        igreja_id: scope.igrejaId,
        entidade: 'financeiro_transacoes',
        entidade_id: existing.id,
        acao: existing.transacao_par_id ? 'DELETE_TRANSFER_PAIR' : 'DELETE',
        dados_anteriores: existing,
        dados_novos: { deleted_ids: idsToDelete },
        ip_address: req.ip ?? null,
      },
      client
    );

    return { deleted_ids: idsToDelete };
  });
}
