import { Request } from 'express';
import { withTransaction } from '../../../config/database';
import { AppError } from '../../../shared/errors/AppError';
import { recordAuditLog } from '../../../shared/middlewares/audit-log.interceptor';
import { assertCanMutateScope } from '../../../shared/middlewares/role-guard.middleware';
import { removeLocalUploadIfUnreferenced } from '../../uploads/uploads.routes';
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

  return withTransaction(async (client) => {
    const created = await muralRepo.createMural(
      {
        escopo,
        presbiterioId: req.presbiterioId ?? null,
        igrejaId: req.tenantIgrejaId ?? null,
        input,
      },
      client
    );
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: created.presbiterio_id ?? req.presbiterioId ?? null,
        igreja_id: created.escopo === 'LOCAL' ? (created.igreja_id ?? null) : null,
        entidade: 'agenda_murais',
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

export async function updateMural(req: Request, id: string, input: UpdateMuralInput) {
  const mural = await muralRepo.findMuralById(id);
  if (!mural) throw new AppError(404, 'Aviso não encontrado.', 'NOT_FOUND');
  assertCanMutateScope(mural.escopo, req);
  if (mural.escopo === 'LOCAL' && !req.activeRoles?.includes('ADMIN_GLOBAL') && mural.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a aviso de outra igreja.', 'FORBIDDEN_TENANT');
  }
  const nextTipo = input.tipo_item ?? mural.tipo_item;
  const nextConteudo =
    input.conteudo_texto !== undefined ? input.conteudo_texto : mural.conteudo_texto;
  const nextImagem = input.imagem_url !== undefined ? input.imagem_url : mural.imagem_url;
  if (nextTipo === 'TEXTO' && !nextConteudo) {
    throw new AppError(
      400,
      'conteudo_texto é obrigatório para aviso do tipo TEXTO.',
      'VALIDATION_ERROR'
    );
  }
  if (nextTipo === 'IMAGEM' && !nextImagem) {
    throw new AppError(
      400,
      'imagem_url é obrigatório para aviso do tipo IMAGEM.',
      'VALIDATION_ERROR'
    );
  }
  const updated = await withTransaction(async (client) => {
    const row = await muralRepo.updateMural(id, input, client);
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: mural.presbiterio_id ?? req.presbiterioId ?? null,
        igreja_id: mural.escopo === 'LOCAL' ? (mural.igreja_id ?? null) : null,
        entidade: 'agenda_murais',
        entidade_id: id,
        acao: 'UPDATE',
        dados_anteriores: mural,
        dados_novos: row,
        ip_address: req.ip ?? null,
      },
      client
    );
    return row;
  });
  if (mural.imagem_url && mural.imagem_url !== updated?.imagem_url) {
    void removeLocalUploadIfUnreferenced(mural.imagem_url).catch(() => undefined);
  }
  return updated;
}

export async function deleteMural(req: Request, id: string) {
  const mural = await muralRepo.findMuralById(id);
  if (!mural) throw new AppError(404, 'Aviso não encontrado.', 'NOT_FOUND');
  assertCanMutateScope(mural.escopo, req);
  if (mural.escopo === 'LOCAL' && !req.activeRoles?.includes('ADMIN_GLOBAL') && mural.igreja_id !== req.tenantIgrejaId) {
    throw new AppError(403, 'Acesso negado a aviso de outra igreja.', 'FORBIDDEN_TENANT');
  }
  await withTransaction(async (client) => {
    await muralRepo.softDeleteMural(id, client);
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: mural.presbiterio_id ?? req.presbiterioId ?? null,
        igreja_id: mural.escopo === 'LOCAL' ? (mural.igreja_id ?? null) : null,
        entidade: 'agenda_murais',
        entidade_id: id,
        acao: 'DELETE',
        dados_anteriores: mural,
        ip_address: req.ip ?? null,
      },
      client
    );
  });
  if (mural.imagem_url) {
    void removeLocalUploadIfUnreferenced(mural.imagem_url).catch(() => undefined);
  }
  return { deleted: true };
}
