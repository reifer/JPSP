import { Request } from 'express';
import { AppError } from '../../../shared/errors/AppError';
import { assertCanMutateScope } from '../../../shared/middlewares/role-guard.middleware';
import * as muralRepo from '../repositories/agenda-mural.repository';
import { CreateMuralInput, UpdateMuralInput } from '../schemas/agenda.schemas';

export async function listMurais(req: Request) {
  const apenasAtivos =
    req.activeRoles?.includes('MEMBRO') &&
    !req.activeRoles?.includes('ADMIN_LOCAL') &&
    !req.activeRoles?.includes('ADMIN_GLOBAL');

  return muralRepo.listMurais({
    tenantIgrejaId: req.tenantIgrejaId ?? null,
    apenasAtivos: Boolean(apenasAtivos),
  });
}

export async function createMural(req: Request, input: CreateMuralInput) {
  const escopo = input.escopo ?? (req.contextModo === 'PRESBITERIO' ? 'PRESBITERIO' : 'LOCAL');
  assertCanMutateScope(escopo, req);

  return muralRepo.createMural({
    escopo,
    presbiterioId: req.presbiterioId ?? null,
    igrejaId: req.tenantIgrejaId ?? null,
    input,
  });
}

export async function updateMural(req: Request, id: string, input: UpdateMuralInput) {
  const mural = await muralRepo.findMuralById(id);
  if (!mural) throw new AppError(404, 'Aviso não encontrado.', 'NOT_FOUND');
  assertCanMutateScope(mural.escopo, req);
  if (mural.escopo === 'LOCAL' && !req.activeRoles?.includes('ADMIN_GLOBAL') && mural.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a aviso de outra igreja.', 'FORBIDDEN_TENANT');
  }
  return muralRepo.updateMural(id, input);
}

export async function deleteMural(req: Request, id: string) {
  const mural = await muralRepo.findMuralById(id);
  if (!mural) throw new AppError(404, 'Aviso não encontrado.', 'NOT_FOUND');
  assertCanMutateScope(mural.escopo, req);
  if (mural.escopo === 'LOCAL' && !req.activeRoles?.includes('ADMIN_GLOBAL') && mural.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a aviso de outra igreja.', 'FORBIDDEN_TENANT');
  }
  await muralRepo.softDeleteMural(id);
  return { deleted: true };
}
