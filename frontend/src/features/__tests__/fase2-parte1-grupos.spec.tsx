import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CelulaCategoriasPage } from '../grupos/CelulaCategoriasPage';
import { CelulaFormPage } from '../grupos/CelulaFormPage';

const mocks = vi.hoisted(() => ({
  auth: {
    contextoAtivo: {
      modo: 'LOCAL',
      papel_codigo: 'ADMIN_LOCAL',
      papel_nome: 'Admin Local',
      presbiterio_id: null,
      igreja_id: 'igreja-a',
      igreja_slug: 'igreja-a',
      nome_juventude: 'Juventude Local A',
      logo_url: null,
      cor_primaria: '#1E3A8A',
      celula_id: null,
      celula_nome: null,
    },
  },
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

afterEach(() => {
  cleanup();
  mocks.apiFetch.mockReset();
});

describe('Fase 2 — Parte 1: CelulaFormPage (fallback de capa + categorias) e CelulaCategoriasPage', () => {
  it('CelulaFormPage exibe fallback padrão de capa e permite selecionar múltiplas categorias', async () => {
    mocks.apiFetch.mockImplementation(async (path: string) => {
      if (path === '/celula-categorias') {
        return {
          data: [
            { id: 'cat-1', nome: 'Jovens', is_sistema: true, total_celulas: 2 },
            { id: 'cat-2', nome: 'Universitários', is_sistema: false, total_celulas: 1 },
          ],
        };
      }
      return { data: [] };
    });

    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <CelulaFormPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(screen.getByLabelText('Capa padrão de Novo Grupo')).toBeTruthy();

    const jovens = (await screen.findByLabelText('Jovens')) as HTMLInputElement;
    const univ = (await screen.findByLabelText('Universitários')) as HTMLInputElement;
    fireEvent.click(jovens);
    fireEvent.click(univ);
    expect(jovens.checked).toBe(true);
    expect(univ.checked).toBe(true);
  });

  it('CelulaCategoriasPage exige confirmação "Desvincular e Excluir" quando há grupos vinculados', async () => {
    mocks.apiFetch.mockImplementation(async (path: string) => {
      if (path === '/celula-categorias') {
        return {
          data: [
            {
              id: 'cat-custom',
              nome: 'Universitários',
              descricao: 'Campus',
              is_sistema: false,
              total_celulas: 2,
            },
          ],
        };
      }
      if (path.startsWith('/celula-categorias/cat-custom?desvincular=true')) {
        return { deleted: true, desvinculados: 2 };
      }
      return { data: [] };
    });

    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <CelulaCategoriasPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    await screen.findByText('Universitários');
    fireEvent.click(screen.getByRole('button', { name: 'Excluir Universitários' }));

    const confirmBtn = screen.getByRole('button', { name: 'Desvincular e Excluir' });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(mocks.apiFetch).toHaveBeenCalledWith(
        '/celula-categorias/cat-custom?desvincular=true',
        { method: 'DELETE' }
      );
    });
  });
});
