import { createContext, ReactNode, useContext, useEffect } from 'react';
import { useAuth } from './AuthContext';

interface TenantTheme {
  nomeJuventude: string;
  corPrimaria: string;
  logoUrl: string | null;
}

const TenantThemeContext = createContext<TenantTheme>({
  nomeJuventude: 'Sistema Jovens PSP',
  corPrimaria: '#1E3A8A',
  logoUrl: null,
});

export function TenantThemeProvider({ children }: { children: ReactNode }) {
  const { contextoAtivo } = useAuth();

  const nomeJuventude =
    contextoAtivo?.modo === 'LOCAL' && contextoAtivo.nome_juventude
      ? contextoAtivo.nome_juventude
      : 'Sistema Jovens PSP';
  const corPrimaria = contextoAtivo?.cor_primaria ?? '#1E3A8A';
  const logoUrl = contextoAtivo?.logo_url ?? null;

  useEffect(() => {
    document.documentElement.style.setProperty('--color-primary', corPrimaria);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', corPrimaria);
    }
    document.title = nomeJuventude;
  }, [corPrimaria, nomeJuventude]);

  return (
    <TenantThemeContext.Provider value={{ nomeJuventude, corPrimaria, logoUrl }}>
      {children}
    </TenantThemeContext.Provider>
  );
}

export function useTenantTheme(): TenantTheme {
  return useContext(TenantThemeContext);
}
