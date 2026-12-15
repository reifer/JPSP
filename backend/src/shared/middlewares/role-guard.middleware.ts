import { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/AppError';
import { DesignacaoTipo, PapelCodigo } from '../types/auth.types';

export function roleGuard(...codigosPermitidos: (PapelCodigo | string)[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const activeRoles = req.activeRoles ?? [];
    const hasPermission = activeRoles.some((role) => codigosPermitidos.includes(role));

    if (!hasPermission) {
      next(
        new AppError(
          403,
          'Você não possui permissão para executar esta operação neste contexto.',
          'FORBIDDEN_ROLE'
        )
      );
      return;
    }

    next();
  };
}

export function roleOrDesignacaoGuard(options: {
  roles?: PapelCodigo[];
  designacoes?: DesignacaoTipo[];
}) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const activeRoles = req.activeRoles ?? [];
    const activeDesignacoes = req.activeDesignacoes ?? [];
    const hasRole = (options.roles ?? []).some((role) => activeRoles.includes(role));
    const hasDesignacao = (options.designacoes ?? []).some((d) => activeDesignacoes.includes(d));

    if (!hasRole && !hasDesignacao) {
      next(
        new AppError(
          403,
          'Você não possui permissão para executar esta operação neste contexto.',
          'FORBIDDEN_ROLE'
        )
      );
      return;
    }

    next();
  };
}

export function assertCanMutateScope(
  escopo: 'PRESBITERIO' | 'LOCAL',
  req: Request
): void {
  if (escopo === 'PRESBITERIO') {
    const activeRoles = req.activeRoles ?? [];
    const isPresbiterioRole = activeRoles.includes('ADMIN_GLOBAL');

    if (!isPresbiterioRole) {
      throw new AppError(
        403,
        'Usuários locais não podem alterar recursos globais do Presbitério.',
        'FORBIDDEN_SCOPE'
      );
    }
  }
}
