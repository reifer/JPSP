import { useAuth } from '../contexts/AuthContext';
import { CelulaLideradaResumo, DesignacaoTipo, PapelCodigo } from '../types/auth';

export function useOptionalAuth(): ReturnType<typeof useAuth> | null {
  try {
    return useAuth();
  } catch {
    return null;
  }
}

export function getLedCelulaIds(
  celulasLideradas?: CelulaLideradaResumo[] | null,
  activeCelulaId?: string | null
): Set<string> {
  const ids = new Set<string>();
  for (const cel of celulasLideradas ?? []) {
    if (cel?.id) ids.add(cel.id);
  }
  if (activeCelulaId) {
    ids.add(activeCelulaId);
  }
  return ids;
}

export function isAdminRole(papel?: PapelCodigo | null): boolean {
  return papel === 'ADMIN_GLOBAL' || papel === 'ADMIN_LOCAL';
}

export function hasFinanceiroAccess(
  papel?: PapelCodigo | null,
  designacoes?: DesignacaoTipo[] | null
): boolean {
  return papel === 'ADMIN_LOCAL' || Boolean(designacoes?.includes('FINANCEIRO'));
}

export function hasEstudosAccess(
  papel?: PapelCodigo | null,
  designacoes?: DesignacaoTipo[] | null
): boolean {
  return isAdminRole(papel) || Boolean(designacoes?.includes('ESTUDOS'));
}
