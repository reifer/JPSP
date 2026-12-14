import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PessoaFormPage } from '../pessoas/PessoaFormPage';
import { PessoaTaxonomiasPage } from '../pessoas/PessoaTaxonomiasPage';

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

describe('Fase 1 — Parte 2: Categorias de Pessoas e Vínculo N:N', () => {
  it('PessoaTaxonomiasPage exibe contagem "Visualizar 3 pessoas" e exige confirmação de desvinculação ao excluir categoria em uso', async () => {
    mocks.apiFetch.mockImplementation(async (path: string) => {
      if (path === '/pessoas/categorias') {
        return {
          data: [
            {
              id: 'cat-1',
              escopo: 'LOCAL',
              nome: 'Louvor',
              descricao: 'Equipe musical',
              total_pessoas: 3,
            },
          ],
        };
      }
      if (path.startsWith('/pessoas/categorias/cat-1?desvincular=true')) {
        return { deleted: true, desvinculados: 3 };
      }
      return { data: [] };
    });

    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <PessoaTaxonomiasPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    const link = await screen.findByRole('link', { name: 'Visualizar 3 pessoas' });
    expect(link.getAttribute('href')).toBe('/pessoas?categoriaIds=cat-1');

    fireEvent.click(screen.getByRole('button', { name: 'Excluir Louvor' }));
    const confirmBtn = screen.getByRole('button', { name: 'Desvincular e Excluir' });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(mocks.apiFetch).toHaveBeenCalledWith('/pessoas/categorias/cat-1?desvincular=true', {
        method: 'DELETE',
      });
    });
  });

  it('PessoaFormPage permite seleção múltipla N:N de categorias', async () => {
    mocks.apiFetch.mockImplementation(async (path: string) => {
      if (path === '/pessoas/categorias') {
        return {
          data: [
            { id: 'cat-1', escopo: 'LOCAL', nome: 'Louvor', descricao: null },
            { id: 'cat-2', escopo: 'LOCAL', nome: 'Intercessão', descricao: null },
          ],
        };
      }
      return { data: [] };
    });

    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <PessoaFormPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    const louvor = (await screen.findByLabelText('Louvor')) as HTMLInputElement;
    const intercessao = (await screen.findByLabelText('Intercessão')) as HTMLInputElement;

    fireEvent.click(louvor);
    fireEvent.click(intercessao);
    expect(louvor.checked).toBe(true);
    expect(intercessao.checked).toBe(true);
  });
});
