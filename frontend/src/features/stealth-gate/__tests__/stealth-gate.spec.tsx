import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TenantThemeProvider } from '../../../contexts/TenantThemeContext';
import { StealthGateWrapper } from '../StealthGateWrapper';

const mocks = vi.hoisted(() => ({
  login: vi.fn(),
  authState: {
    isAuthenticated: false,
    isLoading: false,
    mustChangePassword: false,
    contextoAtivo: null as {
      modo: 'PRESBITERIO' | 'LOCAL';
      papel_codigo: string;
      igreja_id: string | null;
      nome_juventude: string;
      nome_igreja: string | null;
      cor_primaria: string;
      logo_url: string | null;
    } | null,
    presbiterio: null as { nome_ministerio?: string | null; logo_url?: string | null; sigla?: string } | null,
    celulasLideradas: [] as Array<{ id: string; nome: string; igreja_id: string }>,
  },
}));

vi.mock('../../../contexts/AuthContext', () => ({
  useAuth: () => ({
    ...mocks.authState,
    login: mocks.login,
  }),
}));

function renderGate(initialEntries: string[]) {
  return render(
    <MemoryRouter initialEntries={initialEntries}>
      <TenantThemeProvider>
        <StealthGateWrapper>
          <Routes>
            <Route path="/" element={<div>Dashboard Interno</div>} />
            <Route path="/login" element={<div>Login Oficial</div>} />
            <Route path="/esqueci-minha-senha" element={<div>Recuperar Senha</div>} />
            <Route path="/cadastro/:slug" element={<div>Autocadastro Público</div>} />
            <Route path="/pessoas" element={<div>Módulo Pessoas</div>} />
            <Route path="/alterar-senha-obrigatoria" element={<div>Troca Obrigatória</div>} />
          </Routes>
        </StealthGateWrapper>
      </TenantThemeProvider>
    </MemoryRouter>
  );
}

describe('StealthGate (DEV / HOM)', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_STEALTH_GATE_ENABLED', 'true');
    mocks.login.mockReset();
    mocks.authState.isAuthenticated = false;
    mocks.authState.isLoading = false;
    mocks.authState.mustChangePassword = false;
    mocks.authState.contextoAtivo = null;
    mocks.authState.presbiterio = null;
    mocks.authState.celulasLideradas = [];
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
  });

  it('bloqueia qualquer rota não autenticada sem vazar o nome oficial do sistema', () => {
    for (const route of ['/', '/pessoas', '/cadastro/teste', '/esqueci-minha-senha']) {
      const { unmount } = renderGate([route]);
      expect(screen.getByAltText('Lighthouse')).toBeTruthy();
      expect(screen.getByText('Sistema Lighthouse sendo construído. Aguardem!')).toBeTruthy();
      expect(screen.queryByText(/Sistema Jovens PSP/i)).toBeNull();
      expect(screen.queryByText(/Lighthouse Sistema de Gestão Ministerial/i)).toBeNull();
      expect(screen.queryByText(/Esqueci minha senha/i)).toBeNull();
      expect(screen.queryByText('Módulo Pessoas')).toBeNull();
      expect(screen.queryByText('Autocadastro Público')).toBeNull();
      expect(document.title).toBe('Lighthouse');
      unmount();
    }
  });

  it('exibe erro genérico quando o login falha', async () => {
    mocks.login.mockRejectedValueOnce(new Error('Usuário inativo no banco'));
    renderGate(['/']);

    fireEvent.change(screen.getByLabelText('E-mail'), {
      target: { value: 'alguem@igreja.com' },
    });
    fireEvent.change(screen.getByLabelText('Senha'), {
      target: { value: 'senha-errada' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));

    expect(
      await screen.findByText('Credenciais inválidas ou acesso não autorizado.')
    ).toBeTruthy();
    expect(screen.queryByText(/Usuário inativo/i)).toBeNull();
  });

  it('chama useAuth().login com credenciais e libera rotas e tema após autenticação', async () => {
    mocks.login.mockResolvedValueOnce(undefined);
    const { rerender } = renderGate(['/login']);

    fireEvent.change(screen.getByLabelText('E-mail'), {
      target: { value: '  admin@igreja.com  ' },
    });
    fireEvent.change(screen.getByLabelText('Senha'), {
      target: { value: 'SenhaForte123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));

    await waitFor(() => {
      expect(mocks.login).toHaveBeenCalledWith('admin@igreja.com', 'SenhaForte123!');
    });

    mocks.authState.isAuthenticated = true;
    mocks.authState.contextoAtivo = {
      modo: 'LOCAL',
      papel_codigo: 'ADMIN_LOCAL',
      igreja_id: 'ig-1',
      nome_juventude: 'GAAJ',
      nome_igreja: 'IPR São Miguel',
      cor_primaria: '#1E3A8A',
      logo_url: null,
    };

    rerender(
      <MemoryRouter initialEntries={['/login']}>
        <TenantThemeProvider>
          <StealthGateWrapper>
            <Routes>
              <Route path="/" element={<div>Dashboard Interno</div>} />
              <Route path="/login" element={<div>Login Oficial</div>} />
            </Routes>
          </StealthGateWrapper>
        </TenantThemeProvider>
      </MemoryRouter>
    );

    expect(screen.getByText('Dashboard Interno')).toBeTruthy();
    expect(document.title).toBe('Sistema de Jovens GAAJ');
  });

  it('redireciona usuário autenticado com mustChangePassword para /alterar-senha-obrigatoria', () => {
    mocks.authState.isAuthenticated = true;
    mocks.authState.mustChangePassword = true;
    renderGate(['/']);

    expect(screen.getByText('Troca Obrigatória')).toBeTruthy();
  });

  it('quando flag está desativada (false), não bloqueia as rotas normais', () => {
    vi.stubEnv('VITE_STEALTH_GATE_ENABLED', 'false');
    renderGate(['/login']);

    expect(screen.getByText('Login Oficial')).toBeTruthy();
    expect(screen.queryByText('Sistema Lighthouse sendo construído. Aguardem!')).toBeNull();
  });
});
