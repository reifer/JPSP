import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PwaUpdatePrompt } from '../../components/pwa/PwaUpdatePrompt';
import { cropAndCompressImage } from '../../components/ui/ImageCropModal';
import { CalendarioPage } from '../agenda/CalendarioPage';
import { MuraisPage } from '../agenda/MuraisPage';
import { IgrejasAdminPage } from '../core/IgrejasAdminPage';
import { EstudosPage } from '../ensino/EstudosPage';
import { TransacoesPage } from '../financeiro/TransacoesPage';
import { CelulaFormPage } from '../grupos/CelulaFormPage';
import { CelulasListPage } from '../grupos/CelulasListPage';
import { PessoaFormPage } from '../pessoas/PessoaFormPage';
import { PessoasListPage } from '../pessoas/PessoasListPage';

const mocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  getPessoa: vi.fn(),
  updatePessoa: vi.fn(),
  createPessoa: vi.fn(),
  listPessoas: vi.fn(),
  listCelulas: vi.fn(),
  getCelulaDetail: vi.fn(),
  listTransacoes: vi.fn(),
  createTransacao: vi.fn(),
  importarTransacoes: vi.fn(),
  listContas: vi.fn(),
  listCategorias: vi.fn(),
  listEstudos: vi.fn(),
  listEstudoCategorias: vi.fn(),
  listMurais: vi.fn(),
  getCalendario: vi.fn(),
  listAgendaCategorias: vi.fn(),
  refreshSession: vi.fn().mockResolvedValue(undefined),
  contextoAtivo: {
    modo: 'LOCAL' as 'LOCAL' | 'PRESBITERIO',
    igreja_id: 'ig-1' as string | null,
    igreja_slug: 'vila-nova',
    nome_igreja: 'IPR Vila Nova',
    nome_juventude: 'GAAJ',
    cor_primaria: '#1E3A8A',
    papel_codigo: 'ADMIN_LOCAL',
    designacoes: [] as string[],
    celula_id: null as string | null,
  },
  usuario: {
    id: 'u-1',
    pessoa_id: 'p-self',
    email_login: 'user@gaaj.local',
    nome_completo: 'Usuário Teste',
  },
}));

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    usuario: mocks.usuario,
    contextoAtivo: mocks.contextoAtivo,
    celulasLideradas: [],
    refreshSession: mocks.refreshSession,
    updatePresbiterioBrandingState: vi.fn(),
  }),
}));

vi.mock('../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api-client')>();
  return {
    ...actual,
    apiFetch: mocks.apiFetch,
    uploadImagem: vi.fn(),
  };
});

vi.mock('../pessoas/pessoasApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../pessoas/pessoasApi')>();
  return {
    ...actual,
    getPessoa: mocks.getPessoa,
    updatePessoa: mocks.updatePessoa,
    createPessoa: mocks.createPessoa,
    listPessoas: mocks.listPessoas,
    listCategorias: vi.fn().mockResolvedValue({ data: [] }),
    listCargos: vi.fn().mockResolvedValue({ data: [] }),
    listCamposAdicionais: vi.fn().mockResolvedValue({ data: [] }),
  };
});

vi.mock('../grupos/celulasApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../grupos/celulasApi')>();
  return {
    ...actual,
    listCelulas: mocks.listCelulas,
    getCelulaDetail: mocks.getCelulaDetail,
    listCelulaCategorias: vi.fn().mockResolvedValue({ data: [] }),
  };
});

vi.mock('../financeiro/financeiroApi', () => ({
  financeiroApi: {
    listTransacoes: mocks.listTransacoes,
    createTransacao: mocks.createTransacao,
    importarTransacoes: mocks.importarTransacoes,
    listContas: mocks.listContas,
    listCategorias: mocks.listCategorias,
    createTransferencia: vi.fn(),
    batchStatus: vi.fn(),
    updateTransacao: vi.fn(),
    deleteTransacao: vi.fn(),
  },
}));

vi.mock('../ensino/ensinoApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../ensino/ensinoApi')>();
  return {
    ...actual,
    listEstudos: mocks.listEstudos,
    listEstudoCategorias: mocks.listEstudoCategorias,
  };
});

vi.mock('../agenda/agendaApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../agenda/agendaApi')>();
  return {
    ...actual,
    listMurais: mocks.listMurais,
    getCalendario: mocks.getCalendario,
    listAgendaCategorias: mocks.listAgendaCategorias,
  };
});

vi.mock('virtual:pwa-register', () => ({
  registerSW: (opts: { onNeedRefresh?: () => void }) => {
    setTimeout(() => opts.onNeedRefresh?.(), 0);
    return vi.fn();
  },
}));

function renderWithQuery(ui: React.ReactElement, initialEntry = '/') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialEntry]}>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('PR-11 [P2] — Ergonomia Mobile, Paginação, Ciclo de Formulários/Modais e Mídia', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.contextoAtivo.papel_codigo = 'ADMIN_LOCAL';
    mocks.contextoAtivo.modo = 'LOCAL';
    mocks.contextoAtivo.igreja_id = 'ig-1';
    mocks.apiFetch.mockResolvedValue({ data: [] });
  });

  afterEach(() => {
    cleanup();
  });

  it('FE-08 / UX-08: transição /pessoas/:id/editar -> /pessoas/novo reseta formulário e MEMBRO volta para "/"', async () => {
    mocks.getPessoa.mockResolvedValue({
      data: {
        id: 'p-1',
        igreja_id: 'ig-1',
        nome_completo: 'João Editado',
        email: 'joao@gaaj.local',
        genero: 'MASCULINO',
        estado_civil: 'SOLTEIRO',
        categoria_ids: [],
        cargo_ids: [],
        celulas_lideradas_ids: [],
        campos_adicionais: [],
      },
    });

    function NavHarness() {
      const navigate = useNavigate();
      return (
        <>
          <button type="button" onClick={() => navigate('/pessoas/novo')}>
            Ir para novo
          </button>
          <PessoaFormPage />
        </>
      );
    }

    renderWithQuery(
      <Routes>
        <Route path="/pessoas/:id/editar" element={<NavHarness />} />
        <Route path="/pessoas/novo" element={<NavHarness />} />
      </Routes>,
      '/pessoas/p-1/editar'
    );

    expect(await screen.findByDisplayValue('João Editado')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Ir para novo' }));

    await waitFor(() => {
      expect(screen.queryByDisplayValue('João Editado')).toBeNull();
    });
    expect(screen.getByRole('heading', { name: 'Nova Pessoa' })).toBeTruthy();

    cleanup();

    // Autoedição de MEMBRO retorna para "/" e nunca para "/pessoas"
    mocks.contextoAtivo.papel_codigo = 'MEMBRO';
    mocks.getPessoa.mockResolvedValueOnce({
      data: {
        id: 'p-self',
        igreja_id: 'ig-1',
        nome_completo: 'Membro Próprio',
        genero: 'NAO_INFORMADO',
        estado_civil: 'SOLTEIRO',
        categoria_ids: [],
        cargo_ids: [],
        celulas_lideradas_ids: [],
        campos_adicionais: [],
      },
    });
    mocks.updatePessoa.mockResolvedValueOnce({ data: { id: 'p-self' } });

    renderWithQuery(
      <Routes>
        <Route path="/" element={<div>Home Membro</div>} />
        <Route path="/pessoas" element={<div>Lista Proibida</div>} />
        <Route path="/pessoas/:id/editar" element={<PessoaFormPage />} />
      </Routes>,
      '/pessoas/p-self/editar'
    );

    const nomeInput = await screen.findByDisplayValue('Membro Próprio');
    fireEvent.change(nomeInput, { target: { value: 'Membro Atualizado' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(await screen.findByText('Home Membro')).toBeTruthy();
  });

  it('UX-11 / UX-10: alternar RECEITA -> DESPESA em TransacoesPage limpa categoriaId e importação aceita .csv + conta_id', async () => {
    mocks.listTransacoes.mockResolvedValue({
      data: [
        {
          id: 'tx-1',
          tipo: 'DESPESA',
          status: 'PENDENTE',
          descricao: 'Luz',
          valor: '100.00',
          data_vencimento: '2026-12-20',
          conta_id: 'c-1',
          conta_nome: 'Caixa',
          categoria_id: 'cat-desp',
          categoria_nome: 'Água/Luz',
        },
      ],
      resumo: { total_recebido: '0', total_pago: '0', a_receber: '0', a_pagar: '100' },
      meta: { page: 1, per_page: 50, total: 1, total_pages: 1 },
    });
    mocks.listContas.mockResolvedValue({ data: [{ id: 'c-1', nome: 'Caixa' }] });
    mocks.listCategorias.mockResolvedValue({
      data: [
        { id: 'cat-rec', nome: 'Dízimos', tipo: 'RECEITA' },
        { id: 'cat-desp', nome: 'Água/Luz', tipo: 'DESPESA' },
      ],
    });
    mocks.createTransacao.mockResolvedValue({ data: { id: 'tx-new' } });
    mocks.importarTransacoes.mockResolvedValue({
      data: { confirmado: false, total_lidos: 1, itens: [] },
    });

    renderWithQuery(<TransacoesPage />);

    // Abre Nova Receita e seleciona categoria de receita
    fireEvent.click(await screen.findByRole('button', { name: /Adicionar receita/i }));
    fireEvent.change(screen.getByLabelText('Categoria do lançamento'), {
      target: { value: 'cat-rec' },
    });

    // Alterna para Despesa -> categoriaId deve ser limpa (null no payload)
    fireEvent.click(screen.getByRole('button', { name: 'Despesa' }));
    fireEvent.change(screen.getByPlaceholderText('Descrição'), {
      target: { value: 'Material' },
    });
    fireEvent.change(screen.getByPlaceholderText('Valor (R$)'), {
      target: { value: '50' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      expect(mocks.createTransacao).toHaveBeenCalledWith(
        expect.objectContaining({
          tipo: 'DESPESA',
          categoria_id: null,
        })
      );
    });

    // Upload de arquivo .csv + conta_id no modal Importar
    fireEvent.click(screen.getByRole('button', { name: /Importar/i }));
    fireEvent.change(screen.getByLabelText('Conta de destino da importação'), {
      target: { value: 'c-1' },
    });
    const fileInput = screen.getByLabelText(/Selecionar arquivo/i) as HTMLInputElement;
    const csvFile = {
      name: 'extrato.csv',
      text: async () => '2026-12-20;Oferta;100.00;RECEITA',
    } as unknown as File;
    fireEvent.change(fileInput, { target: { files: [csvFile] } });

    await waitFor(() => {
      const btn = screen.getByRole('button', { name: 'Pré-visualizar' }) as HTMLButtonElement;
      expect(btn.disabled).toBe(false);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Pré-visualizar' }));

    await waitFor(() => {
      expect(mocks.importarTransacoes).toHaveBeenCalledWith(
        expect.objectContaining({
          formato: 'CSV',
          conta_id: 'c-1',
          conteudo: '2026-12-20;Oferta;100.00;RECEITA',
          confirmar: false,
        })
      );
    });

    // Card mobile exibe botões Visualizar e Editar ao expandir
    const expandBtn = screen.getByRole('button', { name: /Luz/i });
    fireEvent.click(expandBtn);
    expect(screen.getAllByRole('button', { name: 'Visualizar' }).length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByRole('button', { name: 'Editar' }).length).toBeGreaterThanOrEqual(2);
  });

  it('FE-16 / UX-10 / UX-15: PessoasListPage e CelulasListPage paginam, resetam seleção e fecham popover Colunas no click-outside/Escape', async () => {
    mocks.listPessoas.mockResolvedValue({
      data: [
        {
          id: 'p-1',
          nome_completo: 'Ana Teste',
          igreja_nome: 'IPR Vila Nova',
          status: 'ATIVO',
          telefone: null,
        },
      ],
      meta: { page: 1, totalPages: 3, total: 25, countsByStatus: { ATIVO: 25 } },
    });

    renderWithQuery(<PessoasListPage />);

    expect(await screen.findByText('Página 1 de 3')).toBeTruthy();
    const nextBtn = screen.getByRole('button', { name: 'Próxima' });
    fireEvent.click(nextBtn);

    await waitFor(() => {
      expect(mocks.listPessoas).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 2 })
      );
    });

    // Seleciona item, troca busca -> page volta para 1 e selectedIds limpa
    const checkbox = await screen.findByLabelText('Selecionar Ana Teste');
    fireEvent.click(checkbox);
    expect(screen.getByText('1 selecionado(s)')).toBeTruthy();

    fireEvent.change(screen.getByPlaceholderText(/Buscar por nome/i), {
      target: { value: 'Ana' },
    });
    expect(screen.queryByText('1 selecionado(s)')).toBeNull();

    // Popover Colunas fecha no Escape e no click-outside
    const colsBtn = screen.getByRole('button', { name: /Colunas/i });
    fireEvent.click(colsBtn);
    expect(screen.getByRole('menu')).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();

    fireEvent.click(colsBtn);
    expect(screen.getByRole('menu')).toBeTruthy();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();

    cleanup();

    // CelulasListPage possui paginação Anterior / Próxima
    mocks.listCelulas.mockResolvedValue({
      data: [],
      meta: { total: 40, page: 1, total_pages: 2 },
    });
    renderWithQuery(<CelulasListPage />);
    expect(await screen.findByText('Página 1 de 2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Próxima' }));
    await waitFor(() => {
      expect(mocks.listCelulas).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: '2' })
      );
    });
  });

  it('UX-05 / UX-10 / UX-11 / FE-11: EstudosPage mobile cards, PwaUpdatePrompt deslocado, CelulaFormPage HEIC, fallback .ics, MuraisPage resolveAssetUrl e crop sem loadImage duplicado', async () => {
    // 1. PwaUpdatePrompt detecta barra sticky inferior e usa min-h-[44px]
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        controller: null,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
    });
    const sticky = document.createElement('div');
    sticky.setAttribute('data-sticky-action-bar', 'true');
    document.body.appendChild(sticky);
    const { unmount: unmountPwa } = renderWithQuery(<PwaUpdatePrompt />);
    const updateBtn = await screen.findByRole('button', { name: 'Atualizar' });
    expect(updateBtn.className).toContain('min-h-[44px]');
    expect(updateBtn.closest('[role="status"]')?.className).toContain('bottom-[calc(9rem');
    unmountPwa();
    sticky.remove();

    // 2. EstudosPage renderiza cards mobile em < 768px
    const origInnerWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 375 });
    mocks.listEstudoCategorias.mockResolvedValue({ data: [] });
    mocks.listEstudos.mockResolvedValue({
      data: [
        {
          id: 'est-1',
          codigo: 5,
          escopo: 'LOCAL',
          categoria_nome: 'Discipulado',
          titulo: 'Estudo Mobile Card',
          temporada_serie: '2026',
          data_referencia: '2026-12-20',
          created_at: '2026-12-20T10:00:00Z',
        },
      ],
      meta: { page: 1, per_page: 20, total: 1, total_pages: 1 },
    });
    const { unmount: unmountEst } = renderWithQuery(<EstudosPage />);
    expect(await screen.findByTestId('estudos-mobile-cards')).toBeTruthy();
    expect(screen.getByText('Estudo Mobile Card')).toBeTruthy();
    unmountEst();
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: origInnerWidth });

    // 3. CelulaFormPage e IgrejasAdminPage aceitam HEIC
    const { container: celContainer, unmount: unmountCel } = renderWithQuery(<CelulaFormPage />);
    const celInputs = Array.from(celContainer.querySelectorAll('input[type="file"]'));
    expect(celInputs.every((el) => (el.getAttribute('accept') ?? '').includes('heic'))).toBe(true);
    unmountCel();

    mocks.contextoAtivo.papel_codigo = 'ADMIN_GLOBAL';
    const { container: igContainer, unmount: unmountIg } = renderWithQuery(<IgrejasAdminPage />);
    const igInputs = Array.from(igContainer.querySelectorAll('input[type="file"]'));
    expect(igInputs.every((el) => (el.getAttribute('accept') ?? '').includes('heic'))).toBe(true);
    unmountIg();
    mocks.contextoAtivo.papel_codigo = 'ADMIN_LOCAL';

    // 4. CalendarioPage fallback de clipboard .ics
    mocks.getCalendario.mockResolvedValue({ data: [] });
    mocks.listAgendaCategorias.mockResolvedValue({ data: [] });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error('Denied')) },
    });
    const { unmount: unmountCal } = renderWithQuery(<CalendarioPage />);
    fireEvent.click(await screen.findByRole('button', { name: /Assinar Calendário/i }));
    expect(await screen.findByLabelText('Link do calendário .ics')).toBeTruthy();
    unmountCal();

    // 5. MuraisPage aplica resolveAssetUrl
    mocks.listMurais.mockResolvedValue({
      data: [
        {
          id: 'm-1',
          escopo: 'LOCAL',
          tipo_item: 'IMAGEM',
          titulo: 'Banner Retiro',
          conteudo_texto: null,
          imagem_url: '/uploads/grupos/banner.png',
        },
      ],
    });
    const { unmount: unmountMur } = renderWithQuery(<MuraisPage />);
    const img = (await screen.findByAltText('Banner Retiro')) as HTMLImageElement;
    expect(img.getAttribute('src')).toContain('/uploads/grupos/banner.png');
    unmountMur();

    // 6. cropAndCompressImage reutiliza preloadedImage sem chamar Image() novamente
    const origImage = globalThis.Image;
    const imageCtorSpy = vi.fn();
    globalThis.Image = imageCtorSpy as unknown as typeof Image;
    const origGetCtx = HTMLCanvasElement.prototype.getContext;
    const origToBlob = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      drawImage: vi.fn(),
      fillStyle: '#FFFFFF',
    })) as unknown as typeof HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.toBlob = vi.fn((cb: BlobCallback) => {
      cb(new Blob(['ok'], { type: 'image/jpeg' }));
    });
    try {
      const preloaded = {} as HTMLImageElement;
      const out = await cropAndCompressImage(
        'blob:mock',
        { x: 0, y: 0, width: 500, height: 500 },
        'avatars',
        new File(['a'], 'a.jpg', { type: 'image/jpeg' }),
        preloaded
      );
      expect(out.type).toBe('image/jpeg');
      expect(imageCtorSpy).not.toHaveBeenCalled();
    } finally {
      globalThis.Image = origImage;
      HTMLCanvasElement.prototype.getContext = origGetCtx;
      HTMLCanvasElement.prototype.toBlob = origToBlob;
    }
  });
});
