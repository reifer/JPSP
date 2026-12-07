import { Request } from 'express';
import { AppError } from '../../shared/errors/AppError';

export interface FinanceiroScope {
  escopo: 'PRESBITERIO' | 'LOCAL';
  presbiterioId: string | null;
  igrejaId: string | null;
}

export function resolveFinanceiroScope(req: Request): FinanceiroScope {
  const roles = req.activeRoles ?? [];
  if (roles.includes('ADMIN_GLOBAL') || roles.includes('DIRETORIA_PRESBITERIO')) {
    throw new AppError(
      403,
      'Acesso ao módulo financeiro é restrito a ADMIN_LOCAL e TESOUREIRO_LOCAL.',
      'FORBIDDEN'
    );
  }
  if (req.contextModo === 'PRESBITERIO') {
    throw new AppError(403, 'Acesso financeiro não permitido no modo PRESBITERIO.', 'FORBIDDEN');
  }

  if (!req.tenantIgrejaId) {
    throw new AppError(400, 'Igreja local não identificada no contexto.', 'INVALID_CONTEXT');
  }

  return {
    escopo: 'LOCAL',
    presbiterioId: null,
    igrejaId: req.tenantIgrejaId,
  };
}

export function assertSameFinanceiroScope(
  record: { escopo: string; presbiterio_id: string | null; igreja_id: string | null },
  scope: FinanceiroScope
): void {
  if (record.escopo !== scope.escopo) {
    throw new AppError(
      403,
      'Acesso negado a recurso financeiro de outro caixa/unidade.',
      'FORBIDDEN_TENANT'
    );
  }
  if (scope.escopo === 'PRESBITERIO' && record.presbiterio_id !== scope.presbiterioId) {
    throw new AppError(
      403,
      'Acesso negado a recurso financeiro de outro presbitério.',
      'FORBIDDEN_TENANT'
    );
  }
  if (scope.escopo === 'LOCAL' && record.igreja_id !== scope.igrejaId) {
    throw new AppError(
      403,
      'Acesso negado a recurso financeiro de outra igreja.',
      'FORBIDDEN_TENANT'
    );
  }
}
