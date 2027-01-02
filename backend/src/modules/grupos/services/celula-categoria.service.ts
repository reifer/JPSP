import { Request } from 'express';
import { withTransaction } from '../../../config/database';
import { AppError } from '../../../shared/errors/AppError';
import { recordAuditLog } from '../../../shared/middlewares/audit-log.interceptor';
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

  const presbiterioId = resolvedEscopo === 'PRESBITERIO' ? req.presbiterioId! : null;
  const igrejaId = resolvedEscopo === 'LOCAL' ? req.tenantIgrejaId! : null;

  const existing = await auxRepo.findCategoriaByNomeEscopo({
    presbiterioId,
    igrejaId,
    nome: input.nome,
  });
  if (existing) {
    throw new AppError(
      409,
      'Já existe uma categoria de grupo com este nome neste escopo.',
      'CATEGORY_ALREADY_EXISTS'
    );
  }

  return withTransaction(async (client) => {
    const created = await auxRepo.createCategoria(
      {
        presbiterioId,
        igrejaId,
        nome: input.nome,
        descricao: input.descricao ?? null,
      },
      client
    );

    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: created.presbiterio_id,
        igreja_id: created.igreja_id,
        entidade: 'celula_categorias',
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

export async function updateCategoria(
  req: Request,
  id: string,
  input: UpdateCategoriaCelulaInput
) {
  const cat = await auxRepo.findCategoriaById(id);
  if (!cat) {
    throw new AppError(404, 'Categoria de grupo não encontrada.', 'NOT_FOUND');
  }
  if (cat.is_sistema) {
    throw new AppError(403, 'Categorias nativas do sistema não podem ser editadas.', 'FORBIDDEN_SYSTEM_CATEGORY');
  }
  const isGlobal = req.activeRoles?.includes('ADMIN_GLOBAL');
  if (!isGlobal && cat.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a categoria de outro escopo.', 'FORBIDDEN_SCOPE');
  }

  if (input.nome) {
    const dup = await auxRepo.findCategoriaByNomeEscopo({
      presbiterioId: cat.presbiterio_id,
      igrejaId: cat.igreja_id,
      nome: input.nome,
      excludeId: id,
    });
    if (dup) {
      throw new AppError(
        409,
        'Já existe uma categoria de grupo com este nome neste escopo.',
        'CATEGORY_ALREADY_EXISTS'
      );
    }
  }

  return withTransaction(async (client) => {
    const updated = await auxRepo.updateCategoria(id, input.nome, input.descricao, client);
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: cat.presbiterio_id,
        igreja_id: cat.igreja_id,
        entidade: 'celula_categorias',
        entidade_id: id,
        acao: 'UPDATE',
        dados_anteriores: cat,
        dados_novos: updated,
        ip_address: req.ip ?? null,
      },
      client
    );
    return updated;
  });
}

export async function deleteCategoria(req: Request, id: string) {
  const cat = await auxRepo.findCategoriaById(id);
  if (!cat) {
    throw new AppError(404, 'Categoria de grupo não encontrada.', 'NOT_FOUND');
  }
  if (cat.is_sistema) {
    throw new AppError(403, 'Categorias nativas do sistema não podem ser excluídas.', 'FORBIDDEN_SYSTEM_CATEGORY');
  }
  const isGlobal = req.activeRoles?.includes('ADMIN_GLOBAL');
  if (!isGlobal && cat.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a categoria de outro escopo.', 'FORBIDDEN_SCOPE');
  }

  const totalCelulas = await auxRepo.countActiveCelulasByCategoria(id);
  const desvincular = req.query.desvincular === 'true';

  if (totalCelulas > 0 && !desvincular) {
    throw new AppError(
      409,
      `Esta categoria possui ${totalCelulas} grupo(s) vinculado(s). Confirme a desvinculação (?desvincular=true) para excluir.`,
      'CATEGORY_IN_USE',
      { totalCelulas }
    );
  }

  await withTransaction(async (client) => {
    if (desvincular && totalCelulas > 0) {
      await auxRepo.deleteVinculosByCategoria(client, id);
    }
    await auxRepo.softDeleteCategoria(id, client);
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: cat.presbiterio_id,
        igreja_id: cat.igreja_id,
        entidade: 'celula_categorias',
        entidade_id: id,
        acao: 'DELETE',
        dados_anteriores: cat,
        dados_novos: { desvinculados: desvincular ? totalCelulas : 0 },
        ip_address: req.ip ?? null,
      },
      client
    );
  });

  return { deleted: true, desvinculados: desvincular ? totalCelulas : 0 };
}
