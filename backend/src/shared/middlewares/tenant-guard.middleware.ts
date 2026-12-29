import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { pool } from '../../config/database';
import { AppError } from '../errors/AppError';
import { ContextModo, DesignacaoTipo, PapelCodigo, UsuarioPapelAtivo } from '../types/auth.types';

const uuidSchema = z.string().uuid();

export async function tenantGuard(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    if (!req.user) {
      throw new AppError(401, 'Usuário não autenticado.', 'UNAUTHORIZED');
    }

    const userStatusRes = await pool.query<{ precisa_trocar_senha: boolean }>(
      `SELECT precisa_trocar_senha FROM usuarios WHERE id = $1 LIMIT 1`,
      [req.user.id]
    );
    const mustChange = Boolean(userStatusRes.rows[0]?.precisa_trocar_senha);
    const isLogoutRoute = req.originalUrl.startsWith('/api/v1/auth/logout');
    const isSwitchContextRoute = req.originalUrl.startsWith('/api/v1/auth/switch-context');
    const allowedWhenMustChange =
      req.originalUrl.startsWith('/api/v1/auth/me') ||
      req.originalUrl.startsWith('/api/v1/auth/change-password') ||
      isLogoutRoute;

    if (mustChange && !allowedWhenMustChange) {
      throw new AppError(
        403,
        'É obrigatório redefinir sua senha antes de acessar o sistema.',
        'PASSWORD_CHANGE_REQUIRED'
      );
    }

    const papeisResult = await pool.query<UsuarioPapelAtivo>(
      `SELECT
         up.id AS usuario_papel_id,
         up.papel_id,
         p.codigo AS papel_codigo,
         p.nome AS papel_nome,
         p.nivel_escopo,
         up.presbiterio_id,
         up.igreja_id,
         up.celula_id
       FROM usuario_papeis up
       INNER JOIN papeis p ON p.id = up.papel_id
       LEFT JOIN igrejas_locais il ON il.id = up.igreja_id
       LEFT JOIN celulas c ON c.id = up.celula_id
       WHERE up.usuario_id = $1
         AND up.ativo = TRUE
         AND (up.igreja_id IS NULL OR (il.id IS NOT NULL AND il.deleted_at IS NULL AND il.ativo = TRUE))
         AND (up.celula_id IS NULL OR (c.id IS NOT NULL AND c.deleted_at IS NULL))`,
      [req.user.id]
    );

    const papeisAtivos = papeisResult.rows;
    if (papeisAtivos.length === 0) {
      if (isLogoutRoute) {
        req.papeisAtivos = [];
        req.presbiterioId = null;
        req.tenantIgrejaId = null;
        req.allowedCelulaIds = [];
        req.activeRoles = [];
        req.activeDesignacoes = [];
        next();
        return;
      }
      throw new AppError(403, 'Usuário sem papéis ativos no sistema.', 'FORBIDDEN');
    }

    req.papeisAtivos = papeisAtivos;

    const rawModo = req.header('X-Context-Modo')?.toUpperCase();
    const headerIgrejaId = req.header('X-Context-Igreja-Id')?.trim();

    if (rawModo && rawModo !== 'PRESBITERIO' && rawModo !== 'LOCAL' && !isLogoutRoute) {
      throw new AppError(400, 'Cabeçalho X-Context-Modo inválido.', 'INVALID_CONTEXT');
    }

    const globalRoles = papeisAtivos.filter((p) => p.papel_codigo === 'ADMIN_GLOBAL');
    const hasGlobalRole = globalRoles.length > 0;

    if (hasGlobalRole) {
      const targetModo: ContextModo =
        rawModo === 'LOCAL' || Boolean(headerIgrejaId) ? 'LOCAL' : 'PRESBITERIO';

      if (targetModo === 'LOCAL') {
        if (!headerIgrejaId || !uuidSchema.safeParse(headerIgrejaId).success) {
          if (isLogoutRoute) {
            req.contextModo = 'PRESBITERIO';
            req.tenantIgrejaId = null;
            req.presbiterioId = globalRoles[0]?.presbiterio_id ?? null;
            req.allowedCelulaIds = [];
            req.activeRoles = Array.from(new Set(globalRoles.map((r) => r.papel_codigo)));
            req.activeDesignacoes = [];
            next();
            return;
          }
          throw new AppError(400, 'X-Context-Igreja-Id válido é obrigatório para modo LOCAL.', 'INVALID_CONTEXT');
        }

        const igrejaRes = await pool.query<{ id: string; presbiterio_id: string }>(
          `SELECT id, presbiterio_id FROM igrejas_locais WHERE id = $1 AND deleted_at IS NULL AND ativo = TRUE LIMIT 1`,
          [headerIgrejaId]
        );
        const igreja = igrejaRes.rows[0];
        if (!igreja) {
          if (isLogoutRoute) {
            req.contextModo = 'PRESBITERIO';
            req.tenantIgrejaId = null;
            req.presbiterioId = globalRoles[0]?.presbiterio_id ?? null;
            req.allowedCelulaIds = [];
            req.activeRoles = Array.from(new Set(globalRoles.map((r) => r.papel_codigo)));
            req.activeDesignacoes = [];
            next();
            return;
          }
          throw new AppError(404, 'Igreja local não encontrada.', 'NOT_FOUND');
        }

        req.contextModo = 'LOCAL';
        req.tenantIgrejaId = igreja.id;
        req.presbiterioId = igreja.presbiterio_id;
        req.allowedCelulaIds = [];
        req.activeRoles = Array.from(new Set(globalRoles.map((r) => r.papel_codigo)));
        req.activeDesignacoes = [];
        next();
        return;
      }

      req.contextModo = 'PRESBITERIO';
      req.tenantIgrejaId = null;
      req.presbiterioId = globalRoles[0]?.presbiterio_id ?? null;
      req.allowedCelulaIds = [];
      req.activeRoles = Array.from(new Set(globalRoles.map((r) => r.papel_codigo)));
      req.activeDesignacoes = [];
      next();
      return;
    }

    // Usuários Locais: proibido modo PRESBITERIO
    if (rawModo === 'PRESBITERIO' && !isLogoutRoute) {
      throw new AppError(403, 'Acesso negado ao modo PRESBITERIO.', 'FORBIDDEN');
    }

    const localRoles = papeisAtivos.filter((p) => p.igreja_id !== null);
    if (localRoles.length === 0) {
      if (isLogoutRoute) {
        req.contextModo = 'LOCAL';
        req.tenantIgrejaId = null;
        req.presbiterioId = null;
        req.allowedCelulaIds = [];
        req.activeRoles = [];
        req.activeDesignacoes = [];
        next();
        return;
      }
      throw new AppError(403, 'Usuário sem vínculo com igreja local.', 'FORBIDDEN');
    }

    const allowedIgrejaIds = Array.from(
      new Set(localRoles.map((r) => r.igreja_id).filter((id): id is string => Boolean(id)))
    );

    let selectedIgrejaId: string;
    if (headerIgrejaId) {
      if (!uuidSchema.safeParse(headerIgrejaId).success) {
        if (isLogoutRoute) {
          selectedIgrejaId = allowedIgrejaIds[0]!;
        } else {
          throw new AppError(400, 'X-Context-Igreja-Id inválido.', 'INVALID_CONTEXT');
        }
      } else if (!allowedIgrejaIds.includes(headerIgrejaId)) {
        if (isLogoutRoute) {
          selectedIgrejaId = allowedIgrejaIds[0]!;
        } else {
          throw new AppError(403, 'Acesso negado à igreja informada.', 'FORBIDDEN_TENANT');
        }
      } else {
        selectedIgrejaId = headerIgrejaId;
      }
    } else {
      selectedIgrejaId = allowedIgrejaIds[0]!;
    }

    const rolesInSelectedIgreja = localRoles.filter((r) => r.igreja_id === selectedIgrejaId);
    const activeRoles: PapelCodigo[] = Array.from(
      new Set(rolesInSelectedIgreja.map((r) => r.papel_codigo))
    );

    // Capturar igreja solicitada antes de sobrescrever (exceto em switch-context, que troca para o destino)
    if (req.body && typeof req.body === 'object') {
      const bodyObj = req.body as Record<string, unknown>;
      req.requestedIgrejaId =
        typeof bodyObj.igrejaId === 'string'
          ? bodyObj.igrejaId
          : typeof bodyObj.igreja_id === 'string'
          ? bodyObj.igreja_id
          : null;
      if ('igreja_id' in bodyObj && !isSwitchContextRoute) {
        bodyObj.igreja_id = selectedIgrejaId;
      }
    }

    let allowedCelulaIds: string[] = [];
    if (activeRoles.includes('LIDER_CELULA')) {
      const celulasFromRoles = rolesInSelectedIgreja
        .filter((r) => r.papel_codigo === 'LIDER_CELULA' && r.celula_id)
        .map((r) => r.celula_id as string);

      const celulasFromMembersRes = await pool.query<{ celula_id: string }>(
        `SELECT cm.celula_id
         FROM celula_membros cm
         INNER JOIN celulas c ON c.id = cm.celula_id
         WHERE cm.pessoa_id = $1
           AND cm.igreja_id = $2
           AND cm.ativo = TRUE
           AND cm.funcao IN ('LIDER', 'CO_LIDER')
           AND c.deleted_at IS NULL`,
        [req.user.pessoa_id, selectedIgrejaId]
      );
      const celulasFromMembers = celulasFromMembersRes.rows.map((r) => r.celula_id);
      allowedCelulaIds = Array.from(new Set([...celulasFromRoles, ...celulasFromMembers]));
    }

    const designacoesRes = await pool.query<{ tipo_designacao: DesignacaoTipo }>(
      `SELECT tipo_designacao
       FROM igreja_designacoes
       WHERE pessoa_id = $1 AND igreja_id = $2 AND ativo = TRUE`,
      [req.user.pessoa_id, selectedIgrejaId]
    );
    const activeDesignacoes = designacoesRes.rows.map((r) => r.tipo_designacao);

    req.contextModo = 'LOCAL';
    req.tenantIgrejaId = selectedIgrejaId;
    req.presbiterioId = null;
    req.allowedCelulaIds = allowedCelulaIds;
    req.activeRoles = activeRoles;
    req.activeDesignacoes = activeDesignacoes;
    next();
  } catch (error) {
    next(error);
  }
}
