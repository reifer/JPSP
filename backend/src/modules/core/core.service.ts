import { Request } from 'express';
import { AppError } from '../../shared/errors/AppError';
import { recordAuditLog } from '../../shared/middlewares/audit-log.interceptor';
import * as coreRepo from './core.repository';
import {
  AtribuirDesignacaoInput,
  AtribuirPapelInput,
  AuditLogsQuery,
  CreateIgrejaInput,
  UpdateIgrejaInput,
  UpdatePresbiterioBrandingInput,
} from './core.schemas';

export async function getManifest(igrejaSlug?: string) {
  const [igreja, presbiterio] = await Promise.all([
    igrejaSlug ? coreRepo.findIgrejaBySlug(igrejaSlug) : Promise.resolve(null),
    coreRepo.getPresbiterioBranding(null),
  ]);

  return {
    name: igreja ? igreja.nome_juventude : 'Lighthouse Sistema de Gestão Ministerial',
    short_name: igreja ? igreja.nome_juventude.slice(0, 18) : 'Lighthouse',
    description: igreja
      ? `${igreja.nome_igreja} — Lighthouse Sistema de Gestão Ministerial`
      : 'Lighthouse Sistema de Gestão Ministerial',
    logo_url: igreja?.logo_url ?? presbiterio?.logo_url ?? null,
    presbiterio_nome: presbiterio?.nome_ministerio ?? 'Lighthouse Sistema de Gestão Ministerial',
    theme_color: igreja?.cor_primaria ?? '#1E3A8A',
    background_color: '#F8FAFC',
    display: 'standalone',
    orientation: 'portrait-primary',
    start_url: igreja ? `/?igreja=${igreja.slug}` : '/',
    scope: '/',
    icons: [
      { src: '/icons/icon-192x192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512x512.png', sizes: '512x512', type: 'image/png' },
      {
        src: '/icons/icon-512x512-maskable.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}

export async function listIgrejas(req: Request) {
  const isGlobal = req.activeRoles?.includes('ADMIN_GLOBAL');

  const ativoParam =
    req.query.ativo === 'true' ? true : req.query.ativo === 'false' ? false : undefined;

  if (isGlobal) {
    return coreRepo.listIgrejas(undefined, ativoParam);
  }

  const allowedIds = Array.from(
    new Set(
      (req.papeisAtivos ?? [])
        .map((p) => p.igreja_id)
        .filter((id): id is string => Boolean(id))
    )
  );
  return coreRepo.listIgrejas(allowedIds, ativoParam);
}

export async function getIgrejaById(req: Request, id: string) {
  const isGlobal = req.activeRoles?.includes('ADMIN_GLOBAL');

  if (!isGlobal) {
    const allowedIds = (req.papeisAtivos ?? [])
      .map((p) => p.igreja_id)
      .filter((igrejaId): igrejaId is string => Boolean(igrejaId));
    if (req.tenantIgrejaId !== id && !allowedIds.includes(id)) {
      throw new AppError(403, 'Acesso negado à igreja informada.', 'FORBIDDEN_TENANT');
    }
  }

  const igreja = await coreRepo.findIgrejaById(id);
  if (!igreja) {
    throw new AppError(404, 'Igreja local não encontrada.', 'NOT_FOUND');
  }
  return igreja;
}

export async function createIgreja(req: Request, input: CreateIgrejaInput) {
  const presbiterioId = req.presbiterioId ?? (await coreRepo.getDefaultPresbiterioId());
  if (!presbiterioId) {
    throw new AppError(400, 'Presbitério raiz não encontrado.', 'NOT_FOUND');
  }

  const created = await coreRepo.createIgreja(presbiterioId, input);
  await recordAuditLog({
    usuario_id: req.user!.id,
    presbiterio_id: presbiterioId,
    igreja_id: created.id,
    entidade: 'igrejas_locais',
    entidade_id: created.id,
    acao: 'CREATE',
    dados_novos: created,
    ip_address: req.ip ?? null,
  });

  return created;
}

export async function updateIgreja(req: Request, id: string, input: UpdateIgrejaInput) {
  const isGlobal = req.activeRoles?.includes('ADMIN_GLOBAL');
  if (!isGlobal && req.tenantIgrejaId !== id) {
    throw new AppError(403, 'Você só pode editar a sua própria igreja local.', 'FORBIDDEN_TENANT');
  }

  const before = await coreRepo.findIgrejaById(id);
  if (!before) {
    throw new AppError(404, 'Igreja local não encontrada.', 'NOT_FOUND');
  }

  const updated = await coreRepo.updateIgreja(id, input);
  await recordAuditLog({
    usuario_id: req.user!.id,
    presbiterio_id: before.presbiterio_id,
    igreja_id: id,
    entidade: 'igrejas_locais',
    entidade_id: id,
    acao: 'UPDATE',
    dados_anteriores: before,
    dados_novos: updated,
    ip_address: req.ip ?? null,
  });

  return updated;
}

export async function deleteIgreja(req: Request, id: string) {
  const before = await coreRepo.findIgrejaById(id);
  if (!before) {
    throw new AppError(404, 'Igreja local não encontrada.', 'NOT_FOUND');
  }

  const deleted = await coreRepo.softDeleteIgreja(id);
  await recordAuditLog({
    usuario_id: req.user!.id,
    presbiterio_id: before.presbiterio_id,
    igreja_id: id,
    entidade: 'igrejas_locais',
    entidade_id: id,
    acao: 'DELETE',
    dados_anteriores: before,
    dados_novos: deleted,
    ip_address: req.ip ?? null,
  });

  return deleted;
}

export async function listDesignacoesByIgreja(req: Request, igrejaId: string) {
  const isGlobal = req.activeRoles?.includes('ADMIN_GLOBAL');
  if (!isGlobal && req.tenantIgrejaId !== igrejaId) {
    throw new AppError(403, 'Acesso negado às designações de outra igreja.', 'FORBIDDEN_TENANT');
  }
  return coreRepo.listDesignacoesByIgreja(igrejaId);
}

export async function atribuirDesignacao(
  req: Request,
  igrejaId: string,
  input: AtribuirDesignacaoInput
) {
  if (req.tenantIgrejaId !== igrejaId) {
    throw new AppError(403, 'Acesso negado para designar em outra igreja.', 'FORBIDDEN_TENANT');
  }

  const pessoa = await coreRepo.findPessoaAtivaNaIgreja(input.pessoa_id, igrejaId);
  if (!pessoa) {
    throw new AppError(
      400,
      'A pessoa informada deve ser um membro ativo pertencente à mesma igreja.',
      'INVALID_DESIGNACAO_TARGET'
    );
  }

  const created = await coreRepo.atribuirDesignacao(igrejaId, req.user!.id, input);
  await recordAuditLog({
    usuario_id: req.user!.id,
    presbiterio_id: req.presbiterioId ?? null,
    igreja_id: igrejaId,
    entidade: 'igreja_designacoes',
    entidade_id: created.id as string,
    acao: 'CREATE',
    dados_novos: created,
    ip_address: req.ip ?? null,
  });

  return created;
}

export async function revogarDesignacao(
  req: Request,
  igrejaId: string,
  designacaoId: string
) {
  if (req.tenantIgrejaId !== igrejaId) {
    throw new AppError(403, 'Acesso negado para revogar designação em outra igreja.', 'FORBIDDEN_TENANT');
  }

  const revoked = await coreRepo.revogarDesignacao(igrejaId, designacaoId);
  if (!revoked) {
    throw new AppError(404, 'Designação ativa não encontrada.', 'NOT_FOUND');
  }

  await recordAuditLog({
    usuario_id: req.user!.id,
    presbiterio_id: req.presbiterioId ?? null,
    igreja_id: igrejaId,
    entidade: 'igreja_designacoes',
    entidade_id: designacaoId,
    acao: 'REVOKE',
    dados_anteriores: revoked,
    ip_address: req.ip ?? null,
  });

  return revoked;
}

export async function listPapeisByIgreja(req: Request, igrejaId: string) {
  const isGlobal = req.activeRoles?.includes('ADMIN_GLOBAL');
  if (!isGlobal && req.tenantIgrejaId !== igrejaId) {
    throw new AppError(403, 'Acesso negado aos papéis de outra igreja.', 'FORBIDDEN_TENANT');
  }
  return coreRepo.listPapeisByIgreja(igrejaId);
}

export async function atribuirPapel(
  req: Request,
  igrejaId: string,
  input: AtribuirPapelInput
) {
  const isGlobal = req.activeRoles?.includes('ADMIN_GLOBAL');
  if (!isGlobal && req.tenantIgrejaId !== igrejaId) {
    throw new AppError(403, 'Acesso negado para atribuir papel em outra igreja.', 'FORBIDDEN_TENANT');
  }

  const created = await coreRepo.atribuirPapel(igrejaId, req.user!.id, input);
  if (!created) {
    throw new AppError(400, 'Papel informado não encontrado.', 'INVALID_ROLE');
  }

  await recordAuditLog({
    usuario_id: req.user!.id,
    presbiterio_id: req.presbiterioId ?? null,
    igreja_id: igrejaId,
    entidade: 'usuario_papeis',
    entidade_id: created.id as string,
    acao: 'CREATE',
    dados_novos: created,
    ip_address: req.ip ?? null,
  });

  return created;
}

export async function revogarPapel(
  req: Request,
  igrejaId: string,
  usuarioPapelId: string
) {
  const isGlobal = req.activeRoles?.includes('ADMIN_GLOBAL');
  if (!isGlobal && req.tenantIgrejaId !== igrejaId) {
    throw new AppError(403, 'Acesso negado para revogar papel em outra igreja.', 'FORBIDDEN_TENANT');
  }

  const revoked = await coreRepo.revogarPapel(igrejaId, usuarioPapelId);
  if (!revoked) {
    throw new AppError(404, 'Vínculo de papel não encontrado ou já inativo.', 'NOT_FOUND');
  }

  await recordAuditLog({
    usuario_id: req.user!.id,
    presbiterio_id: req.presbiterioId ?? null,
    igreja_id: igrejaId,
    entidade: 'usuario_papeis',
    entidade_id: usuarioPapelId,
    acao: 'DELETE',
    dados_anteriores: revoked,
    ip_address: req.ip ?? null,
  });

  return revoked;
}

export async function listAuditLogs(req: Request, query: AuditLogsQuery) {
  const isGlobal = req.activeRoles?.includes('ADMIN_GLOBAL');
  const forcedIgrejaId = isGlobal ? null : (req.tenantIgrejaId ?? null);
  return coreRepo.listAuditLogs(query, forcedIgrejaId);
}

export async function getPresbiterioBranding(req: Request) {
  const branding = await coreRepo.getPresbiterioBranding(req.presbiterioId ?? null);
  if (!branding) {
    throw new AppError(404, 'Presbitério não encontrado.', 'NOT_FOUND');
  }
  return {
    ...branding,
    nomeMinisterio: branding.nome_ministerio,
    logoUrl: branding.logo_url,
  };
}

export async function updatePresbiterioBranding(
  req: Request,
  input: UpdatePresbiterioBrandingInput
) {
  const presbiterioId = req.presbiterioId ?? (await coreRepo.getDefaultPresbiterioId());
  if (!presbiterioId) {
    throw new AppError(404, 'Presbitério não encontrado.', 'NOT_FOUND');
  }

  const before = await coreRepo.getPresbiterioBranding(presbiterioId);
  const updated = await coreRepo.updatePresbiterioBranding(presbiterioId, input);
  if (!updated) {
    throw new AppError(404, 'Presbitério não encontrado.', 'NOT_FOUND');
  }

  await recordAuditLog({
    usuario_id: req.user!.id,
    presbiterio_id: presbiterioId,
    igreja_id: null,
    entidade: 'presbiterios',
    entidade_id: presbiterioId,
    acao: 'UPDATE',
    dados_anteriores: before,
    dados_novos: updated,
    ip_address: req.ip ?? null,
  });

  return {
    ...updated,
    nomeMinisterio: updated.nome_ministerio,
    logoUrl: updated.logo_url,
  };
}
