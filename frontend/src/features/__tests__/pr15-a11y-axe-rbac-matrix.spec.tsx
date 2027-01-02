import { useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import * as axeMatchers from 'vitest-axe/matchers';
import { RoleRoute } from '../../App';
import { AppShell } from '../../components/layout/AppShell';
import { Button } from '../../components/ui/Button';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { DrawerDialog } from '../../components/ui/DrawerDialog';
import { ImageCropModal } from '../../components/ui/ImageCropModal';
import { ModalDialog } from '../../components/ui/ModalDialog';
import { TenantThemeProvider } from '../../contexts/TenantThemeContext';
import { ForgotPasswordPage } from '../auth/ForgotPasswordPage';
import { ForceChangePasswordPage } from '../auth/ForceChangePasswordPage';
import { LoginPage } from '../auth/LoginPage';
import { PrimeiroAcessoPage } from '../auth/PrimeiroAcessoPage';
import { EstudosPage } from '../ensino/EstudosPage';
import { FinanceiroLayout } from '../financeiro/FinanceiroLayout';
import { TransacoesPage } from '../financeiro/TransacoesPage';
import { AutocadastroPublicoPage } from '../pessoas/AutocadastroPublicoPage';
import { PessoaFormPage } from '../pessoas/PessoaFormPage';
import { PessoasListPage } from '../pessoas/PessoasListPage';
import { TransferirCelulaModal } from '../pessoas/TransferirCelulaModal';
import { CelulaLideradaResumo, DesignacaoTipo, PapelCodigo } from '../../types/auth';

expect.extend(axeMatchers);

type PerfilTeste =
  | 'ADMIN_GLOBAL'
  | 'ADMIN_LOCAL'
  | 'LIDER_CELULA'
  | 'MEMBRO'
  | 'FINANCEIRO'
  | 'ESTUDOS';

const mocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
  switchContext: vi.fn(),
  refreshSession: vi.fn(),
  setBiometriaHabilitadaState: vi.fn(),
  markPasswordChanged: vi.fn(),
  auth: {
    usuario: {
      id: 'u-1',
      pessoa_id: 'p-self',
      nome_completo: 'Usuário Teste',
      email_login: 'usuario@lighthouse.org',
      foto_url: null as string | null,
      precisa_trocar_senha: false,
      is_global_admin: false,
      biometria_habilitada: false,
    },
    presbiterio: {
      id: 'presb-1',
      nome: 'Presbitério São Paulo',
      sigla: 'PSP',
      nome_ministerio: 'Lighthouse Sistema de Gestão Ministerial',
      logo_url: null as string | null,
    },
    celulasLideradas: [] as CelulaLideradaResumo[],
    contextosDisponiveis: [
      {
        modo: 'LOCAL' as 'LOCAL' | 'PRESBITERIO',
        papel_codigo: 'MEMBRO' as PapelCodigo,
        papel_nome: 'Membro',
        presbiterio_id: 'presb-1',
        igreja_id: 'ig-1' as string | null,
        igreja_slug: 'ipr-sm' as string | null,
        nome_igreja: 'IPR São Miguel',
        nome_juventude: 'GAAJ',
        logo_url: null,
        cor_primaria: '#1E3A8A',
        celula_id: null as string | null,
        celula_nome: null as string | null,
        designacoes: [] as DesignacaoTipo[],
      },
    ],
    contextoAtivo: {
      modo: 'LOCAL' as 'LOCAL' | 'PRESBITERIO',
      papel_codigo: 'MEMBRO' as PapelCodigo,
      papel_nome: 'Membro',
      presbiterio_id: 'presb-1',
      igreja_id: 'ig-1' as string | null,
      igreja_slug: 'ipr-sm' as string | null,
      nome_igreja: 'IPR São Miguel',
      nome_juventude: 'GAAJ',
      logo_url: null,
      cor_primaria: '#1E3A8A',
      celula_id: null as string | null,
      celula_nome: null as string | null,
      designacoes: [] as DesignacaoTipo[],
    },
    isLoading: false,
    isAuthenticated: true,
    mustChangePassword: false,
    login: vi.fn(),
    logout: vi.fn(),
    switchContext: vi.fn(),
    refreshSession: vi.fn(),
    setBiometriaHabilitadaState: vi.fn(),
    markPasswordChanged: vi.fn(),
  },
}));

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => mocks.auth,
}));

vi.mock('../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api-client')>();
  return {
    ...actual,
    apiFetch: (...args: unknown[]) => mocks.apiFetch(...args),
    uploadImagem: vi.fn().mockResolvedValue({ data: { url: '/uploads/avatars/foto.webp' } }),
  };
});

vi.mock('../../lib/push-notifications', () => ({
  initPushNotificationState: vi.fn().mockResolvedValue('idle'),
  isPushSupported: () => true,
  subscribePushNotifications: vi.fn().mockResolvedValue({ status: 'active' }),
  unsubscribePushNotifications: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../lib/offline-db', () => ({
  OFFLINE_QUEUE_CHANGED_EVENT: 'jpsp-offline-queue-changed',
  listChamadasPendentes: vi.fn().mockResolvedValue([]),
  listAllPendingCheckins: vi.fn().mockResolvedValue([]),
  clearAllOfflineData: vi.fn().mockResolvedValue(undefined),
  setupOfflineAutoSync: vi.fn(() => () => {}),
}));

function setProfile(perfil: PerfilTeste) {
  mocks.auth.usuario.is_global_admin = perfil === 'ADMIN_GLOBAL';
  mocks.auth.celulasLideradas =
    perfil === 'LIDER_CELULA'
      ? [{ id: 'cel-liderada', nome: 'Grupo Alfa', igreja_id: 'ig-1' }]
      : [];

  const papelMap: Record<PerfilTeste, PapelCodigo> = {
    ADMIN_GLOBAL: 'ADMIN_GLOBAL',
    ADMIN_LOCAL: 'ADMIN_LOCAL',
    LIDER_CELULA: 'LIDER_CELULA',
    MEMBRO: 'MEMBRO',
    FINANCEIRO: 'MEMBRO',
    ESTUDOS: 'MEMBRO',
  };

  const designacoesMap: Record<PerfilTeste, DesignacaoTipo[]> = {
    ADMIN_GLOBAL: [],
    ADMIN_LOCAL: [],
    LIDER_CELULA: [],
    MEMBRO: [],
    FINANCEIRO: ['FINANCEIRO'],
    ESTUDOS: ['ESTUDOS'],
  };

  const ctx = {
    ...mocks.auth.contextoAtivo,
    modo: (perfil === 'ADMIN_GLOBAL' ? 'PRESBITERIO' : 'LOCAL') as 'LOCAL' | 'PRESBITERIO',
    papel_codigo: papelMap[perfil],
    papel_nome: perfil,
    igreja_id: perfil === 'ADMIN_GLOBAL' ? null : 'ig-1',
    igreja_slug: perfil === 'ADMIN_GLOBAL' ? null : 'ipr-sm',
    nome_igreja: perfil === 'ADMIN_GLOBAL' ? '' : 'IPR São Miguel',
    nome_juventude: perfil === 'ADMIN_GLOBAL' ? '' : 'GAAJ',
    celula_id: perfil === 'LIDER_CELULA' ? 'cel-liderada' : null,
    celula_nome: perfil === 'LIDER_CELULA' ? 'Grupo Alfa' : null,
    designacoes: designacoesMap[perfil],
  };

  mocks.auth.contextoAtivo = ctx;
  mocks.auth.contextosDisponiveis = [ctx];
}

function renderWithAppProviders(ui: React.ReactElement, initialEntries: string[] = ['/']) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={initialEntries}>
        <TenantThemeProvider>{ui}</TenantThemeProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

async function expectNoA11yViolations(target: HTMLElement) {
  const results = await axe(target);
  expect(results.violations).toEqual([]);
}

describe('PR-15 [P3] — Auditoria Automatizada vitest-axe & Matriz RBAC Multi-Perfil', () => {
  beforeAll(() => {
    HTMLCanvasElement.prototype.getContext = vi.fn(
      () => null
    ) as unknown as typeof HTMLCanvasElement.prototype.getContext;
    if (!URL.createObjectURL) {
      URL.createObjectURL = vi.fn(() => 'blob:mock-image');
    }
    if (!URL.revokeObjectURL) {
      URL.revokeObjectURL = vi.fn();
    }
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.apiFetch.mockReset();
    mocks.auth.login = mocks.login;
    mocks.auth.logout = mocks.logout;
    mocks.auth.switchContext = mocks.switchContext;
    mocks.auth.refreshSession = mocks.refreshSession;
    mocks.auth.setBiometriaHabilitadaState = mocks.setBiometriaHabilitadaState;
    mocks.auth.markPasswordChanged = mocks.markPasswordChanged;
    setProfile('ADMIN_LOCAL');
  });

  afterEach(() => {
    cleanup();
    document.body.style.overflow = '';
  });

  // =========================================================================
  // Bloco A — Auditoria Automatizada WCAG via vitest-axe (0 violações)
  // =========================================================================
  describe('Bloco A — Auditoria vitest-axe em telas públicas, auth, AppShell real, primitivas e formulários', () => {
    it('LoginPage (padrão e com alerta de erro), ForgotPasswordPage, PrimeiroAcessoPage e ForceChangePasswordPage têm 0 violações axe', async () => {
      mocks.apiFetch.mockResolvedValue({
        data: { nome_ministerio: 'Lighthouse Sistema de Gestão Ministerial', logo_url: null },
      });

      const loginView = renderWithAppProviders(<LoginPage />);
      await waitFor(() => expect(screen.getByLabelText(/E-mail/i)).toBeTruthy());
      await expectNoA11yViolations(loginView.container);

      mocks.login.mockRejectedValueOnce(new Error('Credenciais inválidas.'));
      fireEvent.change(screen.getByLabelText(/E-mail/i), { target: { value: 'a@b.com' } });
      fireEvent.change(screen.getByLabelText(/^Senha$/i), { target: { value: '123456' } });
      fireEvent.click(screen.getByRole('button', { name: /Entrar/i }));
      await screen.findByRole('alert');
      await expectNoA11yViolations(loginView.container);

      cleanup();
      const forgotView = renderWithAppProviders(<ForgotPasswordPage />);
      await expectNoA11yViolations(forgotView.container);

      cleanup();
      const firstView = renderWithAppProviders(<PrimeiroAcessoPage />);
      await expectNoA11yViolations(firstView.container);

      cleanup();
      const forceView = renderWithAppProviders(<ForceChangePasswordPage />);
      await expectNoA11yViolations(forceView.container);
    });

    it('AutocadastroPublicoPage hidratada com branding tem 0 violações axe', async () => {
      mocks.apiFetch.mockResolvedValueOnce({
        data: {
          slug: 'ipr-sm',
          nome_igreja: 'IPR São Miguel',
          nome_juventude: 'GAAJ',
          cor_primaria: '#1E3A8A',
          logo_url: null,
          presbiterio_nome: 'Presbitério São Paulo',
          stealth_gate_enabled: false,
        },
      });

      const view = renderWithAppProviders(
        <Routes>
          <Route path="/cadastro/:slug" element={<AutocadastroPublicoPage />} />
        </Routes>,
        ['/cadastro/ipr-sm']
      );

      await screen.findByText(/GAAJ — IPR São Miguel/i);
      await expectNoA11yViolations(view.container);
    });

    it('AppShell completo real (Sidebar, BottomNav, TenantSwitcher, NotificationBell e BiometriaButton reais) tem 0 violações axe fechado e com gavetas abertas', async () => {
      mocks.apiFetch.mockImplementation(async (path: string) => {
        if (path.startsWith('/notificacoes')) {
          return { data: [], total: 0, total_nao_lidas: 0 };
        }
        return { data: [] };
      });

      const view = renderWithAppProviders(
        <Routes>
          <Route path="/" element={<AppShell />}>
            <Route index element={<h1>Painel Principal</h1>} />
          </Route>
        </Routes>,
        ['/']
      );

      await screen.findByRole('heading', { name: 'Painel Principal' });
      await expectNoA11yViolations(view.container);

      fireEvent.click(screen.getByRole('button', { name: /Mais/i }));
      await screen.findByRole('dialog', { name: 'Mais Módulos' });
      await expectNoA11yViolations(document.body);
      fireEvent.keyDown(document, { key: 'Escape' });

      fireEvent.click(screen.getByRole('button', { name: /Notificações/i }));
      await screen.findByRole('dialog', { name: /Notificações/i });
      await expectNoA11yViolations(document.body);
    });

    it('Primitivas e modais reais (ModalDialog, DrawerDialog, ConfirmDeleteModal, TransferirCelulaModal e ImageCropModal real) têm 0 violações axe', async () => {
      mocks.apiFetch.mockResolvedValue({
        data: [{ id: 'cel-2', nome: 'Grupo Beta' }],
      });

      const file = new File(['img-bytes'], 'avatar.png', { type: 'image/png' });

      function ModalsHarness() {
        const [modalOpen, setModalOpen] = useState(true);
        const [drawerOpen, setDrawerOpen] = useState(false);
        const [delOpen, setDelOpen] = useState(false);
        const [transfOpen, setTransfOpen] = useState(false);
        const [cropFile, setCropFile] = useState<File | null>(null);

        return (
          <main>
            <h1>Teste de Modais</h1>
            <Button type="button" onClick={() => setDrawerOpen(true)}>
              Abrir Gaveta
            </Button>
            <Button type="button" onClick={() => setDelOpen(true)}>
              Abrir Exclusão
            </Button>
            <Button type="button" onClick={() => setTransfOpen(true)}>
              Abrir Transferência
            </Button>
            <Button type="button" onClick={() => setCropFile(file)}>
              Abrir Recorte
            </Button>

            <ModalDialog
              open={modalOpen}
              onClose={() => setModalOpen(false)}
              title="Diálogo Acessível"
              description="Conteúdo de validação."
            >
              <label htmlFor="modal-nome">Nome</label>
              <input id="modal-nome" type="text" />
            </ModalDialog>

            <DrawerDialog
              open={drawerOpen}
              onClose={() => setDrawerOpen(false)}
              title="Gaveta Acessível"
            >
              <p>Filtros da gaveta</p>
            </DrawerDialog>

            <ConfirmDeleteModal
              open={delOpen}
              title="Excluir Pessoa"
              description="Ação definitiva."
              requireConfirmationText="EXCLUIR"
              onConfirm={vi.fn()}
              onCancel={() => setDelOpen(false)}
            />

            <TransferirCelulaModal
              open={transfOpen}
              pessoaId="p-1"
              pessoaNome="Maria Teste"
              igrejaId="ig-1"
              celulaAtualId="cel-1"
              onClose={() => setTransfOpen(false)}
              onSuccess={vi.fn()}
            />

            <ImageCropModal
              file={cropFile}
              aspect={1}
              cropShape="round"
              categoria="avatars"
              onCancel={() => setCropFile(null)}
              onConfirm={vi.fn()}
            />
          </main>
        );
      }

      renderWithAppProviders(<ModalsHarness />);
      await screen.findByRole('dialog', { name: 'Diálogo Acessível' });
      await expectNoA11yViolations(document.body);
      fireEvent.keyDown(document, { key: 'Escape' });

      fireEvent.click(screen.getByRole('button', { name: 'Abrir Gaveta' }));
      await screen.findByRole('dialog', { name: 'Gaveta Acessível' });
      await expectNoA11yViolations(document.body);
      fireEvent.keyDown(document, { key: 'Escape' });

      fireEvent.click(screen.getByRole('button', { name: 'Abrir Exclusão' }));
      await screen.findByRole('dialog', { name: 'Excluir Pessoa' });
      await expectNoA11yViolations(document.body);
      fireEvent.keyDown(document, { key: 'Escape' });

      fireEvent.click(screen.getByRole('button', { name: 'Abrir Transferência' }));
      await screen.findByRole('dialog', { name: 'Transferir de Grupo' });
      await expectNoA11yViolations(document.body);
      fireEvent.keyDown(document, { key: 'Escape' });

      fireEvent.click(screen.getByRole('button', { name: 'Abrir Recorte' }));
      await screen.findByRole('dialog', { name: /Recortar Imagem/i });
      await expectNoA11yViolations(document.body);
    });

    it('PessoaFormPage (/pessoas/novo) e TransacoesPage (com modal Nova Receita) têm 0 violações axe', async () => {
      mocks.apiFetch.mockImplementation(async (path: string) => {
        if (path.startsWith('/financeiro/transacoes')) {
          return { data: [], total: 0, page: 1, per_page: 50 };
        }
        if (path === '/financeiro/contas') return { data: [{ id: 'c-1', nome: 'Caixa', saldo_atual: 100 }] };
        if (path === '/financeiro/categorias') return { data: [{ id: 'cat-1', nome: 'Ofertas', tipo: 'RECEITA' }] };
        return { data: [] };
      });

      const pessoaView = renderWithAppProviders(
        <main>
          <Routes>
            <Route path="/pessoas/novo" element={<PessoaFormPage />} />
          </Routes>
        </main>,
        ['/pessoas/novo']
      );
      await screen.findByLabelText('Logradouro / Rua');
      await expectNoA11yViolations(pessoaView.container);

      cleanup();
      const txView = renderWithAppProviders(
        <main>
          <TransacoesPage />
        </main>
      );
      await screen.findByRole('button', { name: /Adicionar receita/i });
      await expectNoA11yViolations(txView.container);

      fireEvent.click(screen.getByRole('button', { name: /Adicionar receita/i }));
      await screen.findByRole('dialog', { name: /Nova Receita/i });
      await expectNoA11yViolations(document.body);
    });
  });

  // =========================================================================
  // Bloco B — Matriz Parametrizada RBAC Multi-Perfil nos 6 Perfis
  // =========================================================================
  describe('Bloco B — Matriz RBAC Multi-Perfil completa (6 perfis: ADMIN_GLOBAL, ADMIN_LOCAL, LIDER_CELULA, MEMBRO, FINANCEIRO, ESTUDOS)', () => {
    const perfisMatrix: Array<{
      perfil: PerfilTeste;
      canSeePessoas: boolean;
      canSeeIgrejas: boolean;
      canSeeFinanceiro: boolean;
      canSeeDesignacoes: boolean;
      canAccessAdminPessoas: boolean;
      canManageLocalEstudo: boolean;
      canManagePresbEstudo: boolean;
    }> = [
      {
        perfil: 'ADMIN_GLOBAL',
        canSeePessoas: true,
        canSeeIgrejas: true,
        canSeeFinanceiro: false,
        canSeeDesignacoes: false,
        canAccessAdminPessoas: true,
        canManageLocalEstudo: true,
        canManagePresbEstudo: true,
      },
      {
        perfil: 'ADMIN_LOCAL',
        canSeePessoas: true,
        canSeeIgrejas: false,
        canSeeFinanceiro: true,
        canSeeDesignacoes: true,
        canAccessAdminPessoas: true,
        canManageLocalEstudo: true,
        canManagePresbEstudo: false,
      },
      {
        perfil: 'LIDER_CELULA',
        canSeePessoas: true,
        canSeeIgrejas: false,
        canSeeFinanceiro: false,
        canSeeDesignacoes: false,
        canAccessAdminPessoas: false,
        canManageLocalEstudo: false,
        canManagePresbEstudo: false,
      },
      {
        perfil: 'MEMBRO',
        canSeePessoas: false,
        canSeeIgrejas: false,
        canSeeFinanceiro: false,
        canSeeDesignacoes: false,
        canAccessAdminPessoas: false,
        canManageLocalEstudo: false,
        canManagePresbEstudo: false,
      },
      {
        perfil: 'FINANCEIRO',
        canSeePessoas: false,
        canSeeIgrejas: false,
        canSeeFinanceiro: true,
        canSeeDesignacoes: false,
        canAccessAdminPessoas: false,
        canManageLocalEstudo: false,
        canManagePresbEstudo: false,
      },
      {
        perfil: 'ESTUDOS',
        canSeePessoas: false,
        canSeeIgrejas: false,
        canSeeFinanceiro: false,
        canSeeDesignacoes: false,
        canAccessAdminPessoas: false,
        canManageLocalEstudo: true,
        canManagePresbEstudo: false,
      },
    ];

    it.each(perfisMatrix)(
      'Paridade Sidebar + BottomNav no AppShell real para $perfil',
      async ({ perfil, canSeePessoas, canSeeIgrejas, canSeeFinanceiro, canSeeDesignacoes }) => {
        setProfile(perfil);
        mocks.apiFetch.mockResolvedValue({ data: [], total: 0, total_nao_lidas: 0 });

        renderWithAppProviders(
          <Routes>
            <Route path="/" element={<AppShell />}>
              <Route index element={<h1>Início</h1>} />
            </Route>
          </Routes>,
          ['/']
        );

        await screen.findByRole('heading', { name: 'Início' });
        fireEvent.click(screen.getByRole('button', { name: /Mais/i }));
        await screen.findByRole('dialog', { name: 'Mais Módulos' });

        const hrefs = screen.getAllByRole('link').map((l) => l.getAttribute('href'));
        expect(hrefs.includes('/pessoas')).toBe(canSeePessoas);
        expect(hrefs.includes('/igrejas')).toBe(canSeeIgrejas);
        expect(hrefs.includes('/financeiro')).toBe(canSeeFinanceiro);
        expect(hrefs.includes('/designacoes')).toBe(canSeeDesignacoes);
        expect(hrefs.includes('/meus-comprovantes')).toBe(true);
        expect(hrefs.includes('/ensino')).toBe(true);
      }
    );

    it.each(perfisMatrix)(
      'Guardas de rota (RoleRoute / FinanceiroLayout) para $perfil',
      ({ perfil, canSeePessoas, canSeeIgrejas, canSeeFinanceiro, canSeeDesignacoes, canAccessAdminPessoas }) => {
        setProfile(perfil);

        const checkRoute = (path: string, expectedTestId: string, shouldAllow: boolean) => {
          cleanup();
          renderWithAppProviders(
            <Routes>
              <Route path="/" element={<div data-testid="home-redirect">Home</div>} />
              <Route
                path="/pessoas"
                element={
                  <RoleRoute allowedRoles={['ADMIN_GLOBAL', 'ADMIN_LOCAL', 'LIDER_CELULA']}>
                    <div data-testid="route-pessoas">Pessoas</div>
                  </RoleRoute>
                }
              />
              <Route
                path="/pessoas/novo"
                element={
                  <RoleRoute allowedRoles={['ADMIN_GLOBAL', 'ADMIN_LOCAL', 'LIDER_CELULA']}>
                    <div data-testid="route-pessoas-novo">Novo</div>
                  </RoleRoute>
                }
              />
              <Route
                path="/pessoas/taxonomias"
                element={
                  <RoleRoute allowedRoles={['ADMIN_GLOBAL', 'ADMIN_LOCAL']}>
                    <div data-testid="route-taxonomias">Taxonomias</div>
                  </RoleRoute>
                }
              />
              <Route
                path="/igrejas"
                element={
                  <RoleRoute allowedRoles={['ADMIN_GLOBAL']}>
                    <div data-testid="route-igrejas">Igrejas</div>
                  </RoleRoute>
                }
              />
              <Route
                path="/designacoes"
                element={
                  <RoleRoute allowedRoles={['ADMIN_LOCAL']}>
                    <div data-testid="route-designacoes">Designações</div>
                  </RoleRoute>
                }
              />
              <Route
                path="/financeiro"
                element={
                  <FinanceiroLayout />
                }
              />
              <Route
                path="/meus-comprovantes"
                element={<div data-testid="route-comprovantes">Comprovantes</div>}
              />
            </Routes>,
            [path]
          );

          if (path === '/financeiro') {
            expect(Boolean(screen.queryByText('Visão Geral'))).toBe(shouldAllow);
            return;
          }

          if (shouldAllow) {
            expect(screen.getByTestId(expectedTestId)).toBeTruthy();
          } else {
            expect(screen.getByTestId('home-redirect')).toBeTruthy();
            expect(screen.queryByTestId(expectedTestId)).toBeNull();
          }
        };

        checkRoute('/pessoas', 'route-pessoas', canSeePessoas);
        checkRoute('/pessoas/novo', 'route-pessoas-novo', canSeePessoas);
        checkRoute('/pessoas/taxonomias', 'route-taxonomias', canAccessAdminPessoas);
        checkRoute('/igrejas', 'route-igrejas', canSeeIgrejas);
        checkRoute('/designacoes', 'route-designacoes', canSeeDesignacoes);
        checkRoute('/financeiro', 'route-financeiro', canSeeFinanceiro);
        checkRoute('/meus-comprovantes', 'route-comprovantes', true);
      }
    );

    it.each(perfisMatrix.filter((p) => p.canSeePessoas))(
      'Ações administrativas em PessoasListPage para $perfil',
      async ({ perfil, canAccessAdminPessoas }) => {
        setProfile(perfil);
        mocks.apiFetch.mockResolvedValue({
          data: [
            {
              id: 'p-10',
              igreja_id: 'ig-1',
              igreja_nome: 'IPR São Miguel',
              foto_url: null,
              nome_completo: 'Jovem Pendente',
              telefone: '11999990000',
              email: 'jovem@ig.org',
              idade: 20,
              status: 'PENDENTE_REVISAO',
            },
          ],
          meta: {
            total: 1,
            page: 1,
            perPage: 100,
            totalPages: 1,
            countsByStatus: { ATIVO: 0, VISITANTE: 0, PENDENTE_REVISAO: 1, INATIVO: 0 },
          },
        });

        renderWithAppProviders(<PessoasListPage />);
        expect((await screen.findAllByText('Jovem Pendente')).length).toBeGreaterThanOrEqual(1);

        expect(screen.queryAllByRole('checkbox', { name: /Selecionar/i }).length > 0).toBe(
          canAccessAdminPessoas
        );
        expect(screen.queryAllByRole('button', { name: /Aprovar/i }).length > 0).toBe(
          canAccessAdminPessoas
        );
        expect(screen.queryAllByRole('button', { name: /Desativar/i }).length > 0).toBe(
          canAccessAdminPessoas
        );
        expect(screen.queryAllByRole('button', { name: /Excluir/i }).length > 0).toBe(
          canAccessAdminPessoas
        );
      }
    );

    it.each(perfisMatrix)(
      'Ações de criação/edição/exclusão em EstudosPage respeitam escopo LOCAL vs PRESBITERIO para $perfil',
      async ({ perfil, canManageLocalEstudo, canManagePresbEstudo }) => {
        setProfile(perfil);
        mocks.apiFetch.mockImplementation(async (path: string) => {
          if (path === '/ensino/estudos/categorias') {
            return { data: [] };
          }
          if (path.startsWith('/ensino/estudos')) {
            return {
              data: [
                {
                  id: 'est-local',
                  escopo: 'LOCAL',
                  titulo: 'Estudo Local Alfa',
                  texto_biblico: 'João 3:16',
                  categoria_id: null,
                  categoria_nome: null,
                  temporada_serie: null,
                  data_referencia: '2026-12-20',
                  conteudo_html: '<p>Texto</p>',
                  anexo_url: null,
                  lido: false,
                  created_at: '2026-12-20T10:00:00.000Z',
                },
                {
                  id: 'est-presb',
                  escopo: 'PRESBITERIO',
                  titulo: 'Estudo Global Presbitério',
                  texto_biblico: 'Romanos 8:1',
                  categoria_id: null,
                  categoria_nome: null,
                  temporada_serie: null,
                  data_referencia: '2026-12-20',
                  conteudo_html: '<p>Texto</p>',
                  anexo_url: null,
                  lido: false,
                  created_at: '2026-12-20T10:00:00.000Z',
                },
              ],
              meta: { page: 1, per_page: 20, total: 2, total_pages: 1 },
            };
          }
          return { data: [] };
        });

        renderWithAppProviders(<EstudosPage />);
        expect((await screen.findAllByText('Estudo Local Alfa')).length).toBeGreaterThanOrEqual(1);
        expect((await screen.findAllByText('Estudo Global Presbitério')).length).toBeGreaterThanOrEqual(1);

        expect(Boolean(screen.queryByRole('button', { name: /Adicionar estudo/i }))).toBe(
          canManageLocalEstudo
        );

        expect(Boolean(screen.queryByRole('button', { name: 'Editar Estudo Local Alfa' }))).toBe(
          canManageLocalEstudo
        );
        expect(Boolean(screen.queryByRole('button', { name: 'Excluir Estudo Local Alfa' }))).toBe(
          canManageLocalEstudo
        );
        expect(
          Boolean(screen.queryByRole('button', { name: 'Editar Estudo Global Presbitério' }))
        ).toBe(canManagePresbEstudo);
        expect(
          Boolean(screen.queryByRole('button', { name: 'Excluir Estudo Global Presbitério' }))
        ).toBe(canManagePresbEstudo);
      }
    );
  });
});
