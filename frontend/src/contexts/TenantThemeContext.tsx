import { createContext, ReactNode, useContext, useEffect } from 'react';
import {
  applyTenantThemeCssVars,
  DEFAULT_PRIMARY_HEX,
  evaluatePrimaryColorContrast,
  ON_PRIMARY_LIGHT,
  OnPrimaryHex,
} from '../lib/theme-colors';
import { useAuth } from './AuthContext';

interface TenantTheme {
  nomeJuventude: string;
  headerTitle: string;
  headerSubtitle: string;
  headerLogoUrl: string | null;
  headerFallbackText: string;
  corPrimaria: string;
  corOnPrimary: OnPrimaryHex;
  corPrimariaAcessivel: string;
  logoUrl: string | null;
}

const TenantThemeContext = createContext<TenantTheme>({
  nomeJuventude: 'Lighthouse Sistema de Gestão Ministerial',
  headerTitle: 'Lighthouse Sistema de Gestão Ministerial',
  headerSubtitle: 'Gestão Integrada da Juventude',
  headerLogoUrl: null,
  headerFallbackText: 'LH',
  corPrimaria: DEFAULT_PRIMARY_HEX,
  corOnPrimary: ON_PRIMARY_LIGHT,
  corPrimariaAcessivel: DEFAULT_PRIMARY_HEX,
  logoUrl: null,
});

export function TenantThemeProvider({ children }: { children: ReactNode }) {
  const { contextoAtivo, presbiterio, celulasLideradas } = useAuth();

  const isPresbiterioMode =
    !contextoAtivo ||
    contextoAtivo.modo === 'PRESBITERIO' ||
    (contextoAtivo.papel_codigo === 'ADMIN_GLOBAL' && !contextoAtivo.igreja_id);

  let headerTitle = presbiterio?.nome_ministerio || 'Lighthouse Sistema de Gestão Ministerial';
  let headerSubtitle = 'Administrador do Presbitério';
  let headerLogoUrl: string | null = presbiterio?.logo_url ?? null;
  let headerFallbackText = presbiterio?.sigla || 'LH';

  if (!isPresbiterioMode && contextoAtivo) {
    if (contextoAtivo.papel_codigo === 'LIDER_CELULA') {
      const celulaNome =
        contextoAtivo.celula_nome ||
        celulasLideradas.find((c) => c.igreja_id === contextoAtivo.igreja_id)?.nome ||
        celulasLideradas[0]?.nome ||
        contextoAtivo.nome_juventude ||
        'Meu Grupo';
      headerTitle = celulaNome;
      headerSubtitle = contextoAtivo.nome_juventude
        ? `${contextoAtivo.nome_juventude}${contextoAtivo.nome_igreja ? ` · ${contextoAtivo.nome_igreja}` : ''}`
        : (contextoAtivo.nome_igreja ?? 'Líder de Grupo');
      headerLogoUrl = contextoAtivo.logo_url ?? null;
      headerFallbackText = (contextoAtivo.nome_juventude ?? 'CEL').slice(0, 3).toUpperCase();
    } else {
      headerTitle = contextoAtivo.nome_juventude
        ? `Sistema de Jovens ${contextoAtivo.nome_juventude}`
        : 'Lighthouse Sistema de Gestão Ministerial';
      headerSubtitle = contextoAtivo.nome_igreja ?? 'Igreja Local';
      headerLogoUrl = contextoAtivo.logo_url ?? null;
      headerFallbackText = (contextoAtivo.nome_juventude ?? 'LH').slice(0, 3).toUpperCase();
    }
  }

  const nomeJuventude =
    contextoAtivo?.modo === 'LOCAL' && contextoAtivo.nome_juventude
      ? contextoAtivo.nome_juventude
      : (presbiterio?.nome_ministerio || 'Lighthouse Sistema de Gestão Ministerial');
  const colorEval = evaluatePrimaryColorContrast(contextoAtivo?.cor_primaria);
  const corPrimaria = colorEval.hex;
  const corOnPrimary = colorEval.onPrimary;
  const corPrimariaAcessivel = colorEval.accessibleTextHex;
  const logoUrl = headerLogoUrl;

  useEffect(() => {
    const info = applyTenantThemeCssVars(corPrimaria);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', info.hex);
    }
    document.title = headerTitle;
  }, [corPrimaria, headerTitle]);

  return (
    <TenantThemeContext.Provider
      value={{
        nomeJuventude,
        headerTitle,
        headerSubtitle,
        headerLogoUrl,
        headerFallbackText,
        corPrimaria,
        corOnPrimary,
        corPrimariaAcessivel,
        logoUrl,
      }}
    >
      {children}
    </TenantThemeContext.Provider>
  );
}

export function useTenantTheme(): TenantTheme {
  return useContext(TenantThemeContext);
}
