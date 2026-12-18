import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BottomNav } from '../../components/layout/BottomNav';
import { Sidebar } from '../../components/layout/Sidebar';
import { AppShell } from '../../components/layout/AppShell';

const mocks = vi.hoisted(() => ({
  auth: {
    usuario: {
      id: 'u-1',
      pessoa_id: 'p-1',
      nome_completo: 'Usuário Teste',
      email_login: 'teste@lighthouse.org',
      foto_url: null,
      precisa_trocar_senha: false,
      is_global_admin: false,
    },
    presbiterio: null,
    celulasLideradas: [],
    contextosDisponiveis: [],
    contextoAtivo: {
      modo: 'LOCAL' as const,
      papel_codigo: 'MEMBRO' as const,
      papel_nome: 'Membro',
      presbiterio_id: 'presb-1',
      igreja_id: 'ig-1',
      igreja_slug: 'ipr-sm',
      nome_igreja: 'IPR São Miguel',
      nome_juventude: 'GAAJ',
      logo_url: null,
      cor_primaria: '#1E3A8A',
      celula_id: null,
      celula_nome: null,
      designacoes: [] as Array<'FINANCEIRO' | 'ESTUDOS'>,
    },
    logout: vi.fn(),
    switchContext: vi.fn(),
    refreshSession: vi.fn(),
  },
}));

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => mocks.auth,
}));

vi.mock('../../contexts/TenantThemeContext', () => ({
  useTenantTheme: () => ({
    headerTitle: 'GAAJ',
    headerSubtitle: 'IPR São Miguel',
    headerLogoUrl: null,
    headerFallbackText: 'GJ',
  }),
}));

vi.mock('../../components/layout/NotificationBell', () => ({
  NotificationBell: () => <div data-testid="notification-bell" />,
}));

vi.mock('../../components/layout/BiometriaButton', () => ({
  BiometriaButton: () => <div data-testid="biometria-btn" />,
}));

vi.mock('../../components/layout/OfflineSyncBanner', () => ({
  OfflineSyncBanner: () => null,
}));

vi.mock('../../components/layout/TenantSwitcher', () => ({
  TenantSwitcher: () => <div data-testid="tenant-switcher" />,
}));

function renderWithRouter(ui: JSX.Element) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('BottomNav, Sidebar e AppShell — Navegação Mobile Fixa e Tesouraria', () => {
  beforeEach(() => {
    mocks.auth.contextoAtivo.designacoes = [];
    mocks.auth.contextoAtivo.papel_codigo = 'MEMBRO';
  });

  afterEach(() => {
    cleanup();
  });

  it('BottomNav fica fixa na base no mobile com safe-area-inset-bottom', () => {
    renderWithRouter(<BottomNav />);
    const nav = screen.getByRole('navigation', { name: 'Navegação inferior' });
    expect(nav.className).toContain('fixed');
    expect(nav.className).toContain('bottom-0');
    expect(nav.className).toContain('inset-x-0');
    expect(nav.className).toContain('z-40');
    expect(nav.className).toContain('safe-area-inset-bottom');
  });

  it('AppShell aplica padding inferior no main para evitar sobreposição da barra fixa', () => {
    renderWithRouter(<AppShell />);
    const main = screen.getByRole('main');
    expect(main.className).toContain('pb-[calc(5.5rem+env(safe-area-inset-bottom))]');
    expect(main.className).toContain('md:pb-6');
  });

  it('oculta Financeiro/Caixa quando MEMBRO não possui designação FINANCEIRO', () => {
    renderWithRouter(
      <>
        <Sidebar />
        <BottomNav />
      </>
    );
    expect(screen.queryByText('Financeiro')).toBeNull();
    expect(screen.queryByText('Caixa')).toBeNull();
  });

  it('exibe Financeiro/Caixa quando MEMBRO possui designação FINANCEIRO', () => {
    mocks.auth.contextoAtivo.designacoes = ['FINANCEIRO'];
    renderWithRouter(
      <>
        <Sidebar />
        <BottomNav />
      </>
    );
    expect(screen.getByText('Financeiro')).toBeTruthy();
    expect(screen.getByText('Caixa')).toBeTruthy();
  });
});
