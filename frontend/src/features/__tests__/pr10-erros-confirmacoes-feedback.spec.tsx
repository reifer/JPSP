import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BiometriaButton } from '../../components/layout/BiometriaButton';
import { ApiError, apiFetch, setAuthHeadersState } from '../../lib/api-client';
import { DashboardIgrejaPage } from '../dashboard/DashboardIgrejaPage';
import { IgrejasAdminPage } from '../core/IgrejasAdminPage';
import { DesignacoesPanel } from '../core/DesignacoesPanel';
import { TransacoesPage } from '../financeiro/TransacoesPage';
import { CategoriasPage } from '../financeiro/CadastrosFinanceirosPages';
import { PessoasListPage } from '../pessoas/PessoasListPage';
import { PessoaFormPage } from '../pessoas/PessoaFormPage';
import { CelulaChamadaDrawer } from '../grupos/CelulaChamadaDrawer';

const mocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  getIgreja: vi.fn(),
  listTransacoes: vi.fn(),
  deleteTransacao: vi.fn(),
  listContas: vi.fn(),
  listCategorias: vi.fn(),
  deleteCategoria: vi.fn(),
  listPessoas: vi.fn(),
  batchPessoas: vi.fn(),
  updateStatusPessoa: vi.fn(),
  createPessoa: vi.fn(),
  contextoAtivo: {
    modo: 'PRESBITERIO' as 'PRESBITERIO' | 'LOCAL',
    igreja_id: 'ig-1' as string | null,
    igreja_slug: 'vila-nova',
    nome_igreja: 'IPR Vila Nova',
    nome_juventude: 'GAAJ',
    cor_primaria: '#1E3A8A',
    papel_codigo: 'ADMIN_GLOBAL',
    designacoes: [] as string[],
    celula_id: null as string | null,
  },
}));

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    usuario: {
      id: 'u-1',
      pessoa_id: 'p-admin',
      email_login: 'admin@jpsp.org.br',
      biometria_habilitada: false,
    },
    contextoAtivo: mocks.contextoAtivo,
    celulasLideradas: [],
    updatePresbiterioBrandingState: vi.fn(),
    refreshSession: vi.fn(),
    setBiometriaHabilitadaState: vi.fn(),
  }),
  useOptionalAuth: () => ({
    usuario: {
      id: 'u-1',
      pessoa_id: 'p-admin',
      email_login: 'admin@jpsp.org.br',
      biometria_habilitada: false,
    },
    contextoAtivo: mocks.contextoAtivo,
    celulasLideradas: [],
  }),
}));

vi.mock('../../lib/api-client', async () => {
  const actual = await vi.importActual<typeof import('../../lib/api-client')>(
    '../../lib/api-client'
  );
  return {
    ...actual,
    apiFetch: mocks.apiFetch,
    uploadImagem: vi.fn(),
  };
});

vi.mock('../dashboard/dashboardApi', () => ({
  dashboardApi: {
    getIgreja: mocks.getIgreja,
  },
}));

vi.mock('../financeiro/financeiroApi', () => ({
  financeiroApi: {
    listTransacoes: mocks.listTransacoes,
    deleteTransacao: mocks.deleteTransacao,
    listContas: mocks.listContas,
    listCategorias: mocks.listCategorias,
    deleteCategoria: mocks.deleteCategoria,
    createTransacao: vi.fn(),
    createTransferencia: vi.fn(),
    batchStatus: vi.fn(),
    updateTransacao: vi.fn(),
    importarTransacoes: vi.fn(),
    createCategoria: vi.fn(),
  },
}));

vi.mock('../pessoas/pessoasApi', async () => {
  const actual = await vi.importActual<typeof import('../pessoas/pessoasApi')>(
    '../pessoas/pessoasApi'
  );
  return {
    ...actual,
    listPessoas: mocks.listPessoas,
    batchPessoas: mocks.batchPessoas,
    updateStatusPessoa: mocks.updateStatusPessoa,
    createPessoa: mocks.createPessoa,
  };
});

function renderWithQuery(ui: React.ReactElement, initialEntry = '/') {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialEntry]}>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('PR-10 [P1] — ApiError, isError/retry, ConfirmDeleteModal e posicionamento de alertas', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.contextoAtivo.papel_codigo = 'ADMIN_GLOBAL';
    mocks.contextoAtivo.modo = 'PRESBITERIO';
    mocks.contextoAtivo.igreja_id = 'ig-1';
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
    setAuthHeadersState({ accessToken: null, modo: 'LOCAL', igrejaId: null });
  });

  it('FE-09: apiFetch real trata 204 No Content e extrai code/message em ApiError (incluindo 429 legado e padronizado)', async () => {
    const actual = await vi.importActual<typeof import('../../lib/api-client')>(
      '../../lib/api-client'
    );

    globalThis.fetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 204,
      headers: new Headers(),
      json: async () => {
        throw new SyntaxError('Unexpected end of JSON input');
      },
    }) as unknown as typeof fetch;

    const noContent = await actual.apiFetch('/financeiro/contas/abc', { method: 'DELETE' });
    expect(noContent).toBeUndefined();

    // Envelope 429 legado ({ error: { code, message } })
    globalThis.fetch = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 429,
      statusText: 'Too Many Requests',
      headers: new Headers(),
      json: async () => ({
        success: false,
        error: { code: 'RATE_LIMIT_EXCEEDED', message: 'Aguarde antes de tentar novamente.' },
      }),
    }) as unknown as typeof fetch;

    await expect(actual.apiFetch('/auth/forgot-password', { method: 'POST' })).rejects.toMatchObject({
      name: 'ApiError',
      status: 429,
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Aguarde antes de tentar novamente.',
    });

    // Envelope padronizado ({ error: 'RATE_LIMIT_EXCEEDED', message: '...' })
    globalThis.fetch = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 429,
      statusText: 'Too Many Requests',
      headers: new Headers(),
      json: async () => ({
        error: 'RATE_LIMIT_EXCEEDED',
        message: 'Limite atingido.',
      }),
    }) as unknown as typeof fetch;

    await expect(actual.apiFetch('/auth/login', { method: 'POST' })).rejects.toBeInstanceOf(
      ApiError
    );
  });

  it('FE-09: DashboardIgrejaPage exibe ErrorState (role=alert) com retry e não mascara falha como KPIs zerados', async () => {
    mocks.getIgreja
      .mockRejectedValueOnce(new ApiError(500, 'INTERNAL_SERVER_ERROR', 'Falha temporária no servidor'))
      .mockResolvedValueOnce({
        data: {
          kpis: {
            jovens_ativos: 42,
            visitantes_pendentes_revisao: 3,
            celulas_ativas: 4,
            celulas_inativas: 1,
            assiduidade_geral_pct: 80,
            pessoas_sem_celula: 5,
            alunos_ensino_ativos: 12,
            saldo_atual: '100.00',
          },
          graficos: { assiduidade_por_celula: [] },
          radar_evasao: [],
          ranking_mais_presentes: [],
        },
      });

    renderWithQuery(<DashboardIgrejaPage />);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Falha temporária no servidor');
    expect(screen.queryByText('Jovens Ativos (Pendentes)')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Tentar novamente/i }));
    expect(await screen.findByText('42 (3)')).toBeTruthy();
  });

  it('UX-04 / UX-09: IgrejasAdminPage exige ConfirmDeleteModal com slug para inativar igreja e diferencia sucesso vs erro', async () => {
    mocks.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === '/presbiterio/branding' && (!init?.method || init.method === 'GET')) {
        return { data: { nome_ministerio: 'Lighthouse', logo_url: null } };
      }
      if (path === '/presbiterio/branding' && init?.method === 'PATCH') {
        return { data: { nome_ministerio: 'Lighthouse', logo_url: null } };
      }
      if (path === '/igrejas' && (!init?.method || init.method === 'GET')) {
        return {
          data: [
            {
              id: 'ig-1',
              nome_igreja: 'IPR Vila Nova',
              nome_juventude: 'GAAJ',
              slug: 'vila-nova',
              cor_primaria: '#1E3A8A',
              ativo: true,
              logo_url: null,
            },
          ],
        };
      }
      if (path === '/igrejas/ig-1' && init?.method === 'DELETE') {
        return { data: { id: 'ig-1', ativo: false } };
      }
      return { data: [] };
    });

    renderWithQuery(<IgrejasAdminPage />);

    expect(await screen.findByText('IPR Vila Nova')).toBeTruthy();

    // Tocar em Inativar igreja NÃO chama DELETE imediatamente
    fireEvent.click(screen.getByRole('button', { name: 'Inativar igreja' }));
    expect(mocks.apiFetch).not.toHaveBeenCalledWith('/igrejas/ig-1', { method: 'DELETE' });

    const confirmBtn = screen.getByRole('button', { name: 'Inativar Igreja' }) as HTMLButtonElement;
    expect(confirmBtn.disabled).toBe(true);

    fireEvent.change(screen.getByPlaceholderText('vila-nova'), { target: { value: 'vila-nova' } });
    expect(confirmBtn.disabled).toBe(false);
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(mocks.apiFetch).toHaveBeenCalledWith('/igrejas/ig-1', { method: 'DELETE' });
    });

    // Salvar Identidade exibe role="status" (verde)
    fireEvent.click(screen.getByRole('button', { name: 'Salvar Identidade' }));
    const statusBox = await screen.findByRole('status');
    expect(statusBox.className).toContain('emerald');
  });

  it('UX-04: TransacoesPage mobile exige ConfirmDeleteModal antes de excluir lançamento', async () => {
    mocks.listTransacoes.mockResolvedValue({
      data: [
        {
          id: 'tx-1',
          tipo: 'DESPESA',
          status: 'PENDENTE',
          descricao: 'Conta de Luz',
          valor: '150.00',
          data_vencimento: '2026-12-20',
          conta_nome: 'Caixa Local',
          categoria_nome: 'Operacional',
        },
      ],
      resumo: {
        total_recebido: '0.00',
        total_pago: '0.00',
        a_receber: '0.00',
        a_pagar: '150.00',
      },
      meta: { page: 1, total_pages: 1, total: 1 },
    });
    mocks.listContas.mockResolvedValue({ data: [] });
    mocks.listCategorias.mockResolvedValue({ data: [] });
    mocks.deleteTransacao.mockResolvedValue({ data: { id: 'tx-1' } });

    renderWithQuery(<TransacoesPage />);

    // Expandir card mobile
    const titles = await screen.findAllByText('Conta de Luz');
    fireEvent.click(titles[titles.length - 1]!);

    const excluirBtns = await screen.findAllByRole('button', { name: 'Excluir' });
    fireEvent.click(excluirBtns[excluirBtns.length - 1]!);

    expect(mocks.deleteTransacao).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('Conta de Luz');

    const confirmBtn = Array.from(dialog.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Excluir'
    )!;
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(mocks.deleteTransacao).toHaveBeenCalledTimes(1);
      expect(mocks.deleteTransacao.mock.calls[0]?.[0]).toBe('tx-1');
    });
  });

  it('UX-04: CadastrosFinanceirosPages, DesignacoesPanel e PessoasListPage exigem ConfirmDeleteModal', async () => {
    // 1. CategoriasPage
    mocks.listCategorias.mockResolvedValue({
      data: [{ id: 'cat-1', nome: 'Ofertas', tipo: 'RECEITA' }],
    });
    mocks.deleteCategoria.mockResolvedValue(undefined);
    const { unmount: unmountCat } = renderWithQuery(<CategoriasPage />);

    fireEvent.click(await screen.findByRole('button', { name: 'Excluir Ofertas' }));
    expect(mocks.deleteCategoria).not.toHaveBeenCalled();
    expect(await screen.findByRole('dialog')).toBeTruthy();
    unmountCat();

    // 2. DesignacoesPanel
    mocks.apiFetch.mockImplementation(async (path: string) => {
      if (path.includes('/designacoes')) {
        return {
          data: [
            {
              id: 'des-1',
              igreja_id: 'ig-1',
              pessoa_id: 'p-1',
              tipo_designacao: 'FINANCEIRO',
              ativo: true,
              atribuido_em: '2026-12-01',
              nome_completo: 'Tesoureiro Teste',
              email: 'tes@teste.org',
            },
          ],
        };
      }
      return { data: [] };
    });
    mocks.listPessoas.mockResolvedValue({ data: [] });
    const { unmount: unmountDes } = renderWithQuery(
      <DesignacoesPanel igrejaId="ig-1" canManage />
    );

    fireEvent.click(
      await screen.findByRole('button', { name: 'Revogar FINANCEIRO de Tesoureiro Teste' })
    );
    expect(mocks.apiFetch).not.toHaveBeenCalledWith('/igrejas/ig-1/designacoes/des-1', {
      method: 'DELETE',
    });
    expect(await screen.findByRole('dialog')).toBeTruthy();
    unmountDes();

    // 3. PessoasListPage (Desativar)
    mocks.listPessoas.mockResolvedValue({
      data: [
        {
          id: 'p-2',
          nome_completo: 'Maria Ativa',
          igreja_nome: 'IPR Vila Nova',
          status: 'ATIVO',
          telefone: null,
        },
      ],
      meta: { page: 1, totalPages: 1, total: 1, countsByStatus: { ATIVO: 1 } },
    });
    renderWithQuery(<PessoasListPage />);

    fireEvent.click(await screen.findByRole('button', { name: 'Desativar' }));
    expect(mocks.updateStatusPessoa).not.toHaveBeenCalled();
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  it('UX-04 / UX-09: PessoaFormPage não duplica role=alert, CelulaChamadaDrawer lista campos no rodapé e BiometriaButton usa role=alert no erro', async () => {
    // 1. PessoaFormPage com 1 único role="alert"
    mocks.apiFetch.mockResolvedValue({ data: [] });
    mocks.createPessoa.mockRejectedValueOnce(new Error('Erro único no rodapé'));
    const { container: pfContainer, unmount: unmountPf } = renderWithQuery(
      <Routes>
        <Route path="/pessoas/novo" element={<PessoaFormPage />} />
      </Routes>,
      '/pessoas/novo'
    );

    fireEvent.submit(pfContainer.querySelector('form')!);
    const alerts = await screen.findAllByRole('alert');
    expect(alerts.length).toBe(1);
    unmountPf();

    // 2. CelulaChamadaDrawer exibe mensagem detalhada no rodapé fixo
    const { unmount: unmountDr } = renderWithQuery(
      <CelulaChamadaDrawer
        celulaId="cel-1"
        membros={[
          {
            id: 'm-1',
            pessoa_id: 'p-1',
            nome_completo: 'João Líder',
            foto_url: null,
            telefone: null,
            funcao: 'LIDER',
          },
        ]}
        onClose={vi.fn()}
      />
    );
    fireEvent.click(screen.getByLabelText(/João Líder/i));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar Reunião' }));
    const drAlert = await screen.findByRole('alert');
    expect(drAlert.textContent).toContain('Recepção');
    unmountDr();

    // 3. BiometriaButton diferencia erro (role="alert")
    mocks.apiFetch.mockRejectedValueOnce(new Error('Falha biométrica'));
    Object.defineProperty(window, 'PublicKeyCredential', {
      value: function () {},
      configurable: true,
    });
    Object.defineProperty(navigator, 'credentials', {
      value: { create: vi.fn(), get: vi.fn() },
      configurable: true,
    });
    renderWithQuery(<BiometriaButton />);
    fireEvent.click(screen.getByRole('button', { name: 'Configurar biometria' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Ativar neste Dispositivo' }));
    const bioAlert = await screen.findByRole('alert');
    expect(bioAlert.className).toContain('red');
  });
});
