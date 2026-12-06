import { Request } from 'express';
import { withTransaction } from '../../../config/database';
import { AppError } from '../../../shared/errors/AppError';
import * as repo from '../repositories/acompanhamento.repository';
import {
  CreateAcompanhamentoInput,
  UpdateAcompanhamentoInput,
} from '../schemas/ensino.schemas';

export async function listAcompanhamentos(req: Request) {
  const roles = req.activeRoles ?? [];
  const isGlobal = roles.includes('ADMIN_GLOBAL') || roles.includes('DIRETORIA_PRESBITERIO');
  const isAdminLocal = roles.includes('ADMIN_LOCAL');
  const isLiderOnly = roles.includes('LIDER_CELULA') && !isAdminLocal && !isGlobal;
  const isMembroOnly = roles.includes('MEMBRO') && !isLiderOnly && !isAdminLocal && !isGlobal;

  return repo.listAcompanhamentos({
    tenantIgrejaId: req.tenantIgrejaId ?? null,
    allowedCelulaIds: req.allowedCelulaIds ?? [],
    restrictToCelulas: isLiderOnly,
    membroPessoaId: isMembroOnly ? req.user!.pessoa_id : null,
  });
}

export async function createAcompanhamento(req: Request, input: CreateAcompanhamentoInput) {
  if (!req.tenantIgrejaId) {
    throw new AppError(400, 'Selecione uma igreja local para criar acompanhamento.', 'TENANT_REQUIRED');
  }
  const initialStatus = input.progresso_percentual >= 100 ? 'CONCLUIDO' : 'EM_ANDAMENTO';

  return withTransaction((client) =>
    repo.createAcompanhamento(client, req.tenantIgrejaId!, input, initialStatus)
  );
}

export async function updateAcompanhamento(
  req: Request,
  id: string,
  input: UpdateAcompanhamentoInput
) {
  const before = await repo.findAcompanhamentoById(id);
  if (!before) throw new AppError(404, 'Acompanhamento não encontrado.', 'NOT_FOUND');

  if (!req.activeRoles?.includes('ADMIN_GLOBAL') && before.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a acompanhamento de outra igreja.', 'FORBIDDEN_TENANT');
  }

  const nextStatus =
    input.progresso_percentual !== undefined && input.progresso_percentual >= 100
      ? 'CONCLUIDO'
      : input.status;

  return withTransaction((client) =>
    repo.updateAcompanhamento(client, id, { ...input, status: nextStatus })
  );
}

export async function deleteAcompanhamento(req: Request, id: string) {
  const before = await repo.findAcompanhamentoById(id);
  if (!before) throw new AppError(404, 'Acompanhamento não encontrado.', 'NOT_FOUND');

  if (!req.activeRoles?.includes('ADMIN_GLOBAL') && before.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a acompanhamento de outra igreja.', 'FORBIDDEN_TENANT');
  }

  await repo.softDeleteAcompanhamento(id);
  return { deleted: true };
}
