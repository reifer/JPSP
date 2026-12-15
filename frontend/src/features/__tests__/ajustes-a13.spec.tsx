import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../../components/layout/AppShell';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { UserAvatar } from '../../components/ui/UserAvatar';
import { TenantThemeProvider } from '../../contexts/TenantThemeContext';

const mocks = vi.hoisted(() => ({
  auth: {} as Record<string, unknown>,
}));

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => mocks.auth,
}));

vi.mock('../../components/layout/TenantSwitcher', () => ({
  TenantSwitcher: () => <div data-testid="tenant-switcher" />,
}));
vi.mock('../../components/layout/NotificationBell', () => ({
  NotificationBell: () => <div data-testid="notification-bell" />,
}));
vi.mock('../../components/layout/OfflineSyncBanner', () => ({
  OfflineSyncBanner: () => null,
}));
vi.mock('../../components/layout/Sidebar', () => ({
  Sidebar: () => <aside data-testid="sidebar" />,
}));
vi.mock('../../components/layout/BottomNav', () => ({
  BottomNav: () => <nav data-testid="bottom-nav" />,
}));

afterEach(() => {
  cleanup();
});

describe('T31 — AppShell e TenantThemeProvider: cabeçalho contextual por perfil', () => {
  it('ADMIN_GLOBAL em Visão Presbitério exibe logo oficial, Lighthouse Sistema de Gestão Ministerial e Administrador do Presbitério', () => {
    mocks.auth = {
      usuario: {
        id: 'u1',
        pessoa_id: 'p1',
        nome_completo: 'Carlos Presbítero',
        email_login: 'carlos@psp.org',
        foto_url: null,
        precisa_trocar_senha: false,
        is_global_admin: true,
      },
      presbiterio: {
        id: 'presb-1',
        nome: 'Presbitério São Paulo',
        sigla: 'PSP',
        nome_ministerio: 'Lighthouse Sistema de Gestão Ministerial',
        logo_url: '/uploads/logos/psp.png',
      },
      celulasLideradas: [],
      contextoAtivo: {
        modo: 'PRESBITERIO',
        papel_codigo: 'ADMIN_GLOBAL',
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
      },
      logout: vi.fn(),
    };

    render(
      <MemoryRouter>
        <TenantThemeProvider>
          <AppShell />
        </TenantThemeProvider>
      </MemoryRouter>
    );

    expect(screen.getByRole('heading', { name: 'Lighthouse Sistema de Gestão Ministerial' })).toBeTruthy();
    expect(screen.getByText('Administrador do Presbitério')).toBeTruthy();
    const logo = screen.getByAltText('Lighthouse Sistema de Gestão Ministerial') as HTMLImageElement;
    expect(logo.src).toContain('/uploads/logos/psp.png');
  });

  it('ADMIN_LOCAL exibe Sistema de Jovens {nome_juventude} e nome da igreja no subtítulo', () => {
    mocks.auth = {
      usuario: {
        id: 'u2',
        pessoa_id: 'p2',
        nome_completo: 'Ana Local',
        email_login: 'ana@gaaj.org',
        foto_url: null,
        precisa_trocar_senha: false,
        is_global_admin: false,
      },
      presbiterio: null,
      celulasLideradas: [],
      contextoAtivo: {
        modo: 'LOCAL',
        papel_codigo: 'ADMIN_LOCAL',
        papel_nome: 'Admin Local',
        presbiterio_id: null,
        igreja_id: 'ig-1',
        igreja_slug: 'gaaj',
        nome_igreja: 'IPR São Miguel',
        nome_juventude: 'GAAJ',
        logo_url: null,
        cor_primaria: '#1E3A8A',
        celula_id: null,
        celula_nome: null,
      },
      logout: vi.fn(),
    };

    render(
      <MemoryRouter>
        <TenantThemeProvider>
          <AppShell />
        </TenantThemeProvider>
      </MemoryRouter>
    );

    expect(screen.getByRole('heading', { name: 'Sistema de Jovens GAAJ' })).toBeTruthy();
    expect(screen.getByText('IPR São Miguel')).toBeTruthy();
  });

  it('LIDER_CELULA exibe o nome da célula em destaque dentro do ministério local', () => {
    mocks.auth = {
      usuario: {
        id: 'u3',
        pessoa_id: 'p3',
        nome_completo: 'João Líder',
        email_login: 'joao@gaaj.org',
        foto_url: null,
        precisa_trocar_senha: false,
        is_global_admin: false,
      },
      presbiterio: null,
      celulasLideradas: [{ id: 'cel-1', nome: 'Connect I', igreja_id: 'ig-1' }],
      contextoAtivo: {
        modo: 'LOCAL',
        papel_codigo: 'LIDER_CELULA',
        papel_nome: 'Líder de Célula',
        presbiterio_id: null,
        igreja_id: 'ig-1',
        igreja_slug: 'gaaj',
        nome_igreja: 'IPR São Miguel',
        nome_juventude: 'GAAJ',
        logo_url: null,
        cor_primaria: '#1E3A8A',
        celula_id: 'cel-1',
        celula_nome: 'Connect I',
      },
      logout: vi.fn(),
    };

    render(
      <MemoryRouter>
        <TenantThemeProvider>
          <AppShell />
        </TenantThemeProvider>
      </MemoryRouter>
    );

    expect(screen.getByRole('heading', { name: 'Connect I' })).toBeTruthy();
    expect(screen.getByText(/GAAJ/)).toBeTruthy();
  });
});

describe('T32 — ConfirmDeleteModal reforçado e UserAvatar', () => {
  it('exige digitar EXCLUIR antes de habilitar confirmação', () => {
    const onConfirm = vi.fn();
    render(
      <ConfirmDeleteModal
        open={true}
        title="Excluir pessoa definitivamente"
        description="Ação irreversível."
        confirmLabel="Excluir Definitivamente"
        requireConfirmationText="EXCLUIR"
        onConfirm={onConfirm}
        onCancel={vi.fn()}
      />
    );

    const confirmBtn = screen.getByRole('button', { name: 'Excluir Definitivamente' }) as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(true);

    const input = screen.getByPlaceholderText('EXCLUIR');
    fireEvent.change(input, { target: { value: 'OUTRO' } });
    expect(confirmBtn.disabled).toBe(true);

    fireEvent.change(input, { target: { value: 'EXCLUIR' } });
    expect(confirmBtn.disabled).toBe(false);

    fireEvent.click(confirmBtn);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('UserAvatar renderiza foto quando disponível e fallback de iniciais quando ausente', () => {
    const { rerender } = render(
      <UserAvatar nome="Maria Silva" fotoUrl="/uploads/avatars/maria.png" />
    );
    const img = screen.getByAltText('Maria Silva') as HTMLImageElement;
    expect(img.src).toContain('/uploads/avatars/maria.png');

    rerender(<UserAvatar nome="Maria Silva" fotoUrl={null} />);
    expect(screen.getByLabelText('Maria Silva').textContent).toBe('MS');
  });
});
