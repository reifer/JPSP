import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CelulasListPage } from '../grupos/CelulasListPage';

const mocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  auth: {
    contextoAtivo: {
      papel_codigo: 'ADMIN_LOCAL',
      modo: 'LOCAL',
      igreja_id: 'ig-1',
    },
  },
}));

vi.mock('../../lib/api-client', async () => {
  const actual = await vi.importActual<typeof import('../../lib/api-client')>('../../lib/api-client');
  return {
    ...actual,
    apiFetch: mocks.apiFetch,
  };
});

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => mocks.auth,
}));

function renderPage() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <CelulasListPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Fase 2 — Parte 2: CelulasListPage (Cards com Imagem + Filtros Combinados)', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    mocks.apiFetch.mockReset();
  });

  it('exibe skeleton loading durante o carregamento inicial', () => {
    mocks.apiFetch.mockImplementation(() => new Promise(() => {}));
    renderPage();

    expect(screen.getByRole('status', { name: 'Carregando grupos' })).toBeTruthy();
    expect(screen.getByText('Carregando grupos...')).toBeTruthy();
  });

  it('renderiza cards com GroupCoverImage (imagem e fallback), badges de categoria, perfil, líderes e Resultados: 2', async () => {
    mocks.apiFetch.mockImplementation(async (path: string) => {
      if (path === '/celula-categorias') {
        return { data: [{ id: 'cat-1', nome: 'Jovens', is_sistema: false, total_celulas: 1 }] };
      }
      if (path.startsWith('/celulas?')) {
        return {
          data: [
            {
              id: 'cel-1',
              codigo: 10,
              igreja_id: 'ig-1',
              nome: 'Connect Alpha',
              capa_url: '/uploads/grupos/alpha.png',
              avatar_url: null,
              dia_semana: 'TERCA',
              horario: '19:30:00',
              turno: 'NOITE',
              perfil_genero: 'MASCULINO',
              bairro: 'Centro',
              status: 'ATIVO',
              total_membros: 12,
              categorias: [{ id: 'cat-1', nome: 'Jovens' }],
              lideres: [{ pessoa_id: 'p-1', nome_completo: 'Lucas Silva', foto_url: null }],
            },
            {
              id: 'cel-2',
              codigo: 11,
              igreja_id: 'ig-1',
              nome: 'Connect Beta',
              capa_url: null,
              avatar_url: null,
              dia_semana: 'SABADO',
              horario: '15:00:00',
              turno: 'TARDE',
              perfil_genero: 'FEMININO',
              bairro: 'Vila Nova',
              status: 'ATIVO',
              total_membros: 8,
              categorias: [],
              lideres: [],
            },
          ],
          meta: { total: 2, page: 1, total_pages: 1 },
        };
      }
      return { data: [] };
    });

    renderPage();

    expect(await screen.findByText('Resultados: 2')).toBeTruthy();
    expect(screen.getByAltText('Capa do grupo Connect Alpha')).toBeTruthy();
    expect(screen.getByLabelText('Capa padrão de Connect Beta')).toBeTruthy();
    expect(screen.getByText('#10')).toBeTruthy();
    expect(screen.getByText('12 membros')).toBeTruthy();
    expect(screen.getByText('Lucas')).toBeTruthy();
    expect(screen.getByText('Sem líder definido')).toBeTruthy();
  });

  it('aplica filtros combinados na barra lateral e limpa todos via Limpar filtros', async () => {
    mocks.apiFetch.mockImplementation(async (path: string) => {
      if (path === '/celula-categorias') {
        return { data: [{ id: 'cat-1', nome: 'Adolescentes', is_sistema: false, total_celulas: 1 }] };
      }
      if (path.startsWith('/celulas?')) {
        return { data: [], meta: { total: 0, page: 1, total_pages: 1 } };
      }
      return { data: [] };
    });

    renderPage();

    await screen.findAllByText('Resultados: 0');
    const cta = screen.getByRole('link', { name: /Adicionar grupo/i });
    expect(cta.getAttribute('href')).toBe('/celulas/nova');

    fireEvent.change(screen.getByLabelText('Pesquisar'), { target: { value: 'Alpha' } });
    fireEvent.click(screen.getByLabelText('Adolescentes'));
    fireEvent.click(screen.getByLabelText('Masculino'));
    fireEvent.click(screen.getByLabelText('Quarta'));
    fireEvent.click(screen.getByLabelText('Noite'));
    fireEvent.change(screen.getByLabelText('Horário específico'), { target: { value: '19:30' } });

    await waitFor(() => {
      const celulasCalls = mocks.apiFetch.mock.calls
        .map((call) => String(call[0]))
        .filter((p) => p.startsWith('/celulas?'));
      const lastCall = celulasCalls[celulasCalls.length - 1] ?? '';
      expect(lastCall).toContain('q=Alpha');
      expect(lastCall).toContain('categoria_ids=cat-1');
      expect(lastCall).toContain('perfil_genero=MASCULINO');
      expect(lastCall).toContain('dia_semana=QUARTA');
      expect(lastCall).toContain('turno=NOITE');
      expect(lastCall).toContain('horario=19%3A30');
    });

    const clearButtons = screen.getAllByRole('button', { name: 'Limpar filtros' });
    fireEvent.click(clearButtons[0]!);

    await waitFor(() => {
      expect((screen.getByLabelText('Pesquisar') as HTMLInputElement).value).toBe('');
      expect((screen.getByLabelText('Horário específico') as HTMLInputElement).value).toBe('');
    });
  });
});
