import { createContext, ReactNode, useContext, useEffect } from 'react';
import { isStealthGateEnabled } from '../features/stealth-gate/stealthGateConfig';
import { useAuth } from './AuthContext';

interface TenantTheme {
  nomeJuventude: string;
  headerTitle: string;
  headerSubtitle: string;
  headerLogoUrl: string | null;
  headerFallbackText: string;
  corPrimaria: string;
  logoUrl: string | null;
}

const TenantThemeContext = createContext<TenantTheme>({
  nomeJuventude: 'Lighthouse Sistema de Gestão Ministerial',
  headerTitle: 'Lighthouse Sistema de Gestão Ministerial',
  headerSubtitle: 'Gestão Integrada da Juventude',
  headerLogoUrl: null,
  headerFallbackText: 'LH',
  corPrimaria: '#1E3A8A',
  logoUrl: null,
});

export function TenantThemeProvider({ children }: { children: ReactNode }) {
  const { contextoAtivo, presbiterio, celulasLideradas, isAuthenticated } = useAuth();
  const hideIdentity = isStealthGateEnabled() && !isAuthenticated;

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
        'Minha Célula';
      headerTitle = celulaNome;
      headerSubtitle = contextoAtivo.nome_juventude
        ? `${contextoAtivo.nome_juventude}${contextoAtivo.nome_igreja ? ` · ${contextoAtivo.nome_igreja}` : ''}`
        : (contextoAtivo.nome_igreja ?? 'Líder de Célula');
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
  const corPrimaria = contextoAtivo?.cor_primaria ?? '#1E3A8A';
  const logoUrl = headerLogoUrl;

  useEffect(() => {
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (hideIdentity) {
      if (metaTheme) {
        metaTheme.setAttribute('content', '#FFFFFF');
      }
      document.title = 'Lighthouse';
      return;
    }

    document.documentElement.style.setProperty('--color-primary', corPrimaria);
    if (metaTheme) {
      metaTheme.setAttribute('content', corPrimaria);
    }
    document.title = headerTitle;
  }, [corPrimaria, headerTitle, hideIdentity]);

  return (
    <TenantThemeContext.Provider
      value={{
        nomeJuventude,
        headerTitle,
        headerSubtitle,
        headerLogoUrl,
        headerFallbackText,
        corPrimaria,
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
