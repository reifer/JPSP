import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AppShell } from '../../components/layout/AppShell';
import { CalendarioPage } from '../agenda/CalendarioPage';

const mocks = vi.hoisted(() => ({
  getCalendario: vi.fn(),
  createAtividade: vi.fn(),
  listAgendaCategorias: vi.fn(),
  auth: {
    usuario: {
      id: 'u-1',
      pessoa_id: 'p-1',
      nome_completo: 'Reifer Junior',
      email_login: 'reifer@lighthouse.org',
      foto_url: '/uploads/avatars/foto-reifer.png' as string | null,
      precisa_trocar_senha: false,
      is_global_admin: true,
    },
    presbiterio: null,
    celulasLideradas: [],
    contextosDisponiveis: [],
    contextoAtivo: {
      modo: 'PRESBITERIO' as const,
      papel_codigo: 'ADMIN_GLOBAL' as const,
      papel_nome: 'Admin Global',
      presbiterio_id: 'presb-1',
      igreja_id: null,
      igreja_slug: null,
      nome_igreja: null,
      nome_juventude: null,
      logo_url: null,
      cor_primaria: '#1E3A8A',
      celula_id: null,
      celula_nome: null,
      designacoes: [],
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
    headerTitle: 'Lighthouse',
    headerSubtitle: 'Visão Presbitério',
    headerLogoUrl: null,
    headerFallbackText: 'LH',
  }),
}));

vi.mock('../../components/layout/NotificationBell', () => ({
  NotificationBell: () => <div />,
}));
vi.mock('../../components/layout/BiometriaButton', () => ({
  BiometriaButton: () => <div />,
}));
vi.mock('../../components/layout/OfflineSyncBanner', () => ({
  OfflineSyncBanner: () => null,
}));
vi.mock('../../components/layout/TenantSwitcher', () => ({
  TenantSwitcher: () => <div />,
}));
vi.mock('../../components/layout/Sidebar', () => ({
  Sidebar: () => <aside />,
}));
vi.mock('../../components/layout/BottomNav', () => ({
  BottomNav: () => <nav />,
}));

vi.mock('../agenda/agendaApi', async () => {
  const actual = await vi.importActual<typeof import('../agenda/agendaApi')>('../agenda/agendaApi');
  return {
    ...actual,
    getCalendario: mocks.getCalendario,
    createAtividade: mocks.createAtividade,
    listAgendaCategorias: mocks.listAgendaCategorias,
  };
});

function renderUi(ui: JSX.Element) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('AppShell Avatar & CalendarioPage (foco em eventos e erro no modal)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.usuario.foto_url = '/uploads/avatars/foto-reifer.png';
    mocks.getCalendario.mockResolvedValue({ data: [] });
    mocks.listAgendaCategorias.mockResolvedValue({ data: [] });
  });

  afterEach(() => {
    cleanup();
  });

  it('AppShell renderiza foto do usuário no topo com link para editar perfil e iniciais quando null', () => {
    renderUi(<AppShell />);
    const link = screen.getByRole('link', { name: 'Editar meu perfil' });
    expect(link.getAttribute('href')).toBe('/pessoas/p-1/editar');
    const img = screen.getByAltText('Reifer Junior') as HTMLImageElement;
    expect(img.tagName).toBe('IMG');
    expect(img.src).toContain('/uploads/avatars/foto-reifer.png');

    cleanup();
    mocks.auth.usuario.foto_url = null;
    renderUi(<AppShell />);
    expect(screen.getByText('RJ')).toBeTruthy();
  });

  it('CalendarioPage chama getCalendario com incluirCelulas: false por padrão e exibe erro real no modal Nova Atividade', async () => {
    mocks.createAtividade.mockRejectedValue(new Error('Regra RRULE inválida.'));

    renderUi(<CalendarioPage />);

    await waitFor(() => {
      expect(mocks.getCalendario).toHaveBeenCalledWith(
        expect.any(String),
        expect.any(String),
        { incluirCelulas: false }
      );
    });

    fireEvent.click(screen.getByRole('button', { name: /Nova Atividade/i }));
    fireEvent.change(screen.getByPlaceholderText('Título da atividade'), {
      target: { value: 'Vigília Geral' },
    });
    fireEvent.change(screen.getByLabelText('Descrição (opcional)'), {
      target: { value: 'Último culto do ano.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      expect(mocks.createAtividade).toHaveBeenCalledWith(
        expect.objectContaining({
          titulo: 'Vigília Geral',
          descricao: 'Último culto do ano.',
          rrule: null,
        })
      );
      const alert = screen.getByRole('alert');
      expect(alert.textContent).toContain('Regra RRULE inválida.');
    });
  });
});
