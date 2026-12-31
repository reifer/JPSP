import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LoginPage } from '../auth/LoginPage';
import { ResetPasswordPage } from '../auth/ResetPasswordPage';
import { AutocadastroPublicoPage } from '../pessoas/AutocadastroPublicoPage';

const mockApiFetch = vi.fn();

vi.mock('../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api-client')>();
  return {
    ...actual,
    apiFetch: (...args: unknown[]) => mockApiFetch(...args),
  };
});

vi.mock('../../contexts/AuthContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../contexts/AuthContext')>();
  return {
    ...actual,
    useAuth: () => ({
      usuario: null,
      login: vi.fn(),
      loginWithBiometria: vi.fn(),
      markPasswordChanged: vi.fn(),
      logout: vi.fn(),
    }),
  };
});

vi.mock('../../lib/webauthn', () => ({
  formatWebAuthnError: (e: unknown) => String(e),
  getBiometriaLocal: () => null,
  isModoBiometriaDevFrontend: () => false,
  isWebAuthnSuportado: () => false,
}));

function renderWithQuery(ui: React.ReactElement, initialEntries = ['/']) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('PR-07 — Auth e Autocadastro Público (UI)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('LoginPage exibe /primeiro-acesso estaticamente sem depender de has_pending_first_access', async () => {
    mockApiFetch.mockResolvedValue({ name: 'Lighthouse', logo_url: null });
    renderWithQuery(<LoginPage />, ['/login']);

    const link = await screen.findByRole('link', {
      name: /Primeiro acesso\? Receber instruções/i,
    });
    expect(link.getAttribute('href')).toBe('/primeiro-acesso');
  });

  it('AutocadastroPublicoPage trava duplo envio enquanto o POST está em andamento', async () => {
    let resolvePost!: () => void;
    mockApiFetch.mockImplementation((path: string) => {
      if (String(path).includes('/branding')) {
        return Promise.resolve({
          data: {
            slug: 'igreja-01',
            nome_igreja: 'IPR São Miguel',
            nome_juventude: 'GAAJ',
            cor_primaria: '#1E3A8A',
            logo_url: null,
            presbiterio_nome: 'Lighthouse Sistema de Gestão Ministerial',
          },
        });
      }
      return new Promise((resolve) => {
        resolvePost = () => resolve({ data: { id: 'p-1', status: 'PENDENTE_REVISAO' } });
      });
    });

    renderWithQuery(
      <Routes>
        <Route path="/cadastro/:slug" element={<AutocadastroPublicoPage />} />
      </Routes>,
      ['/cadastro/igreja-01']
    );

    fireEvent.change(screen.getByPlaceholderText('Nome completo'), {
      target: { value: 'João Visitante' },
    });
    fireEvent.click(screen.getByRole('checkbox'));

    const btn = screen.getByRole('button', { name: 'Enviar Cadastro' }) as HTMLButtonElement;
    fireEvent.click(btn);
    fireEvent.click(btn);

    await waitFor(() => {
      expect(btn.disabled).toBe(true);
      expect(btn.textContent).toBe('Enviando...');
      const postCalls = mockApiFetch.mock.calls.filter((c) =>
        String(c[0]).includes('/autocadastro')
      );
      expect(postCalls).toHaveLength(1);
    });

    resolvePost();

    expect(
      await screen.findByText(/Cadastro enviado! Nossa liderança irá revisar/i)
    ).toBeTruthy();
  });

  it('ResetPasswordPage valida confirmação e envia POST /auth/reset-password com token da URL', async () => {
    mockApiFetch.mockResolvedValue({
      success: true,
      message: 'Sua senha foi definida com sucesso. Você já pode entrar no sistema.',
    });

    renderWithQuery(
      <Routes>
        <Route path="/redefinir-senha" element={<ResetPasswordPage />} />
      </Routes>,
      ['/redefinir-senha?token=token-valido-1234567890&modo=primeiro-acesso']
    );

    expect(screen.getByText('Definir Senha de Primeiro Acesso')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Nova senha (mínimo 8 caracteres)'), {
      target: { value: 'NovaSenha@2026' },
    });
    fireEvent.change(screen.getByLabelText('Confirmar nova senha'), {
      target: { value: 'Divergente@2026' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar nova senha' }));

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(mockApiFetch).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Confirmar nova senha'), {
      target: { value: 'NovaSenha@2026' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar nova senha' }));

    await waitFor(() => {
      expect(mockApiFetch).toHaveBeenCalledWith(
        '/auth/reset-password',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            token: 'token-valido-1234567890',
            newPassword: 'NovaSenha@2026',
            confirmNewPassword: 'NovaSenha@2026',
          }),
        }),
        false
      );
    });
  });
});
