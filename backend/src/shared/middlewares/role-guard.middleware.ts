import { NextFunction, Request, Response } from 'express';
import { AppError } from '../errors/AppError';
import { PapelCodigo } from '../types/auth.types';

export function roleGuard(...codigosPermitidos: PapelCodigo[]) {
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

export function assertCanMutateScope(
  escopo: 'PRESBITERIO' | 'LOCAL',
  req: Request
): void {
  if (escopo === 'PRESBITERIO') {
    const activeRoles = req.activeRoles ?? [];
    const isPresbiterioRole =
      activeRoles.includes('ADMIN_GLOBAL') ||
      activeRoles.includes('DIRETORIA_PRESBITERIO');

    if (!isPresbiterioRole) {
      throw new AppError(
        403,
        'Usuários locais não podem alterar recursos globais do Presbitério.',
        'FORBIDDEN_SCOPE'
      );
    }
  }
}
