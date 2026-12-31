import { Request } from 'express';
import { withTransaction } from '../../../config/database';
import { AppError } from '../../../shared/errors/AppError';
import { recordAuditLog } from '../../../shared/middlewares/audit-log.interceptor';
import { assertSameFinanceiroScope, resolveFinanceiroScope } from '../financeiro-scope';
import * as cadastrosRepo from '../repositories/cadastros.repository';
import * as orcamentoRepo from '../repositories/orcamento.repository';
import {
  CreateOrcamentoInput,
  UpdateOrcamentoInput,
  UpsertOrcamentoLinhasInput,
} from '../schemas/financeiro.schemas';

export async function listOrcamentos(
  req: Request,
  filters?: { ano_fiscal?: number; status?: string }
) {
  const scope = resolveFinanceiroScope(req);
  return orcamentoRepo.listOrcamentos(scope, filters);
}

export async function getOrcamentoDetalhado(req: Request, id: string) {
  const scope = resolveFinanceiroScope(req);
  const existing = await orcamentoRepo.findOrcamentoByIdRaw(id);
  if (!existing) throw new AppError(404, 'Orçamento não encontrado.', 'NOT_FOUND');
  assertSameFinanceiroScope(existing, scope);

  return orcamentoRepo.getOrcamentoDetalhado(scope, id);
}

export async function createOrcamento(req: Request, input: CreateOrcamentoInput) {
  const scope = resolveFinanceiroScope(req);
  return withTransaction(async (client) => {
    const created = await orcamentoRepo.createOrcamento(scope, input, client);
    await recordAuditLog(
      {
        usuario_id: req.user?.id,
        presbiterio_id: scope.presbiterioId,
        igreja_id: scope.igrejaId,
        entidade: 'financeiro_orcamentos',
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

export async function updateOrcamento(req: Request, id: string, input: UpdateOrcamentoInput) {
  const scope = resolveFinanceiroScope(req);
  const existing = await orcamentoRepo.findOrcamentoByIdRaw(id);
  if (!existing) throw new AppError(404, 'Orçamento não encontrado.', 'NOT_FOUND');
  assertSameFinanceiroScope(existing, scope);

  if (existing.status === 'ENCERRADO') {
    throw new AppError(
      409,
      'Orçamento com status ENCERRADO não pode ser modificado.',
      'CONFLICT'
    );
  }

  return withTransaction(async (client) => {
    const updated = await orcamentoRepo.updateOrcamento(id, input, client);
    await recordAuditLog(
      {
        usuario_id: req.user?.id,
        presbiterio_id: scope.presbiterioId,
        igreja_id: scope.igrejaId,
        entidade: 'financeiro_orcamentos',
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

export async function upsertOrcamentoLinhas(
  req: Request,
  id: string,
  input: UpsertOrcamentoLinhasInput
) {
  const scope = resolveFinanceiroScope(req);
  const existing = await orcamentoRepo.findOrcamentoByIdRaw(id);
  if (!existing) throw new AppError(404, 'Orçamento não encontrado.', 'NOT_FOUND');
  assertSameFinanceiroScope(existing, scope);

  if (existing.status === 'ENCERRADO') {
    throw new AppError(
      409,
      'Orçamento com status ENCERRADO não pode ter linhas alteradas.',
      'CONFLICT'
    );
  }

  const uniqueCategoriaIds = Array.from(
    new Set(
      input.linhas
        .map((l) => l.categoria_id)
        .filter((v): v is string => Boolean(v))
    )
  );
  for (const catId of uniqueCategoriaIds) {
    const cat = await cadastrosRepo.findCategoriaByIdRaw(catId);
    if (!cat) throw new AppError(404, 'Categoria financeira não encontrada.', 'NOT_FOUND');
    assertSameFinanceiroScope(cat, scope);
  }

  const uniqueCentroCustoIds = Array.from(
    new Set(
      input.linhas
        .map((l) => l.centro_custo_id)
        .filter((v): v is string => Boolean(v))
    )
  );
  for (const ccId of uniqueCentroCustoIds) {
    const cc = await cadastrosRepo.findCentroCustoByIdRaw(ccId);
    if (!cc) throw new AppError(404, 'Centro de custo não encontrado.', 'NOT_FOUND');
    assertSameFinanceiroScope(cc, scope);
  }

  await withTransaction(async (client) => {
    await orcamentoRepo.replaceOrcamentoLinhas(id, input.linhas, client);
    await recordAuditLog(
      {
        usuario_id: req.user?.id,
        presbiterio_id: scope.presbiterioId,
        igreja_id: scope.igrejaId,
        entidade: 'financeiro_orcamento_linhas',
        entidade_id: id,
        acao: 'UPSERT_LINHAS',
        dados_novos: { count: input.linhas.length },
        ip_address: req.ip ?? null,
      },
      client
    );
  });

  return orcamentoRepo.getOrcamentoDetalhado(scope, id);
}

export async function deleteOrcamento(req: Request, id: string) {
  const scope = resolveFinanceiroScope(req);
  const existing = await orcamentoRepo.findOrcamentoByIdRaw(id);
  if (!existing) throw new AppError(404, 'Orçamento não encontrado.', 'NOT_FOUND');
  assertSameFinanceiroScope(existing, scope);

  if (existing.status === 'ENCERRADO') {
    throw new AppError(
      409,
      'Orçamento com status ENCERRADO não pode ser excluído.',
      'CONFLICT'
    );
  }

  await withTransaction(async (client) => {
    await orcamentoRepo.softDeleteOrcamento(id, client);
    await recordAuditLog(
      {
        usuario_id: req.user?.id,
        presbiterio_id: scope.presbiterioId,
        igreja_id: scope.igrejaId,
        entidade: 'financeiro_orcamentos',
        entidade_id: id,
        acao: 'DELETE',
        dados_anteriores: existing,
        ip_address: req.ip ?? null,
      },
      client
    );
  });
}
