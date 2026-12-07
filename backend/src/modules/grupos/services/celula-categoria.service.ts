import { Request } from 'express';
import { AppError } from '../../../shared/errors/AppError';
import * as auxRepo from '../repositories/celula-aux.repository';
import { CreateCategoriaCelulaInput, UpdateCategoriaCelulaInput } from '../schemas/celula.schemas';

export async function listCategorias(req: Request) {
  return auxRepo.listCategorias(req.tenantIgrejaId ?? null);
}

export async function createCategoria(req: Request, input: CreateCategoriaCelulaInput) {
  const isGlobal = Boolean(req.activeRoles?.includes('ADMIN_GLOBAL'));
  const resolvedEscopo: 'PRESBITERIO' | 'LOCAL' =
    input.escopo ??
    (isGlobal && req.contextModo === 'PRESBITERIO' && !req.tenantIgrejaId
      ? 'PRESBITERIO'
      : 'LOCAL');

  if (resolvedEscopo === 'PRESBITERIO' && !isGlobal) {
    throw new AppError(403, 'Apenas ADMIN_GLOBAL pode criar categoria do Presbitério.', 'FORBIDDEN_SCOPE');
  }
  if (resolvedEscopo === 'PRESBITERIO' && !req.presbiterioId) {
    throw new AppError(
      400,
      'Contexto de presbitério não identificado para criar categoria.',
      'INVALID_CONTEXT'
    );
  }
  if (resolvedEscopo === 'LOCAL' && !req.tenantIgrejaId) {
    throw new AppError(
      400,
      'Selecione uma igreja para criar uma categoria local.',
      'TENANT_REQUIRED'
    );
  }

  return auxRepo.createCategoria({
    presbiterioId: resolvedEscopo === 'PRESBITERIO' ? req.presbiterioId! : null,
    igrejaId: resolvedEscopo === 'LOCAL' ? req.tenantIgrejaId! : null,
    nome: input.nome,
    descricao: input.descricao ?? null,
  });
}

export async function updateCategoria(
  req: Request,
  id: string,
  input: UpdateCategoriaCelulaInput
) {
  const cat = await auxRepo.findCategoriaById(id);
  if (!cat) {
    throw new AppError(404, 'Categoria de célula não encontrada.', 'NOT_FOUND');
  }
  if (cat.is_sistema) {
    throw new AppError(403, 'Categorias nativas do sistema não podem ser editadas.', 'FORBIDDEN_SYSTEM_CATEGORY');
  }
  const isGlobal = req.activeRoles?.includes('ADMIN_GLOBAL');
  if (!isGlobal && cat.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a categoria de outro escopo.', 'FORBIDDEN_SCOPE');
  }

  return auxRepo.updateCategoria(id, input.nome, input.descricao);
}

export async function deleteCategoria(req: Request, id: string) {
  const cat = await auxRepo.findCategoriaById(id);
  if (!cat) {
    throw new AppError(404, 'Categoria de célula não encontrada.', 'NOT_FOUND');
  }
  if (cat.is_sistema) {
    throw new AppError(403, 'Categorias nativas do sistema não podem ser excluídas.', 'FORBIDDEN_SYSTEM_CATEGORY');
  }
  const isGlobal = req.activeRoles?.includes('ADMIN_GLOBAL');
  if (!isGlobal && cat.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a categoria de outro escopo.', 'FORBIDDEN_SCOPE');
  }

  await auxRepo.softDeleteCategoria(id);
  return { deleted: true };
}
