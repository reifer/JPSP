import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TenantSwitcher } from '../../components/layout/TenantSwitcher';
import { BiometriaButton } from '../../components/layout/BiometriaButton';
import { LoginPage } from '../auth/LoginPage';
import { CelulaFormPage } from '../grupos/CelulaFormPage';
import { CelulasListPage } from '../grupos/CelulasListPage';
import { PessoaFormPage } from '../pessoas/PessoaFormPage';

const mocks = vi.hoisted(() => ({
  auth: {} as Record<string, unknown>,
  apiFetch: vi.fn(),
}));

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => mocks.auth,
}));

vi.mock('../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api-client')>();
  return {
    ...actual,
    apiFetch: (...args: unknown[]) => mocks.apiFetch(...args),
  };
});

function renderWithProviders(ui: JSX.Element, client = new QueryClient()) {
  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <MemoryRouter>{ui}</MemoryRouter>
      </QueryClientProvider>
    ),
  };
}

function contexto(papel: string, modo: 'PRESBITERIO' | 'LOCAL' = 'LOCAL') {
  return {
    modo,
    papel_codigo: papel,
    papel_nome: papel,
    presbiterio_id: null,
    igreja_id: modo === 'LOCAL' ? 'igreja-a' : null,
    igreja_slug: 'igreja-a',
    nome_juventude: 'Juventude Local A',
    logo_url: null,
    cor_primaria: '#1E3A8A',
    celula_id: null,
    celula_nome: null,
  };
}

afterEach(() => {
  cleanup();
  mocks.apiFetch.mockReset();
});

describe('T01 — LoginPage: mostrar/ocultar senha', () => {
  beforeEach(() => {
    mocks.auth = { login: vi.fn() };
  });

  it('alterna type password <-> text, aria-label e aria-pressed', () => {
    const { container } = renderWithProviders(<LoginPage />);
    const input = container.querySelector('#senha') as HTMLInputElement;
    expect(input.type).toBe('password');

    const toggle = screen.getByRole('button', { name: 'Mostrar senha' });
    expect(toggle.getAttribute('type')).toBe('button');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(toggle);
    expect(input.type).toBe('text');
    const toggled = screen.getByRole('button', { name: 'Ocultar senha' });
    expect(toggled.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(toggled);
    expect(input.type).toBe('password');
    expect(screen.getByRole('button', { name: 'Mostrar senha' }).getAttribute('aria-pressed')).toBe('false');
  });

  it('exibe link "Esqueci minha senha" para /esqueci-minha-senha', () => {
    renderWithProviders(<LoginPage />);
    const link = screen.getByRole('link', { name: 'Esqueci minha senha' });
    expect(link.getAttribute('href')).toBe('/esqueci-minha-senha');
  });

  it('exibe logo do sistema quando /public/manifest retorna logo_url e usa fallback em erro', async () => {
    mocks.apiFetch.mockResolvedValueOnce({
      logo_url: 'https://cdn.exemplo.com/lighthouse.png',
      name: 'Lighthouse Sistema de Gestão Ministerial',
    });

    renderWithProviders(<LoginPage />);

    const img = (await screen.findByAltText('Logo Lighthouse')) as HTMLImageElement;
    expect(img.src).toBe('https://cdn.exemplo.com/lighthouse.png');

    fireEvent.error(img);
    expect(screen.queryByAltText('Logo Lighthouse')).toBeNull();
  });

  it('exibe botão de biometria quando há credencial local e trata cancelamento com fallback', async () => {
    Object.defineProperty(window, 'PublicKeyCredential', { value: class {}, configurable: true });
    Object.defineProperty(navigator, 'credentials', { value: {}, configurable: true });
    window.localStorage.setItem(
      'lighthouse_biometria_dispositivo',
      JSON.stringify({ email: 'bio@lighthouse.org', credencial_id: 'cred-1' })
    );
    const loginWithBiometria = vi.fn().mockRejectedValueOnce(
      Object.assign(new Error('Cancelled'), { name: 'NotAllowedError' })
    );
    mocks.auth = { login: vi.fn(), loginWithBiometria };

    renderWithProviders(<LoginPage />);

    const bioBtn = screen.getByRole('button', { name: /Entrar com Digital \/ Biometria/i });
    fireEvent.click(bioBtn);

    await waitFor(() => {
      expect(loginWithBiometria).toHaveBeenCalledWith('bio@lighthouse.org');
    });
    expect(
      await screen.findByText(/Leitura biométrica cancelada ou tempo esgotado/i)
    ).toBeTruthy();

    window.localStorage.removeItem('lighthouse_biometria_dispositivo');
  });

  it('exibe botão de biometria mesmo sem e-mail digitado e sem localStorage (discoverable passkey)', async () => {
    Object.defineProperty(window, 'PublicKeyCredential', { value: class {}, configurable: true });
    Object.defineProperty(navigator, 'credentials', { value: {}, configurable: true });
    window.localStorage.removeItem('lighthouse_biometria_dispositivo');

    const loginWithBiometria = vi.fn().mockResolvedValueOnce(undefined);
    mocks.auth = { login: vi.fn(), loginWithBiometria };

    renderWithProviders(<LoginPage />);

    const bioBtn = screen.getByRole('button', { name: /Entrar com Digital \/ Biometria/i });
    fireEvent.click(bioBtn);

    await waitFor(() => {
      expect(loginWithBiometria).toHaveBeenCalledWith(undefined);
    });
  });

  it('BiometriaButton exibe status ativo e revoga biometria via DELETE /auth/biometria', async () => {
    const setBiometriaHabilitadaState = vi.fn();
    mocks.auth = {
      usuario: {
        id: 'u-1',
        pessoa_id: 'p-1',
        nome_completo: 'Usuário Teste',
        email_login: 'bio@lighthouse.org',
        foto_url: null,
        precisa_trocar_senha: false,
        biometria_habilitada: true,
        is_global_admin: false,
      },
      setBiometriaHabilitadaState,
    };
    mocks.apiFetch.mockResolvedValueOnce({ biometria_habilitada: false });

    renderWithProviders(<BiometriaButton />);
    fireEvent.click(screen.getByRole('button', { name: 'Configurar biometria' }));
    expect(await screen.findByText('Ativada')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Desativar Biometria' }));
    await waitFor(() => {
      expect(mocks.apiFetch).toHaveBeenCalledWith('/auth/biometria', { method: 'DELETE' });
      expect(setBiometriaHabilitadaState).toHaveBeenCalledWith(false);
    });
  });
});

describe('T10 — PessoaFormPage: Igreja bloqueada, Perfil de Acesso e Célula', () => {
  beforeEach(() => {
    mocks.apiFetch.mockImplementation(async (path: string) => {
      if (path.startsWith('/celulas')) {
        return { data: [{ id: 'cel-1', nome: 'Célula Esperança' }] };
      }
      if (path.startsWith('/igrejas')) {
        return { data: [] };
      }
      return { data: [] };
    });
  });

  function perfilOptions(): string[] {
    const select = screen.getByLabelText('Perfil de Acesso') as HTMLSelectElement;
    return Array.from(select.options).map((o) => o.textContent ?? '');
  }

  it('ADMIN_LOCAL: igreja bloqueada e perfis Tesoureiro, Líder e Membro', () => {
    mocks.auth = { contextoAtivo: contexto('ADMIN_LOCAL') };
    renderWithProviders(<PessoaFormPage />);

    const igreja = screen.getByDisplayValue('Juventude Local A') as HTMLInputElement;
    expect(igreja.disabled).toBe(true);

    fireEvent.click(screen.getByLabelText('Criar acesso ao sistema'));
    expect(perfilOptions()).toEqual(['Líder', 'Membro']);
  });

  it('LIDER_CELULA: igreja bloqueada, perfil apenas Membro e opção "Não possui célula/grupo"', async () => {
    mocks.auth = { contextoAtivo: contexto('LIDER_CELULA') };
    renderWithProviders(<PessoaFormPage />);

    const igreja = screen.getByDisplayValue('Juventude Local A') as HTMLInputElement;
    expect(igreja.disabled).toBe(true);

    fireEvent.click(screen.getByLabelText('Criar acesso ao sistema'));
    expect(perfilOptions()).toEqual(['Membro']);

    expect(screen.getByRole('option', { name: 'Não possui grupo' })).toBeTruthy();
    await waitFor(() => expect(screen.getByRole('option', { name: 'Célula Esperança' })).toBeTruthy());
  });

  it('ADMIN_GLOBAL: select de igreja obrigatório e 4 perfis', async () => {
    mocks.auth = { contextoAtivo: contexto('ADMIN_GLOBAL', 'PRESBITERIO') };
    mocks.apiFetch.mockImplementation(async (path: string) =>
      path.startsWith('/igrejas')
        ? { data: [{ id: 'igreja-a', nome_juventude: 'Juventude Local A' }] }
        : { data: [] }
    );
    renderWithProviders(<PessoaFormPage />);

    const select = (await screen.findByRole('option', { name: 'Juventude Local A' })).closest(
      'select'
    ) as HTMLSelectElement;
    expect(select.required).toBe(true);
    expect(select.value).toBe('');

    fireEvent.click(screen.getByLabelText('Criar acesso ao sistema'));
    expect(perfilOptions()).toEqual(['Admin Global', 'Admin Local', 'Líder', 'Membro']);
  });
});

describe('T12 — TenantSwitcher: "Visão Presbitério" dinâmico', () => {
  it('exibe "Visão Presbitério" sem contagem fixa e lista novas igrejas dinamicamente', async () => {
    let igrejas = [
      { id: 'i1', nome_juventude: 'Jovens Alfa', ativo: true },
      { id: 'i2', nome_juventude: 'Jovens Beta', ativo: true },
    ];
    mocks.apiFetch.mockImplementation(async () => ({ data: igrejas }));
    mocks.auth = {
      usuario: { is_global_admin: true },
      contextoAtivo: contexto('ADMIN_GLOBAL', 'PRESBITERIO'),
      contextosDisponiveis: [],
      switchContext: vi.fn(),
    };

    const { client } = renderWithProviders(<TenantSwitcher />);

    expect(screen.getByRole('option', { name: 'Visão Presbitério' })).toBeTruthy();
    expect(screen.queryByText(/13 Igrejas/)).toBeNull();
    expect(await screen.findByRole('option', { name: 'Jovens Alfa' })).toBeTruthy();
    expect(screen.queryByRole('option', { name: 'Jovens Gama' })).toBeNull();

    igrejas = [...igrejas, { id: 'i3', nome_juventude: 'Jovens Gama', ativo: true }];
    await client.invalidateQueries({ queryKey: ['core', 'igrejas'] });
    expect(await screen.findByRole('option', { name: 'Jovens Gama' })).toBeTruthy();
  });
});

describe('T19 — Células em Visão Presbitério (UI)', () => {
  it('CelulasListPage mantém link "Novo Grupo" ativo em Visão Presbitério', async () => {
    mocks.auth = { contextoAtivo: contexto('ADMIN_GLOBAL', 'PRESBITERIO') };
    mocks.apiFetch.mockResolvedValue({
      data: [],
      meta: { total: 0, page: 1, total_pages: 1 },
    });

    renderWithProviders(<CelulasListPage />);
    const link = screen.getByRole('link', { name: /Novo Grupo/i });
    expect(link.getAttribute('href')).toBe('/celulas/nova');
    expect(screen.queryByText('Selecione uma igreja para criar')).toBeNull();
  });

  it('CelulaFormPage exibe select obrigatório de Igreja para ADMIN_GLOBAL em Visão Presbitério', async () => {
    mocks.auth = { contextoAtivo: contexto('ADMIN_GLOBAL', 'PRESBITERIO') };
    mocks.apiFetch.mockImplementation(async (path: string) =>
      path.startsWith('/igrejas')
        ? {
            data: [
              { id: 'ig-1', nome_igreja: 'IPR Alfa', nome_juventude: 'Jovens Alfa' },
            ],
          }
        : { data: [] }
    );

    renderWithProviders(<CelulaFormPage />);
    const opt = await screen.findByRole('option', { name: 'IPR Alfa (Jovens Alfa)' });
    const select = opt.closest('select') as HTMLSelectElement;
    expect(select.required).toBe(true);
    expect(select.value).toBe('');
  });
});
