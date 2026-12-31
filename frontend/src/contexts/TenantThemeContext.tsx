import { createContext, ReactNode, useContext, useEffect } from 'react';
import { syncPwaHeadLinks, syncStealthGateMetaTag } from '../lib/stealth-gate';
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
      headerFallbackText = (contextoAtivo.nome_juventude ?? 'GRP').slice(0, 3).toUpperCase();
    } else {
      const rawJuventude = contextoAtivo.nome_juventude?.trim();
      headerTitle = rawJuventude
        ? /^sistema\s+de\s+jovens\b/i.test(rawJuventude)
          ? rawJuventude
          : `Sistema de Jovens ${rawJuventude}`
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

  const activeSlug = isPresbiterioMode ? null : (contextoAtivo?.igreja_slug ?? null);

  useEffect(() => {
    const info = applyTenantThemeCssVars(corPrimaria);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', info.hex);
    }
    syncPwaHeadLinks(activeSlug);
    syncStealthGateMetaTag();
    document.title = headerTitle;
  }, [corPrimaria, headerTitle, activeSlug]);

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
