import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EstudosPage } from '../ensino/EstudosPage';
import { CelulaChamadaDrawer } from '../grupos/CelulaChamadaDrawer';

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

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Fase 4 — Parte 1: EstudosPage e Vínculo Opcional em CelulaChamadaDrawer', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    mocks.apiFetch.mockReset();
  });

  it('EstudosPage exibe tabela com Resultados: N, paginação 20/50/100/200, seletor de Colunas, ordenação e modal + Adicionar estudo', async () => {
    mocks.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === '/ensino/estudos/categorias') {
        return { data: [{ id: 'cat-1', nome: 'Doutrina', escopo: 'LOCAL' }] };
      }
      if (path.startsWith('/ensino/estudos') && (!init || init.method === undefined)) {
        return {
          data: [
            {
              id: 'est-1',
              codigo: 1,
              escopo: 'LOCAL',
              categoria_id: 'cat-1',
              categoria_nome: 'Doutrina',
              titulo: 'Fundamentos da Fé',
              temporada_serie: 'Temporada 2026',
              data_referencia: '2026-11-01',
              conteudo_html: 'Resumo',
              anexo_url: null,
              created_at: '2026-11-01T10:00:00Z',
            },
          ],
          meta: { page: 1, per_page: 20, total: 1, total_pages: 1 },
        };
      }
      if (path === '/ensino/estudos' && init?.method === 'POST') {
        return { data: { id: 'est-2' } };
      }
      return { data: [] };
    });

    renderWithQuery(<EstudosPage />);

    expect(await screen.findByText('Resultados: 1')).toBeTruthy();
    expect(screen.getByText('Fundamentos da Fé')).toBeTruthy();
    expect(screen.getByText('Temporada 2026')).toBeTruthy();

    // Alterar itens por página para 50
    fireEvent.change(screen.getByLabelText('Itens por página'), { target: { value: '50' } });
    await waitFor(() => {
      expect(mocks.apiFetch).toHaveBeenCalledWith(expect.stringContaining('per_page=50'));
    });

    // Ocultar coluna Temporada/Série
    fireEvent.click(screen.getByRole('button', { name: /Colunas/i }));
    fireEvent.click(screen.getByLabelText('Temporada/Série'));
    expect(screen.queryByText('Temporada 2026')).toBeNull();

    // Ordenar por Nome
    fireEvent.click(screen.getByRole('button', { name: /Nome/i }));
    await waitFor(() => {
      expect(mocks.apiFetch).toHaveBeenCalledWith(expect.stringContaining('sort_by=titulo'));
    });

    // Criar estudo via modal
    fireEvent.click(screen.getByRole('button', { name: /Adicionar estudo/i }));
    fireEvent.change(screen.getByLabelText('Nome / Título *'), {
      target: { value: 'Novo Estudo Teste' },
    });
    fireEvent.change(screen.getByLabelText('Texto bíblico (opcional)'), {
      target: { value: 'Romanos 12:1-2' },
    });
    fireEvent.change(screen.getByLabelText('Adicionar data planejada'), {
      target: { value: '2026-12-10' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar data' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      const postCall = mocks.apiFetch.mock.calls.find(
        (c) => c[0] === '/ensino/estudos' && c[1]?.method === 'POST',
      );
      expect(postCall).toBeTruthy();
      const body = JSON.parse(String(postCall?.[1]?.body ?? '{}'));
      expect(body.titulo).toBe('Novo Estudo Teste');
      expect(body.texto_biblico).toBe('Romanos 12:1-2');
      expect(body.datas_planejadas).toEqual(['2026-12-10']);
    });

    await waitFor(() => {
      expect(mocks.apiFetch).toHaveBeenCalledWith(
        '/ensino/estudos',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"titulo":"Novo Estudo Teste"'),
        })
      );
    });
  });

  it('CelulaChamadaDrawer permite vincular estudo opcional (estudo_id) na reunião', async () => {
    mocks.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path.startsWith('/ensino/estudos')) {
        return {
          data: [{ id: 'est-10', titulo: 'Estudo de Romanos' }],
        };
      }
      if (path === '/celulas/cel-1/reunioes' && init?.method === 'POST') {
        return { data: { id: 'reu-1' } };
      }
      return { data: [] };
    });

    renderWithQuery(
      <CelulaChamadaDrawer
        celulaId="cel-1"
        membros={[
          {
            id: 'mem-1',
            pessoa_id: 'p-1',
            nome_completo: 'Marcos Líder',
            telefone: null,
            funcao: 'LIDER',
          },
        ]}
        onClose={vi.fn()}
      />
    );

    const opt = await screen.findByRole('option', { name: 'Estudo de Romanos' });
    const select = opt.closest('select') as HTMLSelectElement;
    fireEvent.change(select, { target: { value: 'est-10' } });

    fireEvent.click(screen.getByRole('checkbox', { name: /Marcos Líder/i }));
    const recepcaoInput = screen.getByLabelText('Recepção *') as HTMLInputElement;
    expect(recepcaoInput.maxLength).toBe(2000);
    fireEvent.change(recepcaoInput, { target: { value: 'Ok' } });
    fireEvent.change(screen.getByLabelText('Nota Recepção (0-10) *'), { target: { value: '9' } });
    fireEvent.change(screen.getByLabelText('Quebra-gelo *'), { target: { value: 'Ok' } });
    fireEvent.change(screen.getByLabelText('Nota Quebra-gelo (0-10) *'), { target: { value: '9' } });
    fireEvent.change(screen.getByLabelText('Música *'), { target: { value: 'Ok' } });
    fireEvent.change(screen.getByLabelText('Nota Música (0-10) *'), { target: { value: '9' } });
    fireEvent.change(screen.getByLabelText('Mensagem *'), { target: { value: 'Ok' } });
    fireEvent.change(screen.getByLabelText('Nota Mensagem (0-10) *'), { target: { value: '9' } });
    fireEvent.change(screen.getByLabelText('Comunhão *'), { target: { value: 'Ok' } });
    fireEvent.change(screen.getByLabelText('Nota Comunhão (0-10) *'), { target: { value: '9' } });
    fireEvent.change(screen.getByLabelText('Avaliação do Grupo (0-10) *'), { target: { value: '9' } });
    fireEvent.change(screen.getByLabelText('Avaliação do Líder (0-10) *'), { target: { value: '9' } });
    fireEvent.change(screen.getByLabelText('Nota Geral (0-10) *'), { target: { value: '9' } });
    fireEvent.change(screen.getByLabelText('Observações *'), { target: { value: 'Ok' } });

    fireEvent.click(screen.getByRole('button', { name: 'Salvar Reunião' }));

    await waitFor(() => {
      expect(mocks.apiFetch).toHaveBeenCalledWith(
        '/celulas/cel-1/reunioes',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"estudo_id":"est-10"'),
        })
      );
    });
  });

  it('inclui data pendente digitada no input e mantém gerar_reunioes ativo na edição com planejamento', async () => {
    mocks.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === '/ensino/estudos/categorias') {
        return { data: [{ id: 'cat-1', nome: 'Doutrina', escopo: 'LOCAL' }] };
      }
      if (path.startsWith('/celulas')) {
        return { data: [{ id: 'cel-1', nome: 'Amplie I' }] };
      }
      if (path.startsWith('/ensino/estudos') && (!init || init.method === undefined)) {
        return {
          data: [
            {
              id: 'est-1',
              codigo: 1,
              escopo: 'LOCAL',
              categoria_id: 'cat-1',
              categoria_nome: 'Doutrina',
              titulo: 'Estudo Planejado',
              temporada_serie: null,
              data_referencia: '2026-12-15',
              datas_planejadas: ['2026-12-19'],
              grupo_ids: ['cel-1'],
              grupos: [{ id: 'cel-1', nome: 'Amplie I' }],
              conteudo_html: null,
              anexo_url: null,
              created_at: '2026-12-15T10:00:00Z',
            },
          ],
          meta: { page: 1, per_page: 20, total: 1, total_pages: 1 },
        };
      }
      if (path === '/ensino/estudos/est-1' && init?.method === 'PATCH') {
        return { data: { id: 'est-1', reunioes_preparadas: 1 } };
      }
      return { data: [] };
    });

    renderWithQuery(<EstudosPage />);

    expect(await screen.findByText('Estudo Planejado')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Editar Estudo Planejado/i }));

    // Checkbox de preparar reuniões deve iniciar marcado ao editar estudo com datas + grupos
    const gerarCheckbox = (await screen.findByLabelText(
      /Preparar reuniões automaticamente/i
    )) as HTMLInputElement;
    expect(gerarCheckbox.checked).toBe(true);

    // Digitar nova data sem clicar em "Adicionar data" e salvar direto
    fireEvent.change(screen.getByLabelText('Adicionar data planejada'), {
      target: { value: '2026-12-26' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      const patchCall = mocks.apiFetch.mock.calls.find(
        (c) => c[0] === '/ensino/estudos/est-1' && c[1]?.method === 'PATCH'
      );
      expect(patchCall).toBeTruthy();
      const body = JSON.parse(String(patchCall?.[1]?.body ?? '{}'));
      expect(body.datas_planejadas).toEqual(['2026-12-19', '2026-12-26']);
      expect(body.gerar_reunioes).toBe(true);
    });
  });
});
