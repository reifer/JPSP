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
  nomeJuventude: 'Sistema Jovens PSP',
  headerTitle: 'Sistema Jovens PSP',
  headerSubtitle: 'Gestão Integrada da Juventude',
  headerLogoUrl: null,
  headerFallbackText: 'PSP',
  corPrimaria: '#1E3A8A',
  logoUrl: null,
});

export function TenantThemeProvider({ children }: { children: ReactNode }) {
  const { contextoAtivo, presbiterio, celulasLideradas, isAuthenticated } = useAuth();
  const hideIdentity = isStealthGateEnabled() && !isAuthenticated;

  const isPresbiterioMode =
    !contextoAtivo ||
    contextoAtivo.modo === 'PRESBITERIO' ||
    ((contextoAtivo.papel_codigo === 'ADMIN_GLOBAL' ||
      contextoAtivo.papel_codigo === 'DIRETORIA_PRESBITERIO') &&
      !contextoAtivo.igreja_id);

  let headerTitle = presbiterio?.nome_ministerio || 'Sistema Jovens PSP';
  let headerSubtitle = 'Administrador do Presbitério';
  let headerLogoUrl: string | null = presbiterio?.logo_url ?? null;
  let headerFallbackText = presbiterio?.sigla || 'PSP';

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
        : 'Sistema Jovens PSP';
      headerSubtitle = contextoAtivo.nome_igreja ?? 'Igreja Local';
      headerLogoUrl = contextoAtivo.logo_url ?? null;
      headerFallbackText = (contextoAtivo.nome_juventude ?? 'PSP').slice(0, 3).toUpperCase();
    }
  }

  const nomeJuventude =
    contextoAtivo?.modo === 'LOCAL' && contextoAtivo.nome_juventude
      ? contextoAtivo.nome_juventude
      : (presbiterio?.nome_ministerio || 'Sistema Jovens PSP');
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
