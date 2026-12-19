import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { LoginPage } from '../auth/LoginPage';
import { PrimeiroAcessoPage } from '../auth/PrimeiroAcessoPage';
import { ForceChangePasswordPage } from '../auth/ForceChangePasswordPage';

const mockApiFetch = vi.fn();
let mockUsuario: { primeiro_acesso_concluido?: boolean } | null = null;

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
      usuario: mockUsuario,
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

function renderWithProviders(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Primeiro Acesso - Frontend', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    mockUsuario = null;
  });

  afterEach(() => {
    cleanup();
  });

  it('LoginPage exibe CTA de Primeiro acesso quando manifest indica pendência e aparelho não concluiu', async () => {
    mockApiFetch.mockResolvedValue({
      logo_url: null,
      name: 'Lighthouse',
      has_pending_first_access: true,
    });

    renderWithProviders(<LoginPage />);

    expect(
      await screen.findByRole('link', { name: /Primeiro acesso\? Receber senha inicial/i })
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Esqueci minha senha' })).toBeTruthy();
  });

  it('LoginPage oculta CTA quando has_pending_first_access é false ou flag local está gravada', async () => {
    mockApiFetch.mockResolvedValue({
      logo_url: null,
      name: 'Lighthouse',
      has_pending_first_access: false,
    });

    renderWithProviders(<LoginPage />);
    await waitFor(() => expect(mockApiFetch).toHaveBeenCalledWith('/public/manifest'));
    expect(screen.queryByRole('link', { name: /Primeiro acesso/i })).toBeNull();
    expect(screen.getByRole('link', { name: 'Esqueci minha senha' })).toBeTruthy();

    cleanup();

    window.localStorage.setItem('lighthouse_first_access_done', '1');
    mockApiFetch.mockResolvedValue({
      logo_url: null,
      name: 'Lighthouse',
      has_pending_first_access: true,
    });

    renderWithProviders(<LoginPage />);
    await waitFor(() => expect(mockApiFetch).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('link', { name: /Primeiro acesso/i })).toBeNull();
  });

  it('PrimeiroAcessoPage envia POST /auth/first-access e exibe feedback genérico', async () => {
    mockApiFetch.mockResolvedValue({
      success: true,
      message: 'Se o seu e-mail estiver elegível para o primeiro acesso, você receberá as instruções.',
    });

    renderWithProviders(<PrimeiroAcessoPage />);

    fireEvent.change(screen.getByLabelText('E-mail cadastrado'), {
      target: { value: 'novo@igreja.org.br' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Receber senha inicial' }));

    await waitFor(() => {
      expect(mockApiFetch).toHaveBeenCalledWith(
        '/auth/first-access',
        expect.objectContaining({ method: 'POST', body: JSON.stringify({ email: 'novo@igreja.org.br' }) }),
        false
      );
    });

    expect(
      await screen.findByText(/Se o seu e-mail estiver elegível para o primeiro acesso/i)
    ).toBeTruthy();
    expect(screen.getByRole('link', { name: /Esqueci minha senha/i })).toBeTruthy();
  });

  it('ForceChangePasswordPage exibe copy contextual para primeiro acesso vs recuperação', () => {
    mockUsuario = { primeiro_acesso_concluido: false };
    renderWithProviders(<ForceChangePasswordPage />);
    expect(screen.getByText('Concluir Primeiro Acesso')).toBeTruthy();
    expect(screen.getByLabelText('Senha inicial (temporária)')).toBeTruthy();

    cleanup();

    mockUsuario = { primeiro_acesso_concluido: true };
    renderWithProviders(<ForceChangePasswordPage />);
    expect(screen.getByText('Troca Obrigatória de Senha')).toBeTruthy();
    expect(screen.getByLabelText('Senha atual / provisória')).toBeTruthy();
  });
});
