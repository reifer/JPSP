import { Request } from 'express';
import { withTransaction } from '../../../config/database';
import { AppError } from '../../../shared/errors/AppError';
import { recordAuditLog } from '../../../shared/middlewares/audit-log.interceptor';
import { assertSameFinanceiroScope, resolveFinanceiroScope } from '../financeiro-scope';
import * as cadastrosRepo from '../repositories/cadastros.repository';
import { CreateTransferenciaInput } from '../schemas/financeiro.schemas';

export async function createTransferencia(req: Request, input: CreateTransferenciaInput) {
  const scope = resolveFinanceiroScope(req);

  const [origem, destino] = await Promise.all([
    cadastrosRepo.findContaByIdRaw(input.conta_origem_id),
    cadastrosRepo.findContaByIdRaw(input.conta_destino_id),
  ]);

  if (!origem) throw new AppError(404, 'Conta de origem não encontrada.', 'NOT_FOUND');
  if (!destino) throw new AppError(404, 'Conta de destino não encontrada.', 'NOT_FOUND');

  assertSameFinanceiroScope(origem, scope);
  assertSameFinanceiroScope(destino, scope);

  return withTransaction(async (client) => {
    const enviadaRes = await client.query(
      `INSERT INTO financeiro_transacoes (
         escopo, presbiterio_id, igreja_id, conta_id, tipo, status,
         descricao, valor, data_competencia, data_vencimento, data_pagamento
       ) VALUES ($1,$2,$3,$4,'TRANSF_ENVIADA','PAGO',$5,$6,$7,$7,$7)
       RETURNING *, valor::text`,
      [
        scope.escopo,
        scope.presbiterioId,
        scope.igrejaId,
        origem.id,
        `${input.descricao} (${origem.nome} -> ${destino.nome})`,
        input.valor,
        input.data_transferencia,
      ]
    );
    const enviada = enviadaRes.rows[0];

    const recebidaRes = await client.query(
      `INSERT INTO financeiro_transacoes (
         escopo, presbiterio_id, igreja_id, conta_id, transacao_par_id, tipo, status,
         descricao, valor, data_competencia, data_vencimento, data_pagamento
       ) VALUES ($1,$2,$3,$4,$5,'TRANSF_RECEBIDA','PAGO',$6,$7,$8,$8,$8)
       RETURNING *, valor::text`,
      [
        scope.escopo,
        scope.presbiterioId,
        scope.igrejaId,
        destino.id,
        enviada.id,
        `${input.descricao} (${origem.nome} -> ${destino.nome})`,
        input.valor,
        input.data_transferencia,
      ]
    );
    const recebida = recebidaRes.rows[0];

    await client.query(
      `UPDATE financeiro_transacoes SET transacao_par_id = $1 WHERE id = $2`,
      [recebida.id, enviada.id]
    );
    enviada.transacao_par_id = recebida.id;

    await recordAuditLog(
      {
        usuario_id: req.user?.id,
        presbiterio_id: scope.presbiterioId,
        igreja_id: scope.igrejaId,
        entidade: 'financeiro_transacoes',
        entidade_id: enviada.id,
        acao: 'TRANSFERENCIA',
        dados_novos: {
          enviada_id: enviada.id,
          recebida_id: recebida.id,
          conta_origem_id: origem.id,
          conta_destino_id: destino.id,
          valor: enviada.valor,
        },
        ip_address: req.ip ?? null,
      },
      client
    );

    return { enviada, recebida };
  });
}
