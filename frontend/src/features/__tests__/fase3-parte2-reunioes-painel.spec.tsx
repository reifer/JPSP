import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CelulaDetailPage } from '../grupos/CelulaDetailPage';
import { CelulaChamadaDrawer } from '../grupos/CelulaChamadaDrawer';
import { formatDateOnlyPtBr } from '../../lib/formatDate';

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

vi.mock('recharts', async () => {
  const actual = await vi.importActual<typeof import('recharts')>('recharts');
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
      <div data-testid="recharts-container">{children}</div>
    ),
  };
});

function renderDetail(id = 'cel-1') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/celulas/${id}`]}>
        <Routes>
          <Route path="/celulas/:id" element={<CelulaDetailPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('Fase 3 — Parte 2: Reuniões, Visitantes e Painel Analítico de Presença', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    mocks.apiFetch.mockReset();
  });

  it('exibe tabela de reuniões, painel Presentes nas últimas reuniões e cria reunião com visitante e valor_total', async () => {
    mocks.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === '/celulas/cel-1') {
        return {
          data: {
            id: 'cel-1',
            codigo: 42,
            igreja_id: 'ig-1',
            celula_origem_id: null,
            nome: 'Connect Jovem',
            dia_semana: 'QUARTA',
            perfil_genero: 'AMBOS',
            status: 'ATIVO',
            membros: [
              {
                id: 'mem-1',
                pessoa_id: 'p-1',
                nome_completo: 'Marcos Líder',
                foto_url: null,
                telefone: null,
                funcao: 'LIDER',
              },
            ],
            celulas_filhas: [],
          },
        };
      }
      if (path === '/celulas/cel-1/reunioes' && (!init || init.method === undefined)) {
        return {
          data: [
            {
              id: 'reu-1',
              data_reuniao: '2026-11-05',
              tema: 'Estudo Anterior',
              valor_total: 20,
              qtd_visitantes: 1,
              total_presentes: 1,
              total_chamados: 1,
              total_geral: 2,
            },
          ],
        };
      }
      if (path.startsWith('/celulas/cel-1/reunioes/metricas')) {
        return {
          data: {
            serie: [
              {
                reuniao_id: 'reu-1',
                data_reuniao: '2026-11-05',
                participantes: 1,
                visitantes: 1,
                total: 2,
              },
            ],
            totais: {
              participantes: 1,
              visitantes: 1,
              total: 2,
            },
          },
        };
      }
      if (path === '/celulas/cel-1/reunioes' && init?.method === 'POST') {
        return { data: { id: 'reu-2' } };
      }
      return { data: [] };
    });

    renderDetail();

    expect(await screen.findByText('Estudo Anterior')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Lançar Frequência/i })).toBeNull();
    expect(screen.getByText('Presentes nas últimas reuniões')).toBeTruthy();
    expect(screen.getByText('PARTICIPANTES')).toBeTruthy();
    expect(screen.getByText('VISITANTES')).toBeTruthy();
    expect(screen.getByText('TOTAL')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Data início métricas'), {
      target: { value: '2026-11-01' },
    });

    await waitFor(() => {
      expect(mocks.apiFetch).toHaveBeenCalledWith(
        '/celulas/cel-1/reunioes/metricas?data_inicio=2026-11-01'
      );
    });

    fireEvent.click(screen.getByRole('button', { name: /Nova reunião/i }));
    expect(screen.getByText('Adicionar Reunião')).toBeTruthy();

    // Na criação, checkboxes iniciam desmarcados (Participantes: 0)
    const checkbox = screen.getByRole('checkbox', { name: /Marcos Líder/i }) as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    expect(screen.getByText(/Lista de presença \(0\/1\)/)).toBeTruthy();
    expect(screen.getByText('Participantes: 0')).toBeTruthy();

    // Tentar salvar sem presença marcada bloqueia e exibe alerta
    fireEvent.click(screen.getByRole('button', { name: 'Salvar Reunião' }));
    expect(screen.getByRole('alert').textContent).toContain('Marque ao menos um participante presente');

    // Ao marcar o checkbox, contabiliza como presente
    fireEvent.click(checkbox);
    expect(checkbox.checked).toBe(true);
    expect(screen.getByText(/Lista de presença \(1\/1\)/)).toBeTruthy();
    expect(screen.getByText('Participantes: 1')).toBeTruthy();

    // Tentar salvar sem preencher avaliação/observações bloqueia
    fireEvent.click(screen.getByRole('button', { name: 'Salvar Reunião' }));
    expect(screen.getByRole('alert').textContent).toContain('Preencha todos os campos de avaliação');

    // Preencher todos os campos de avaliação (0 a 10) e observações
    fireEvent.change(screen.getByLabelText('Recepção *'), { target: { value: 'Boa recepção' } });
    fireEvent.change(screen.getByLabelText('Nota Recepção (0-10) *'), { target: { value: '9' } });
    fireEvent.change(screen.getByLabelText('Quebra-gelo *'), { target: { value: 'Dinâmica' } });
    fireEvent.change(screen.getByLabelText('Nota Quebra-gelo (0-10) *'), { target: { value: '8' } });
    fireEvent.change(screen.getByLabelText('Música *'), { target: { value: 'Louvor' } });
    fireEvent.change(screen.getByLabelText('Nota Música (0-10) *'), { target: { value: '9' } });
    fireEvent.change(screen.getByLabelText('Mensagem *'), { target: { value: 'Palavra' } });
    fireEvent.change(screen.getByLabelText('Nota Mensagem (0-10) *'), { target: { value: '10' } });
    fireEvent.change(screen.getByLabelText('Comunhão *'), { target: { value: 'Lanche' } });
    fireEvent.change(screen.getByLabelText('Nota Comunhão (0-10) *'), { target: { value: '9' } });
    fireEvent.change(screen.getByLabelText('Avaliação do Grupo (0-10) *'), { target: { value: '9' } });
    fireEvent.change(screen.getByLabelText('Avaliação do Líder (0-10) *'), { target: { value: '9' } });
    fireEvent.change(screen.getByLabelText('Nota Geral (0-10) *'), { target: { value: '9' } });
    fireEvent.change(screen.getByLabelText('Observações *'), { target: { value: 'Excelente reunião' } });

    fireEvent.change(screen.getByLabelText('Valor total (R$)'), {
      target: { value: '55.50' },
    });

    fireEvent.click(screen.getByRole('button', { name: /\+ Adicionar visitante/i }));
    fireEvent.change(screen.getByPlaceholderText('Nome do visitante'), {
      target: { value: 'Lucas Visitante' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar Visitante' }));

    fireEvent.click(screen.getByRole('button', { name: 'Salvar Reunião' }));

    await waitFor(() => {
      expect(mocks.apiFetch).toHaveBeenCalledWith(
        '/celulas/cel-1/reunioes',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"valor_total":55.5'),
        })
      );
      expect(mocks.apiFetch).toHaveBeenCalledWith(
        '/celulas/cel-1/reunioes',
        expect.objectContaining({
          method: 'POST',
          body: expect.stringContaining('"presente":true'),
        })
      );
    });
  });

  it('na edição de reunião existente, preserva os membros já marcados como presentes', () => {
    mocks.apiFetch.mockResolvedValue({ data: [] });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <CelulaChamadaDrawer
            celulaId="cel-1"
            membros={[
              {
                id: 'mem-1',
                pessoa_id: 'p-1',
                nome_completo: 'Marcos Líder',
                foto_url: null,
                telefone: null,
                funcao: 'LIDER',
              },
            ]}
            reuniaoInicial={{
              id: 'reu-1',
              data_reuniao: '2026-11-05',
              tema: 'Estudo',
              qtd_visitantes: 0,
              total_presentes: 1,
              total_chamados: 1,
              presencas: [{ pessoa_id: 'p-1', presente: true }],
            }}
            onClose={vi.fn()}
          />
        </MemoryRouter>
      </QueryClientProvider>
    );

    const checkbox = screen.getByLabelText(/Marcos Líder/i) as HTMLInputElement;
    expect(checkbox.checked).toBe(true);
    expect(screen.getByText('Participantes: 1')).toBeTruthy();
  });

  it('formata datas puras e ISO meia-noite UTC sem deslocamento D-1 (Bug 1)', () => {
    expect(formatDateOnlyPtBr('2026-12-19')).toBe('19/12/2026');
    expect(formatDateOnlyPtBr('2026-12-19T00:00:00.000Z')).toBe('19/12/2026');
    expect(formatDateOnlyPtBr('2026-12-26T00:00:00Z')).toBe('26/12/2026');
  });
});
