import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Request } from 'express';
import sharp from 'sharp';
import { withTransaction } from '../../config/database';
import { isStealthGateEnabled } from '../../config/env';
import { AppError } from '../../shared/errors/AppError';
import { recordAuditLog } from '../../shared/middlewares/audit-log.interceptor';
import { getUploadsRootDir, removeLocalUploadIfUnreferenced } from '../uploads/uploads.routes';
import * as coreRepo from './core.repository';
import {
  AtribuirDesignacaoInput,
  AtribuirPapelInput,
  AuditLogsQuery,
  CreateIgrejaInput,
  UpdateIgrejaInput,
  UpdatePresbiterioBrandingInput,
} from './core.schemas';

function resolveLocalLogoPath(logoUrl: string | null | undefined): string | null {
  if (!logoUrl || !logoUrl.startsWith('/uploads/logos/')) {
    return null;
  }
  const uploadsRoot = path.resolve(getUploadsRootDir());
  const relPath = logoUrl.replace(/^\/uploads\//, '');
  const resolved = path.resolve(uploadsRoot, relPath);
  if (!resolved.startsWith(uploadsRoot + path.sep)) {
    return null;
  }
  if (!fs.existsSync(resolved)) {
    return null;
  }
  return resolved;
}

const PWA_ICON_FALLBACKS: Record<'180' | '192' | '512' | 'maskable-512', string> = {
  '180': '/icons/apple-touch-icon.png',
  '192': '/icons/icon-192x192.png',
  '512': '/icons/icon-512x512.png',
  'maskable-512': '/icons/icon-512x512-maskable.png',
};

const PWA_ICON_CACHE_MAX_ENTRIES = 64;
const PWA_ICON_CACHE_TTL_MS = 3600_000;
const pwaIconCache = new Map<string, { buffer: Buffer; etag: string; expiresAt: number }>();

export function clearPwaIconCache(): void {
  pwaIconCache.clear();
}

export async function getPwaIconVariant(variante: string, igrejaSlug?: string): Promise<
  | { kind: 'buffer'; buffer: Buffer; etag: string }
  | { kind: 'redirect'; url: string }
> {
  if (!['180', '192', '512', 'maskable-512'].includes(variante)) {
    throw new AppError(400, 'Variante de ícone PWA inválida.', 'INVALID_ICON_VARIANT');
  }
  const key = variante as '180' | '192' | '512' | 'maskable-512';

  const [igreja, presbiterio] = await Promise.all([
    igrejaSlug ? coreRepo.findPublicIgrejaBySlug(igrejaSlug) : Promise.resolve(null),
    coreRepo.getPresbiterioBranding(null),
  ]);

  const effectiveLogoUrl = igreja?.logo_url ?? presbiterio?.logo_url ?? null;
  const localPath = resolveLocalLogoPath(effectiveLogoUrl);
  if (!localPath) {
    return { kind: 'redirect', url: PWA_ICON_FALLBACKS[key] };
  }

  let stat: fs.Stats;
  try {
    stat = await fs.promises.stat(localPath);
  } catch {
    return { kind: 'redirect', url: PWA_ICON_FALLBACKS[key] };
  }

  const cacheKey = `${key}::${localPath}::${stat.mtimeMs}::${stat.size}`;
  const now = Date.now();
  const cached = pwaIconCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    // Atualiza ordem LRU
    pwaIconCache.delete(cacheKey);
    pwaIconCache.set(cacheKey, cached);
    return { kind: 'buffer', buffer: cached.buffer, etag: cached.etag };
  }
  if (cached) {
    pwaIconCache.delete(cacheKey);
  }

  const size = key === '180' ? 180 : key === '192' ? 192 : 512;
  const innerSize = key === 'maskable-512' ? Math.round(size * 0.68) : Math.round(size * 0.8);

  const resizedLogo = await sharp(localPath)
    .resize(innerSize, innerSize, {
      fit: 'contain',
      background: { r: 248, g: 250, b: 252, alpha: 1 },
    })
    .png()
    .toBuffer();

  const composed = await sharp({
    create: {
      width: size,
      height: size,
      channels: 4,
      background: { r: 248, g: 250, b: 252, alpha: 1 },
    },
  })
    .composite([{ input: resizedLogo, gravity: 'center' }])
    .flatten({ background: '#f8fafc' })
    .png()
    .toBuffer();

  const etag = `"${crypto.createHash('sha1').update(composed).digest('hex')}"`;
  if (pwaIconCache.size >= PWA_ICON_CACHE_MAX_ENTRIES) {
    const oldestKey = pwaIconCache.keys().next().value;
    if (oldestKey) {
      pwaIconCache.delete(oldestKey);
    }
  }
  pwaIconCache.set(cacheKey, {
    buffer: composed,
    etag,
    expiresAt: now + PWA_ICON_CACHE_TTL_MS,
  });

  return { kind: 'buffer', buffer: composed, etag };
}

export async function getManifest(igrejaSlug?: string) {
  const [igreja, presbiterio] = await Promise.all([
    igrejaSlug ? coreRepo.findPublicIgrejaBySlug(igrejaSlug) : Promise.resolve(null),
    coreRepo.getPresbiterioBranding(null),
  ]);

  const activeIgreja = igreja?.ativo ? igreja : null;
  const effectiveLogoUrl = activeIgreja?.logo_url ?? presbiterio?.logo_url ?? null;
  const localLogoPath = resolveLocalLogoPath(effectiveLogoUrl);
  const logoVersion = localLogoPath
    ? path.basename(localLogoPath, path.extname(localLogoPath))
    : null;
  const slugSuffix = activeIgreja ? `&igreja=${encodeURIComponent(activeIgreja.slug)}` : '';

  return {
    name: activeIgreja ? activeIgreja.nome_juventude : 'Lighthouse Sistema de Gestão Ministerial',
    short_name: activeIgreja ? activeIgreja.nome_juventude.slice(0, 18) : 'Lighthouse',
    description: activeIgreja
      ? `${activeIgreja.nome_igreja} — Lighthouse Sistema de Gestão Ministerial`
      : 'Lighthouse Sistema de Gestão Ministerial',
    logo_url: effectiveLogoUrl,
    presbiterio_nome: presbiterio?.nome_ministerio ?? 'Lighthouse Sistema de Gestão Ministerial',
    stealth_gate_enabled: isStealthGateEnabled(),
    theme_color: activeIgreja?.cor_primaria ?? '#1E3A8A',
    background_color: '#F8FAFC',
    display: 'standalone',
    orientation: 'portrait-primary',
    start_url: activeIgreja ? `/?igreja=${activeIgreja.slug}` : '/',
    scope: '/',
    icons: logoVersion
      ? [
          {
            src: `/api/v1/public/icone-pwa/192?v=${logoVersion}${slugSuffix}`,
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: `/api/v1/public/icone-pwa/512?v=${logoVersion}${slugSuffix}`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: `/api/v1/public/icone-pwa/maskable-512?v=${logoVersion}${slugSuffix}`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ]
      : [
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

export async function getPublicIgrejaBranding(slug: string) {
  const [igreja, presbiterio] = await Promise.all([
    coreRepo.findPublicIgrejaBySlug(slug),
    coreRepo.getPresbiterioBranding(null),
  ]);

  if (!igreja) {
    throw new AppError(404, 'Igreja não encontrada.', 'NOT_FOUND');
  }

  return {
    slug: igreja.slug,
    nome_igreja: igreja.nome_igreja,
    nome_juventude: igreja.nome_juventude,
    cor_primaria: igreja.cor_primaria ?? '#1E3A8A',
    logo_url: igreja.logo_url ?? presbiterio?.logo_url ?? null,
    presbiterio_nome: presbiterio?.nome_ministerio ?? 'Lighthouse Sistema de Gestão Ministerial',
    stealth_gate_enabled: isStealthGateEnabled(),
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

  return withTransaction(async (client) => {
    const created = await coreRepo.createIgreja(presbiterioId, input, client);
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: presbiterioId,
        igreja_id: created.id,
        entidade: 'igrejas_locais',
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

export async function updateIgreja(req: Request, id: string, input: UpdateIgrejaInput) {
  const isGlobal = req.activeRoles?.includes('ADMIN_GLOBAL');
  if (!isGlobal && req.tenantIgrejaId !== id) {
    throw new AppError(403, 'Você só pode editar a sua própria igreja local.', 'FORBIDDEN_TENANT');
  }

  const before = await coreRepo.findIgrejaById(id);
  if (!before) {
    throw new AppError(404, 'Igreja local não encontrada.', 'NOT_FOUND');
  }

  const updated = await withTransaction(async (client) => {
    const row = await coreRepo.updateIgreja(id, input, client);
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: before.presbiterio_id,
        igreja_id: id,
        entidade: 'igrejas_locais',
        entidade_id: id,
        acao: 'UPDATE',
        dados_anteriores: before,
        dados_novos: row,
        ip_address: req.ip ?? null,
      },
      client
    );
    return row;
  });

  if (before.logo_url && before.logo_url !== updated?.logo_url) {
    void removeLocalUploadIfUnreferenced(before.logo_url).catch(() => undefined);
  }

  return updated;
}

export async function deleteIgreja(req: Request, id: string) {
  const before = await coreRepo.findIgrejaById(id);
  if (!before) {
    throw new AppError(404, 'Igreja local não encontrada.', 'NOT_FOUND');
  }

  return withTransaction(async (client) => {
    const deleted = await coreRepo.softDeleteIgreja(id, client);
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: before.presbiterio_id,
        igreja_id: id,
        entidade: 'igrejas_locais',
        entidade_id: id,
        acao: 'DELETE',
        dados_anteriores: before,
        dados_novos: deleted,
        ip_address: req.ip ?? null,
      },
      client
    );

    return deleted;
  });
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

  return withTransaction(async (client) => {
    const created = await coreRepo.atribuirDesignacao(igrejaId, req.user!.id, input, client);
    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: igrejaId,
        entidade: 'igreja_designacoes',
        entidade_id: created.id as string,
        acao: 'CREATE',
        dados_novos: created,
        ip_address: req.ip ?? null,
      },
      client
    );
    return created;
  });
}

export async function revogarDesignacao(
  req: Request,
  igrejaId: string,
  designacaoId: string
) {
  if (req.tenantIgrejaId !== igrejaId) {
    throw new AppError(403, 'Acesso negado para revogar designação em outra igreja.', 'FORBIDDEN_TENANT');
  }

  return withTransaction(async (client) => {
    const revoked = await coreRepo.revogarDesignacao(igrejaId, designacaoId, client);
    if (!revoked) {
      throw new AppError(404, 'Designação ativa não encontrada.', 'NOT_FOUND');
    }

    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: igrejaId,
        entidade: 'igreja_designacoes',
        entidade_id: designacaoId,
        acao: 'REVOKE',
        dados_anteriores: revoked,
        ip_address: req.ip ?? null,
      },
      client
    );

    return revoked;
  });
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

  const igreja = await coreRepo.findIgrejaById(igrejaId);
  if (!igreja) {
    throw new AppError(404, 'Igreja local não encontrada.', 'NOT_FOUND');
  }

  const targetUser = await coreRepo.findUsuarioTargetForPapel(input.usuario_id);
  if (!targetUser || targetUser.deleted_at !== null) {
    throw new AppError(404, 'Usuário não encontrado.', 'NOT_FOUND');
  }
  if (targetUser.igreja_id !== igrejaId) {
    throw new AppError(
      403,
      'Não é permitido atribuir papel a usuário de outra igreja.',
      'FORBIDDEN_TENANT'
    );
  }

  if (input.celula_id) {
    const celula = await coreRepo.findCelulaTargetForPapel(input.celula_id);
    if (!celula) {
      throw new AppError(404, 'Grupo informado não encontrado.', 'NOT_FOUND');
    }
    if (celula.igreja_id !== igrejaId) {
      throw new AppError(403, 'O grupo informado pertence a outra igreja.', 'FORBIDDEN_TENANT');
    }
  }

  const effectiveCelulaId = input.papel_codigo === 'LIDER_CELULA' ? (input.celula_id ?? null) : null;
  const existingRole = await coreRepo.findActiveUsuarioPapel({
    usuarioId: input.usuario_id,
    papelCodigo: input.papel_codigo,
    igrejaId,
    celulaId: effectiveCelulaId,
  });
  if (existingRole) {
    throw new AppError(
      409,
      'Este usuário já possui este papel ativo neste escopo.',
      'ROLE_ALREADY_ASSIGNED'
    );
  }

  return withTransaction(async (client) => {
    const created = await coreRepo.atribuirPapel(igrejaId, req.user!.id, input, client);
    if (!created) {
      throw new AppError(
        409,
        'Este usuário já possui este papel ativo neste escopo ou o papel é inválido.',
        'ROLE_ALREADY_ASSIGNED'
      );
    }

    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: igrejaId,
        entidade: 'usuario_papeis',
        entidade_id: created.id as string,
        acao: 'CREATE',
        dados_novos: created,
        ip_address: req.ip ?? null,
      },
      client
    );

    return created;
  });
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

  return withTransaction(async (client) => {
    const revoked = await coreRepo.revogarPapel(igrejaId, usuarioPapelId, client);
    if (!revoked) {
      throw new AppError(404, 'Vínculo de papel não encontrado ou já inativo.', 'NOT_FOUND');
    }

    if (revoked.papel_codigo === 'LIDER_CELULA') {
      if (revoked.celula_id) {
        await client.query(
          `UPDATE celula_membros cm
           SET funcao = 'MEMBRO'
           FROM usuarios u
           WHERE u.id = $1
             AND cm.pessoa_id = u.pessoa_id
             AND cm.celula_id = $2
             AND cm.ativo = TRUE
             AND cm.funcao IN ('LIDER', 'CO_LIDER')`,
          [revoked.usuario_id, revoked.celula_id]
        );
      } else {
        await client.query(
          `UPDATE celula_membros cm
           SET funcao = 'MEMBRO'
           FROM usuarios u
           WHERE u.id = $1
             AND cm.pessoa_id = u.pessoa_id
             AND cm.igreja_id = $2
             AND cm.ativo = TRUE
             AND cm.funcao IN ('LIDER', 'CO_LIDER')
             AND NOT EXISTS (
               SELECT 1
               FROM usuario_papeis up
               INNER JOIN papeis p ON p.id = up.papel_id
               WHERE up.usuario_id = u.id
                 AND up.igreja_id = $2
                 AND up.celula_id = cm.celula_id
                 AND up.ativo = TRUE
                 AND p.codigo = 'LIDER_CELULA'
             )`,
          [revoked.usuario_id, igrejaId]
        );
      }
    }

    await client.query(
      `UPDATE usuarios
       SET versao_token = versao_token + 1,
           updated_at = NOW()
       WHERE id = $1`,
      [revoked.usuario_id]
    );

    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: req.presbiterioId ?? null,
        igreja_id: igrejaId,
        entidade: 'usuario_papeis',
        entidade_id: usuarioPapelId,
        acao: 'DELETE',
        dados_anteriores: revoked,
        ip_address: req.ip ?? null,
      },
      client
    );

    return revoked;
  });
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
  const updated = await withTransaction(async (client) => {
    const row = await coreRepo.updatePresbiterioBranding(presbiterioId, input, client);
    if (!row) {
      throw new AppError(404, 'Presbitério não encontrado.', 'NOT_FOUND');
    }

    await recordAuditLog(
      {
        usuario_id: req.user!.id,
        presbiterio_id: presbiterioId,
        igreja_id: null,
        entidade: 'presbiterios',
        entidade_id: presbiterioId,
        acao: 'UPDATE',
        dados_anteriores: before,
        dados_novos: row,
        ip_address: req.ip ?? null,
      },
      client
    );

    return row;
  });

  if (before?.logo_url && before.logo_url !== updated.logo_url) {
    void removeLocalUploadIfUnreferenced(before.logo_url).catch(() => undefined);
  }

  return {
    ...updated,
    nomeMinisterio: updated.nome_ministerio,
    logoUrl: updated.logo_url,
  };
}
