import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CelulaDetailPage } from '../grupos/CelulaDetailPage';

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

describe('Fase 3 — Parte 1: CelulaDetailPage (3 colunas, liderança dinâmica, endereço limpo e anotações)', () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    mocks.apiFetch.mockReset();
  });

  it('renderiza bloco superior em 3 colunas, busca de membros, endereço parcial sem vírgula solta, origem/filhos e salva anotações', async () => {
    mocks.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === '/celulas/cel-1' && (!init || init.method === undefined)) {
        return {
          data: {
            id: 'cel-1',
            codigo: 42,
            igreja_id: 'ig-1',
            celula_origem_id: 'cel-0',
            celula_origem_nome: 'Grupo Origem',
            nome: 'Connect Jovem',
            descricao: 'Grupo de estudos semanais',
            capa_url: null,
            avatar_url: null,
            data_abertura: null,
            dia_semana: 'QUARTA',
            horario: '19:30:00',
            turno: 'NOITE',
            perfil_genero: 'AMBOS',
            endereco: null,
            numero: null,
            bairro: null,
            cidade: 'São Paulo',
            estado: null,
            latitude: null,
            longitude: null,
            anotacoes: 'Observação inicial',
            ultima_reuniao_em: null,
            status: 'ATIVO',
            categorias: [{ id: 'cat-1', nome: 'Jovens' }],
            lideres: [
              {
                id: 'mem-1',
                pessoa_id: 'p-1',
                nome_completo: 'Marcos Líder',
                foto_url: null,
                funcao: 'LIDER',
              },
            ],
            membros: [
              {
                id: 'mem-1',
                codigo: 1,
                pessoa_id: 'p-1',
                nome_completo: 'Marcos Líder',
                foto_url: null,
                telefone: '11999990000',
                funcao: 'LIDER',
              },
              {
                id: 'mem-2',
                codigo: 2,
                pessoa_id: 'p-2',
                nome_completo: 'Ana Participante',
                foto_url: null,
                telefone: '11988887777',
                funcao: 'MEMBRO',
              },
            ],
            celulas_filhas: [{ id: 'cel-2', nome: 'Connect Filha', status: 'ATIVO' }],
          },
        };
      }
      if (path === '/celulas/cel-1/reunioes') {
        return { data: [] };
      }
      if (path === '/celulas/cel-1' && init?.method === 'PATCH') {
        return { data: { id: 'cel-1', anotacoes: 'Anotação atualizada' } };
      }
      return { data: [] };
    });

    renderDetail();

    expect(await screen.findByRole('heading', { name: 'Connect Jovem' })).toBeTruthy();
    expect(screen.getByText('#42')).toBeTruthy();
    expect(screen.getByLabelText('Capa padrão de Connect Jovem')).toBeTruthy();

    // Endereço parcial sem vírgula solta (", São Paulo" não deve existir)
    expect(screen.queryByText(/,\s*São Paulo/)).toBeNull();
    expect(screen.getAllByText('São Paulo').length).toBeGreaterThanOrEqual(1);

    // Origem e filhos clicáveis
    expect(screen.getByRole('link', { name: 'Grupo Origem' }).getAttribute('href')).toBe('/celulas/cel-0');
    expect(screen.getByRole('link', { name: /Connect Filha/i }).getAttribute('href')).toBe('/celulas/cel-2');

    // Busca rápida na lista de Pessoas
    fireEvent.change(screen.getByPlaceholderText('Filtrar participantes...'), {
      target: { value: 'Ana' },
    });
    expect(screen.getByText('Ana Participante')).toBeTruthy();

    // Salvamento dedicado de Anotações do grupo
    const textarea = screen.getByPlaceholderText('Registre observações internas sobre este grupo...');
    fireEvent.change(textarea, { target: { value: 'Anotação atualizada' } });
    fireEvent.click(screen.getByRole('button', { name: /Salvar anotações/i }));

    await waitFor(() => {
      expect(mocks.apiFetch).toHaveBeenCalledWith(
        '/celulas/cel-1',
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ anotacoes: 'Anotação atualizada' }),
        })
      );
    });
  });
});
