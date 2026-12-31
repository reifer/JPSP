import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoleRoute } from '../../App';
import { BottomNav } from '../../components/layout/BottomNav';
import { EventoDetailPage } from '../agenda/EventoDetailPage';
import { AcompanhamentosPage } from '../ensino/AcompanhamentosPage';
import { EstudosPage } from '../ensino/EstudosPage';
import { TurmaDetailPage } from '../ensino/TurmaDetailPage';
import { FinanceiroLayout } from '../financeiro/FinanceiroLayout';
import { OrcamentosPage } from '../financeiro/OrcamentosPage';
import { CelulaDetailPage } from '../grupos/CelulaDetailPage';
import { CelulasListPage } from '../grupos/CelulasListPage';
import { PessoaDetailPage } from '../pessoas/PessoaDetailPage';
import { PessoaFormPage } from '../pessoas/PessoaFormPage';
import { PessoasListPage } from '../pessoas/PessoasListPage';
import { CelulaLideradaResumo, DesignacaoTipo, PapelCodigo } from '../../types/auth';

type PerfilTeste =
  | 'ADMIN_GLOBAL'
  | 'ADMIN_LOCAL'
  | 'LIDER_CELULA'
  | 'MEMBRO'
  | 'FINANCEIRO'
  | 'ESTUDOS';

const mocks = vi.hoisted(() => ({
  apiFetch: vi.fn(),
  auth: {
    usuario: {
      id: 'u-1',
      pessoa_id: 'p-self',
      nome_completo: 'Usuário Teste',
      email_login: 'usuario@lighthouse.org',
      foto_url: null,
      precisa_trocar_senha: false,
      is_global_admin: false,
    },
    presbiterio: null,
    celulasLideradas: [] as CelulaLideradaResumo[],
    contextosDisponiveis: [],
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
    logout: vi.fn(),
    switchContext: vi.fn(),
    refreshSession: vi.fn(),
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
  };
});

vi.mock('../../lib/offline-db', () => ({
  OFFLINE_QUEUE_CHANGED_EVENT: 'jpsp-offline-queue-changed',
  listPendingCheckinsByEvento: vi.fn().mockResolvedValue([]),
  enqueueOfflineCheckin: vi.fn().mockResolvedValue(undefined),
  clearSyncedCheckins: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../components/ui/ImageCropModal', () => ({
  ImageCropModal: () => null,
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

function setProfile(perfil: PerfilTeste, opts?: { celulasLideradas?: CelulaLideradaResumo[] }) {
  mocks.auth.usuario.is_global_admin = perfil === 'ADMIN_GLOBAL';
  mocks.auth.celulasLideradas =
    opts?.celulasLideradas ??
    (perfil === 'LIDER_CELULA'
      ? [{ id: 'cel-liderada', nome: 'Grupo Alfa', igreja_id: 'ig-1' }]
      : []);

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

  mocks.auth.contextoAtivo = {
    ...mocks.auth.contextoAtivo,
    modo: perfil === 'ADMIN_GLOBAL' ? 'PRESBITERIO' : 'LOCAL',
    papel_codigo: papelMap[perfil],
    papel_nome: perfil,
    igreja_id: perfil === 'ADMIN_GLOBAL' ? null : 'ig-1',
    celula_id: perfil === 'LIDER_CELULA' ? (mocks.auth.celulasLideradas[0]?.id ?? null) : null,
    celula_nome: perfil === 'LIDER_CELULA' ? (mocks.auth.celulasLideradas[0]?.nome ?? null) : null,
    designacoes: designacoesMap[perfil],
  };
}

function renderWithQuery(ui: React.ReactElement, initialEntries: string[] = ['/']) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('PR-06 (P0) — Matriz RBAC Multi-Perfil e Destravamento de Fluxos Core', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.apiFetch.mockReset();
    setProfile('MEMBRO');
  });

  afterEach(() => {
    cleanup();
  });

  // =========================================================================
  // 1. BottomNav, RoleRoute e FinanceiroLayout (FE-06, UX-03, FE-15 parcial)
  // =========================================================================
  describe('FE-06 / UX-03 — BottomNav, RoleRoute e FinanceiroLayout nos 6 perfis', () => {
    const navMatrix: Array<{
      perfil: PerfilTeste;
      canSeePessoas: boolean;
      canSeeIgrejas: boolean;
      canSeeFinanceiro: boolean;
      canSeeDesignacoes: boolean;
    }> = [
      {
        perfil: 'ADMIN_GLOBAL',
        canSeePessoas: true,
        canSeeIgrejas: true,
        canSeeFinanceiro: false,
        canSeeDesignacoes: false,
      },
      {
        perfil: 'ADMIN_LOCAL',
        canSeePessoas: true,
        canSeeIgrejas: false,
        canSeeFinanceiro: true,
        canSeeDesignacoes: true,
      },
      {
        perfil: 'LIDER_CELULA',
        canSeePessoas: true,
        canSeeIgrejas: false,
        canSeeFinanceiro: false,
        canSeeDesignacoes: false,
      },
      {
        perfil: 'MEMBRO',
        canSeePessoas: false,
        canSeeIgrejas: false,
        canSeeFinanceiro: false,
        canSeeDesignacoes: false,
      },
      {
        perfil: 'FINANCEIRO',
        canSeePessoas: false,
        canSeeIgrejas: false,
        canSeeFinanceiro: true,
        canSeeDesignacoes: false,
      },
      {
        perfil: 'ESTUDOS',
        canSeePessoas: false,
        canSeeIgrejas: false,
        canSeeFinanceiro: false,
        canSeeDesignacoes: false,
      },
    ];

    it.each(navMatrix)(
      'BottomNav respeita visibilidade de módulos para $perfil (incluindo Mais Módulos e /meus-comprovantes)',
      ({ perfil, canSeePessoas, canSeeIgrejas, canSeeFinanceiro, canSeeDesignacoes }) => {
        setProfile(perfil);
        renderWithQuery(<BottomNav />);

        // Abre a gaveta Mais Módulos para inspecionar todos os links disponíveis
        fireEvent.click(screen.getByRole('button', { name: /Mais/i }));

        const links = screen.getAllByRole('link');
        const hrefs = links.map((l) => l.getAttribute('href'));

        expect(hrefs.includes('/pessoas')).toBe(canSeePessoas);
        expect(hrefs.includes('/igrejas')).toBe(canSeeIgrejas);
        expect(hrefs.includes('/financeiro')).toBe(canSeeFinanceiro);
        expect(hrefs.includes('/designacoes')).toBe(canSeeDesignacoes);
        expect(hrefs.includes('/meus-comprovantes')).toBe(true);
      }
    );

    it('RoleRoute bloqueia MEMBRO em /pessoas e /igrejas, mas libera autoedição em /pessoas/:selfId/editar', () => {
      setProfile('MEMBRO');
      renderWithQuery(
        <Routes>
          <Route path="/" element={<div data-testid="home">Home</div>} />
          <Route
            path="/pessoas"
            element={
              <RoleRoute allowedRoles={['ADMIN_GLOBAL', 'ADMIN_LOCAL', 'LIDER_CELULA']}>
                <div data-testid="pessoas-list">Lista Pessoas</div>
              </RoleRoute>
            }
          />
          <Route
            path="/pessoas/:id/editar"
            element={
              <RoleRoute
                allowedRoles={['ADMIN_GLOBAL', 'ADMIN_LOCAL', 'LIDER_CELULA']}
                allowSelfPessoaParam
              >
                <div data-testid="pessoa-edit">Editar Pessoa</div>
              </RoleRoute>
            }
          />
        </Routes>,
        ['/pessoas']
      );

      expect(screen.getByTestId('home')).toBeTruthy();
      expect(screen.queryByTestId('pessoas-list')).toBeNull();

      cleanup();
      renderWithQuery(
        <Routes>
          <Route path="/" element={<div data-testid="home">Home</div>} />
          <Route
            path="/pessoas/:id/editar"
            element={
              <RoleRoute
                allowedRoles={['ADMIN_GLOBAL', 'ADMIN_LOCAL', 'LIDER_CELULA']}
                allowSelfPessoaParam
              >
                <div data-testid="pessoa-edit">Editar Pessoa</div>
              </RoleRoute>
            }
          />
        </Routes>,
        ['/pessoas/p-self/editar']
      );
      expect(screen.getByTestId('pessoa-edit')).toBeTruthy();
    });

    it('RoleRoute bloqueia LIDER_CELULA ao tentar editar grupo que não lidera', () => {
      setProfile('LIDER_CELULA');
      renderWithQuery(
        <Routes>
          <Route path="/celulas" element={<div data-testid="celulas-list">Lista Grupos</div>} />
          <Route
            path="/celulas/:id/editar"
            element={
              <RoleRoute
                allowedRoles={['ADMIN_GLOBAL', 'ADMIN_LOCAL', 'LIDER_CELULA']}
                requireLedCelulaParamForLider
              >
                <div data-testid="celula-edit">Editar Grupo</div>
              </RoleRoute>
            }
          />
        </Routes>,
        ['/celulas/cel-outro/editar']
      );

      expect(screen.getByTestId('celulas-list')).toBeTruthy();
      expect(screen.queryByTestId('celula-edit')).toBeNull();
    });

    it('FinanceiroLayout bloqueia MEMBRO comum e libera ADMIN_LOCAL e FINANCEIRO com abas completas', () => {
      setProfile('MEMBRO');
      renderWithQuery(
        <Routes>
          <Route path="/financeiro" element={<FinanceiroLayout />}>
            <Route index element={<div>Overview</div>} />
          </Route>
        </Routes>,
        ['/financeiro']
      );
      expect(screen.getByText('Acesso Restrito')).toBeTruthy();

      cleanup();
      setProfile('FINANCEIRO');
      renderWithQuery(
        <Routes>
          <Route path="/financeiro" element={<FinanceiroLayout />}>
            <Route index element={<div>Overview</div>} />
          </Route>
        </Routes>,
        ['/financeiro']
      );
      expect(screen.getByText('Visão Geral')).toBeTruthy();
      expect(screen.getByText('Orçamentos')).toBeTruthy();
      expect(screen.getByText('Meus Comprovantes')).toBeTruthy();
    });
  });

  // =========================================================================
  // 2. TurmaDetailPage nos 6 perfis (UX-03)
  // =========================================================================
  describe('UX-03 — TurmaDetailPage: escrita restrita a ADMIN_GLOBAL e ADMIN_LOCAL', () => {
    const perfisTurma: Array<{ perfil: PerfilTeste; canManage: boolean }> = [
      { perfil: 'ADMIN_GLOBAL', canManage: true },
      { perfil: 'ADMIN_LOCAL', canManage: true },
      { perfil: 'LIDER_CELULA', canManage: false },
      { perfil: 'MEMBRO', canManage: false },
      { perfil: 'FINANCEIRO', canManage: false },
      { perfil: 'ESTUDOS', canManage: false },
    ];

    it.each(perfisTurma)(
      'para $perfil, controles de matrícula ficam $canManage e MEMBRO/LIDER não disparam GET /pessoas',
      async ({ perfil, canManage }) => {
        setProfile(perfil);
        mocks.apiFetch.mockImplementation(async (path: string) => {
          if (path === '/ensino/turmas/t-1') {
            return {
              data: {
                id: 't-1',
                escopo: 'LOCAL',
                escola_id: 'esc-1',
                escola_nome: 'Escola Bíblica',
                nome: 'Turma Fundamentos',
                turno: 'NOITE',
                status: 'EM_ANDAMENTO',
                total_matriculas: 1,
              },
            };
          }
          if (path === '/ensino/turmas/t-1/matriculas') {
            return {
              data: [
                {
                  turma_id: 't-1',
                  pessoa_id: 'p-2',
                  nome_completo: 'Lucas Aluno',
                  igreja_nome: 'IPR São Miguel',
                  papel: 'ALUNO',
                  status_matricula: 'ATIVO',
                },
              ],
            };
          }
          if (path.startsWith('/pessoas?')) {
            return { data: [{ id: 'p-3', nome_completo: 'Maria Nova' }] };
          }
          return { data: [] };
        });

        renderWithQuery(
          <Routes>
            <Route path="/ensino/turmas/:id" element={<TurmaDetailPage />} />
          </Routes>,
          ['/ensino/turmas/t-1']
        );

        expect(await screen.findByText('Turma Fundamentos')).toBeTruthy();
        expect(await screen.findByText('Lucas Aluno')).toBeTruthy();

        if (canManage) {
          expect(screen.getByRole('button', { name: /Matricular/i })).toBeTruthy();
          expect(screen.getByLabelText('Status da matrícula de Lucas Aluno')).toBeTruthy();
          expect(screen.getByRole('button', { name: 'Remover matrícula de Lucas Aluno' })).toBeTruthy();
        } else {
          expect(screen.queryByRole('button', { name: /Matricular/i })).toBeNull();
          expect(screen.queryByLabelText('Status da matrícula de Lucas Aluno')).toBeNull();
          expect(screen.queryByRole('button', { name: 'Remover matrícula de Lucas Aluno' })).toBeNull();
          expect(screen.getByText('Ativo')).toBeTruthy();
          const calledPessoas = mocks.apiFetch.mock.calls.some((c) =>
            String(c[0]).startsWith('/pessoas?')
          );
          expect(calledPessoas).toBe(false);
        }
      }
    );
  });

  // =========================================================================
  // 3. AcompanhamentosPage nos 6 perfis (UX-03)
  // =========================================================================
  describe('UX-03 — AcompanhamentosPage: RBAC por papel e escopo de grupo', () => {
    const perfisAcomp: Array<{
      perfil: PerfilTeste;
      canCreate: boolean;
      canEditLiderada: boolean;
      canEditGeral: boolean;
      canDelete: boolean;
    }> = [
      {
        perfil: 'ADMIN_GLOBAL',
        canCreate: true,
        canEditLiderada: true,
        canEditGeral: true,
        canDelete: true,
      },
      {
        perfil: 'ADMIN_LOCAL',
        canCreate: true,
        canEditLiderada: true,
        canEditGeral: true,
        canDelete: true,
      },
      {
        perfil: 'LIDER_CELULA',
        canCreate: true,
        canEditLiderada: true,
        canEditGeral: false,
        canDelete: false,
      },
      {
        perfil: 'MEMBRO',
        canCreate: false,
        canEditLiderada: false,
        canEditGeral: false,
        canDelete: false,
      },
      {
        perfil: 'FINANCEIRO',
        canCreate: false,
        canEditLiderada: false,
        canEditGeral: false,
        canDelete: false,
      },
      {
        perfil: 'ESTUDOS',
        canCreate: false,
        canEditLiderada: false,
        canEditGeral: false,
        canDelete: false,
      },
    ];

    it.each(perfisAcomp)(
      'para $perfil, exibe somente ações permitidas em AcompanhamentosPage',
      async ({ perfil, canCreate, canEditLiderada, canEditGeral, canDelete }) => {
        setProfile(perfil);
        mocks.apiFetch.mockResolvedValue({
          data: [
            {
              id: 'ac-1',
              titulo: 'Discipulado Alfa',
              celula_id: 'cel-liderada',
              celula_nome: 'Grupo Alfa',
              progresso_percentual: '40',
              data_limite: null,
              status: 'EM_ANDAMENTO',
              participantes: [],
            },
            {
              id: 'ac-2',
              titulo: 'Discipulado Geral',
              celula_id: null,
              celula_nome: null,
              progresso_percentual: '20',
              data_limite: null,
              status: 'EM_ANDAMENTO',
              participantes: [],
            },
          ],
        });

        renderWithQuery(<AcompanhamentosPage />);

        expect(await screen.findByText('Discipulado Alfa')).toBeTruthy();
        expect(screen.getByRole('button', { name: 'Visualizar Discipulado Alfa' })).toBeTruthy();

        expect(Boolean(screen.queryByRole('button', { name: /Novo Acompanhamento/i }))).toBe(
          canCreate
        );
        expect(Boolean(screen.queryByRole('button', { name: 'Editar Discipulado Alfa' }))).toBe(
          canEditLiderada
        );
        expect(Boolean(screen.queryByRole('button', { name: 'Editar Discipulado Geral' }))).toBe(
          canEditGeral
        );
        expect(Boolean(screen.queryByRole('button', { name: 'Excluir Discipulado Alfa' }))).toBe(
          canDelete
        );
      }
    );
  });

  // =========================================================================
  // 4. EventoDetailPage nos 6 perfis + Inscrição / Cancelamento / codigo_checkin (UX-03 + UX-02)
  // =========================================================================
  describe('UX-03 / UX-02 — EventoDetailPage: RBAC, Inscrição, Cancelamento e codigo_checkin', () => {
    const perfisEvento: Array<{
      perfil: PerfilTeste;
      canCheckin: boolean;
      canListInscricoes: boolean;
    }> = [
      { perfil: 'ADMIN_GLOBAL', canCheckin: true, canListInscricoes: true },
      { perfil: 'ADMIN_LOCAL', canCheckin: true, canListInscricoes: true },
      { perfil: 'LIDER_CELULA', canCheckin: true, canListInscricoes: true },
      { perfil: 'MEMBRO', canCheckin: false, canListInscricoes: false },
      { perfil: 'FINANCEIRO', canCheckin: false, canListInscricoes: true },
      { perfil: 'ESTUDOS', canCheckin: false, canListInscricoes: false },
    ];

    it.each(perfisEvento)(
      'para $perfil, check-in=$canCheckin e listagem de inscritos=$canListInscricoes',
      async ({ perfil, canCheckin, canListInscricoes }) => {
        setProfile(perfil);
        mocks.apiFetch.mockImplementation(async (path: string) => {
          if (path === '/agenda/eventos/ev-1') {
            return {
              data: {
                id: 'ev-1',
                escopo: 'LOCAL',
                titulo: 'Conferência Jovem',
                descricao: null,
                inicio_em: '2026-12-28T19:00:00.000Z',
                fim_em: null,
                local_nome: 'Templo Sede',
                pago: false,
                valor_inscricao: '0',
                status: 'PUBLICADO',
                limite_vagas: 200,
                vagas_ocupadas: 1,
                total_checkins: 0,
                minha_inscricao: null,
              },
            };
          }
          if (path === '/agenda/eventos/ev-1/inscricoes') {
            return {
              data: [
                {
                  id: 'insc-9',
                  pessoa_id: 'p-outro',
                  nome_completo: 'Participante Operacional',
                  igreja_nome: 'IPR São Miguel',
                  status_inscricao: 'CONFIRMADA',
                  codigo_checkin: 'CHK-OPER-01',
                  checkin_em: null,
                },
              ],
            };
          }
          return { data: [] };
        });

        renderWithQuery(
          <Routes>
            <Route path="/agenda/eventos/:id" element={<EventoDetailPage />} />
          </Routes>,
          ['/agenda/eventos/ev-1']
        );

        expect(await screen.findByText('Conferência Jovem')).toBeTruthy();

        expect(Boolean(screen.queryByPlaceholderText(/Digite ou leia o código QR/i))).toBe(
          canCheckin
        );
        if (canListInscricoes) {
          expect(await screen.findByText('Participante Operacional')).toBeTruthy();
        } else {
          expect(screen.queryByText('Participante Operacional')).toBeNull();
          const calledInsc = mocks.apiFetch.mock.calls.some(
            (c) => c[0] === '/agenda/eventos/ev-1/inscricoes'
          );
          expect(calledInsc).toBe(false);
        }
      }
    );

    it('MEMBRO realiza inscrição, visualiza codigo_checkin e cancela inscrição em EventoDetailPage', async () => {
      setProfile('MEMBRO');
      let currentMinhaInscricao: Record<string, unknown> | null = null;

      mocks.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
        if (path === '/agenda/eventos/ev-2' && !init?.method) {
          return {
            data: {
              id: 'ev-2',
              escopo: 'LOCAL',
              titulo: 'Vigília da Juventude',
              descricao: null,
              inicio_em: '2026-12-30T21:00:00.000Z',
              fim_em: null,
              local_nome: 'Templo',
              pago: false,
              valor_inscricao: '0',
              status: 'PUBLICADO',
              limite_vagas: 100,
              vagas_ocupadas: currentMinhaInscricao ? 1 : 0,
              total_checkins: 0,
              minha_inscricao: currentMinhaInscricao,
            },
          };
        }
        if (path === '/agenda/eventos/ev-2/inscricoes' && init?.method === 'POST') {
          currentMinhaInscricao = {
            id: 'insc-self-1',
            pessoa_id: 'p-self',
            igreja_nome: 'IPR São Miguel',
            status_inscricao: 'CONFIRMADA',
            codigo_checkin: 'AB12CD34EF56',
            checkin_em: null,
          };
          return { data: [currentMinhaInscricao] };
        }
        if (
          path === '/agenda/eventos/ev-2/inscricoes/insc-self-1/cancelar' &&
          init?.method === 'PATCH'
        ) {
          currentMinhaInscricao = null;
          return { data: { id: 'insc-self-1', status_inscricao: 'CANCELADA' } };
        }
        return { data: [] };
      });

      renderWithQuery(
        <Routes>
          <Route path="/agenda/eventos/:id" element={<EventoDetailPage />} />
        </Routes>,
        ['/agenda/eventos/ev-2']
      );

      expect(await screen.findByText('Vigília da Juventude')).toBeTruthy();

      fireEvent.click(screen.getByRole('button', { name: /Inscrever-se/i }));

      await waitFor(() => {
        expect(mocks.apiFetch).toHaveBeenCalledWith(
          '/agenda/eventos/ev-2/inscricoes',
          expect.objectContaining({
            method: 'POST',
            body: JSON.stringify({ pessoa_ids: ['p-self'] }),
          })
        );
      });

      expect((await screen.findByTestId('meu-codigo-checkin')).textContent).toBe('AB12CD34EF56');

      fireEvent.click(screen.getByRole('button', { name: /Cancelar inscrição/i }));

      await waitFor(() => {
        expect(mocks.apiFetch).toHaveBeenCalledWith(
          '/agenda/eventos/ev-2/inscricoes/insc-self-1/cancelar',
          expect.objectContaining({ method: 'PATCH' })
        );
      });

      expect(await screen.findByRole('button', { name: /Inscrever-se/i })).toBeTruthy();
    });
  });

  // =========================================================================
  // 5. PessoasListPage, PessoaDetailPage e PessoaFormPage (UX-03, UX-02, FE-08)
  // =========================================================================
  describe('UX-03 / UX-02 / FE-08 — Pessoas: RBAC, Aprovação/Mesclagem, Transferência de Igreja, Endereço, Cargos e Campos Adicionais', () => {
    it('PessoasListPage: LIDER_CELULA não vê lote/Aprovar/Desativar/Excluir; card mobile "Abrir" aponta para /pessoas/:id', async () => {
      setProfile('LIDER_CELULA');
      mocks.apiFetch.mockResolvedValue({
        data: [
          {
            id: 'p-10',
            igreja_id: 'ig-1',
            igreja_nome: 'IPR São Miguel',
            foto_url: null,
            nome_completo: 'João Membro',
            telefone: '11999990000',
            email: 'joao@ig.org',
            idade: 22,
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

      renderWithQuery(<PessoasListPage />);

      expect((await screen.findAllByText('João Membro')).length).toBeGreaterThanOrEqual(1);
      expect(screen.queryByRole('checkbox', { name: /Selecionar todas/i })).toBeNull();
      expect(screen.queryByRole('button', { name: /Aprovar/i })).toBeNull();
      expect(screen.queryByRole('button', { name: /Desativar/i })).toBeNull();
      expect(screen.queryByRole('button', { name: /Excluir/i })).toBeNull();

      const abrirLink = screen.getByRole('link', { name: 'Abrir' });
      expect(abrirLink.getAttribute('href')).toBe('/pessoas/p-10');
    });

    it('PessoasListPage: ADMIN_LOCAL aprova (APROVAR_NOVO) e mescla (MESCLAR) PENDENTE_REVISAO via modal', async () => {
      setProfile('ADMIN_LOCAL');
      mocks.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
        if (path.startsWith('/pessoas?status=ATIVO')) {
          return {
            data: [
              {
                id: 'p-existente',
                igreja_id: 'ig-1',
                igreja_nome: 'IPR São Miguel',
                foto_url: null,
                nome_completo: 'Maria Existente',
                email: 'maria@ig.org',
                telefone: '+5511988887777',
                status: 'ATIVO',
              },
            ],
            meta: {
              total: 1,
              page: 1,
              perPage: 25,
              totalPages: 1,
              countsByStatus: { ATIVO: 1, VISITANTE: 0, PENDENTE_REVISAO: 1, INATIVO: 0 },
            },
          };
        }
        if (path.startsWith('/pessoas?')) {
          return {
            data: [
              {
                id: 'p-pend-1',
                igreja_id: 'ig-1',
                igreja_nome: 'IPR São Miguel',
                foto_url: null,
                nome_completo: 'Maria Pendente',
                email: 'maria@ig.org',
                telefone: '+5511988887777',
                status: 'PENDENTE_REVISAO',
              },
            ],
            meta: {
              total: 1,
              page: 1,
              perPage: 100,
              totalPages: 1,
              countsByStatus: { ATIVO: 1, VISITANTE: 0, PENDENTE_REVISAO: 1, INATIVO: 0 },
            },
          };
        }
        if (path === '/pessoas/pendentes') {
          return {
            data: [
              {
                id: 'p-pend-1',
                igreja_id: 'ig-1',
                nome_completo: 'Maria Pendente',
                possiveis_duplicatas: [
                  {
                    id: 'p-existente',
                    nome_completo: 'Maria Existente',
                    email: 'maria@ig.org',
                    telefone: '+5511988887777',
                    status: 'ATIVO',
                  },
                ],
              },
            ],
          };
        }
        if (path === '/pessoas/pendentes/p-pend-1/aprovar' && init?.method === 'POST') {
          return { data: { id: 'p-existente' } };
        }
        return { data: [] };
      });

      renderWithQuery(<PessoasListPage />);

      // Trocar para a aba Pendentes
      fireEvent.click(await screen.findByRole('button', { name: /Pendentes/i }));

      // Botões Aprovar aparecem no card mobile e na tabela desktop
      const aprovarBtns = await screen.findAllByRole('button', { name: /Aprovar/i });
      expect(aprovarBtns.length).toBeGreaterThanOrEqual(2);

      // Fluxo MESCLAR
      fireEvent.click(aprovarBtns[0]!);
      expect(await screen.findByText('Revisar Autocadastro Pendente')).toBeTruthy();

      fireEvent.click(screen.getByLabelText(/Mesclar Existente/i));
      const dupRadio = await screen.findByRole('radio', { name: /Maria Existente/i });
      fireEvent.click(dupRadio);
      fireEvent.click(screen.getByRole('button', { name: 'Confirmar Mesclagem' }));

      await waitFor(() => {
        expect(mocks.apiFetch).toHaveBeenCalledWith(
          '/pessoas/pendentes/p-pend-1/aprovar',
          expect.objectContaining({
            method: 'POST',
            body: JSON.stringify({ acao: 'MESCLAR', targetPessoaId: 'p-existente' }),
          })
        );
      });

      // Fluxo APROVAR_NOVO
      fireEvent.click((await screen.findAllByRole('button', { name: /Aprovar/i }))[0]!);
      fireEvent.click(await screen.findByRole('button', { name: 'Confirmar Aprovação' }));

      await waitFor(() => {
        expect(mocks.apiFetch).toHaveBeenCalledWith(
          '/pessoas/pendentes/p-pend-1/aprovar',
          expect.objectContaining({
            method: 'POST',
            body: JSON.stringify({ acao: 'APROVAR_NOVO', status_final: 'ATIVO' }),
          })
        );
      });
    });

    it('PessoaDetailPage: LIDER_CELULA oculta Editar fora de celulasLideradas e ADMIN_LOCAL transfere de igreja', async () => {
      setProfile('LIDER_CELULA');
      mocks.apiFetch.mockResolvedValue({
        data: {
          id: 'p-fora',
          igreja_id: 'ig-1',
          igreja_nome: 'IPR São Miguel',
          foto_url: null,
          nome_completo: 'Pessoa Outro Grupo',
          genero: 'MASCULINO',
          estado_civil: 'SOLTEIRO',
          escolaridade: 'ENSINO_MEDIO',
          status: 'ATIVO',
          celula_ids: ['cel-outra'],
        },
      });

      renderWithQuery(
        <Routes>
          <Route path="/pessoas/:id" element={<PessoaDetailPage />} />
        </Routes>,
        ['/pessoas/p-fora']
      );

      expect(await screen.findByText('Pessoa Outro Grupo')).toBeTruthy();
      expect(screen.queryByRole('link', { name: /Editar/i })).toBeNull();
      expect(screen.queryByRole('button', { name: /Transferir de Grupo/i })).toBeNull();
      expect(screen.queryByRole('button', { name: /Transferir de Igreja/i })).toBeNull();

      cleanup();
      setProfile('ADMIN_LOCAL');
      mocks.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
        if (path === '/pessoas/p-fora') {
          return {
            data: {
              id: 'p-fora',
              igreja_id: 'ig-1',
              igreja_nome: 'IPR São Miguel',
              foto_url: null,
              nome_completo: 'Pessoa Transferível',
              genero: 'MASCULINO',
              estado_civil: 'SOLTEIRO',
              escolaridade: 'ENSINO_MEDIO',
              status: 'ATIVO',
              cargos: [{ id: 'cg-1', escopo: 'LOCAL', nome: 'Diácono' }],
              campos_adicionais: [
                { campo_id: 'ca-1', rotulo: 'Camiseta', tipo_campo: 'SHORT_TEXT', valor_texto: 'M' },
              ],
            },
          };
        }
        if (path === '/igrejas?ativo=true') {
          return {
            data: [
              { id: 'ig-1', nome_igreja: 'IPR São Miguel', nome_juventude: 'GAAJ', ativo: true },
              { id: 'ig-2', nome_igreja: 'IPR Penha', nome_juventude: 'Penha', ativo: true },
            ],
          };
        }
        if (path === '/pessoas/p-fora/transferir' && init?.method === 'POST') {
          return { data: { id: 'tr-1' } };
        }
        return { data: [] };
      });

      renderWithQuery(
        <Routes>
          <Route path="/pessoas/:id" element={<PessoaDetailPage />} />
          <Route path="/pessoas" element={<div data-testid="pessoas-root">Lista</div>} />
        </Routes>,
        ['/pessoas/p-fora']
      );

      expect(await screen.findByText('Pessoa Transferível')).toBeTruthy();
      expect(screen.getByText('Diácono')).toBeTruthy();
      expect(screen.getByText(/Camiseta/i)).toBeTruthy();

      fireEvent.click(screen.getByRole('button', { name: /Transferir de Igreja/i }));
      const selectDestino = await screen.findByLabelText('Igreja de Destino *');
      await screen.findByRole('option', { name: 'Penha — IPR Penha' });
      fireEvent.change(selectDestino, { target: { value: 'ig-2' } });
      fireEvent.change(screen.getByLabelText('Motivo da Transferência *'), {
        target: { value: 'Mudança de residência para outro bairro' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Confirmar Transferência' }));

      await waitFor(() => {
        expect(mocks.apiFetch).toHaveBeenCalledWith(
          '/pessoas/p-fora/transferir',
          expect.objectContaining({
            method: 'POST',
            body: JSON.stringify({
              igreja_destino_id: 'ig-2',
              motivo: 'Mudança de residência para outro bairro',
            }),
          })
        );
      });
    });

    it('PessoaFormPage renderiza endereço completo (FE-08), Cargos Ministeriais e Campos Adicionais (UX-02)', async () => {
      setProfile('ADMIN_LOCAL');
      mocks.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
        if (path === '/pessoas/categorias') return { data: [] };
        if (path === '/pessoas/cargos') {
          return { data: [{ id: 'cargo-1', escopo: 'LOCAL', nome: 'Presbítero' }] };
        }
        if (path === '/pessoas/campos-adicionais') {
          return {
            data: [
              { id: 'campo-1', escopo: 'LOCAL', rotulo: 'Tamanho Camiseta', tipo_campo: 'SHORT_TEXT' },
            ],
          };
        }
        if (path === '/pessoas' && init?.method === 'POST') {
          return { data: { id: 'p-new' } };
        }
        return { data: [] };
      });

      renderWithQuery(
        <Routes>
          <Route path="/pessoas/novo" element={<PessoaFormPage />} />
          <Route path="/pessoas" element={<div>Lista</div>} />
        </Routes>,
        ['/pessoas/novo']
      );

      expect(screen.getByLabelText('Logradouro / Rua')).toBeTruthy();
      expect(screen.getByLabelText('Número')).toBeTruthy();
      expect(screen.getByLabelText('Cidade')).toBeTruthy();
      expect(screen.getByLabelText('UF / Estado')).toBeTruthy();

      const cargoCheckbox = await screen.findByLabelText('Presbítero');
      const campoInput = await screen.findByLabelText('Tamanho Camiseta');

      fireEvent.change(screen.getByLabelText('Logradouro / Rua'), {
        target: { value: 'Av. Paulista' },
      });
      fireEvent.change(screen.getByLabelText('Número'), { target: { value: '1000' } });
      fireEvent.change(screen.getByLabelText('UF / Estado'), { target: { value: 'SP' } });
      fireEvent.click(cargoCheckbox);
      fireEvent.change(campoInput, { target: { value: 'GG' } });

      const nomeInput = document.querySelector('input[required]') as HTMLInputElement;
      fireEvent.change(nomeInput, { target: { value: 'Carlos Completo' } });
      fireEvent.click(screen.getByRole('button', { name: /Salvar/i }));

      await waitFor(() => {
        const postCall = mocks.apiFetch.mock.calls.find(
          (c) => c[0] === '/pessoas' && c[1]?.method === 'POST'
        );
        expect(postCall).toBeTruthy();
        const body = JSON.parse(String(postCall?.[1]?.body ?? '{}'));
        expect(body.endereco_logradouro).toBe('Av. Paulista');
        expect(body.endereco_numero).toBe('1000');
        expect(body.endereco_estado).toBe('SP');
        expect(body.cargo_ids).toEqual(['cargo-1']);
        expect(body.campos_adicionais).toEqual([{ campo_id: 'campo-1', valor_texto: 'GG' }]);
      });
    });
  });

  // =========================================================================
  // 6. CelulasListPage, CelulaDetailPage e EstudosPage (FE-06, UX-03, UX-02)
  // =========================================================================
  describe('FE-06 / UX-03 / UX-02 — Grupos (escopo celulasLideradas) e Exclusão de Categoria de Estudo', () => {
    it('CelulasListPage e CelulaDetailPage restringem edição de LIDER_CELULA apenas aos grupos liderados', async () => {
      setProfile('LIDER_CELULA');
      mocks.apiFetch.mockImplementation(async (path: string) => {
        if (path === '/celula-categorias') return { data: [] };
        if (path.startsWith('/celulas?')) {
          return {
            data: [
              {
                id: 'cel-liderada',
                igreja_id: 'ig-1',
                nome: 'Grupo Alfa',
                dia_semana: 'QUARTA',
                perfil_genero: 'AMBOS',
                status: 'ATIVO',
                total_membros: 5,
              },
              {
                id: 'cel-outra',
                igreja_id: 'ig-1',
                nome: 'Grupo Beta',
                dia_semana: 'SEXTA',
                perfil_genero: 'AMBOS',
                status: 'ATIVO',
                total_membros: 4,
              },
            ],
            meta: { total: 2, page: 1, total_pages: 1 },
          };
        }
        if (path === '/celulas/cel-outra') {
          return {
            data: {
              id: 'cel-outra',
              igreja_id: 'ig-1',
              nome: 'Grupo Beta',
              dia_semana: 'SEXTA',
              perfil_genero: 'AMBOS',
              status: 'ATIVO',
              membros: [],
              celulas_filhas: [],
            },
          };
        }
        return { data: [] };
      });

      renderWithQuery(<CelulasListPage />);
      expect(await screen.findByRole('heading', { name: 'Grupo Alfa' })).toBeTruthy();
      expect(screen.getByRole('heading', { name: 'Grupo Beta' })).toBeTruthy();

      const editLinks = screen.getAllByRole('link', { name: /Editar/i });
      expect(editLinks).toHaveLength(1);
      expect(editLinks[0]?.getAttribute('href')).toBe('/celulas/cel-liderada/editar');

      cleanup();
      renderWithQuery(
        <Routes>
          <Route path="/celulas/:id" element={<CelulaDetailPage />} />
        </Routes>,
        ['/celulas/cel-outra']
      );

      expect(await screen.findByRole('heading', { name: 'Grupo Beta' })).toBeTruthy();
      expect(screen.queryByRole('link', { name: /Editar/i })).toBeNull();
      expect(screen.queryByRole('button', { name: /Nova reunião/i })).toBeNull();
    });

    it('EstudosPage permite excluir categoria de estudo local para ESTUDOS/ADMIN_LOCAL respeitando escopo PRESBITERIO', async () => {
      setProfile('ESTUDOS');
      mocks.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
        if (path === '/ensino/estudos/categorias') {
          return {
            data: [
              { id: 'cat-local', nome: 'Série Local', escopo: 'LOCAL' },
              { id: 'cat-presb', nome: 'Série Presbitério', escopo: 'PRESBITERIO' },
            ],
          };
        }
        if (path === '/ensino/estudos/categorias/cat-local' && init?.method === 'DELETE') {
          return { deleted: true };
        }
        if (path.startsWith('/ensino/estudos')) {
          return { data: [], meta: { page: 1, per_page: 20, total: 0, total_pages: 1 } };
        }
        return { data: [] };
      });

      renderWithQuery(<EstudosPage />);
      fireEvent.click(await screen.findByRole('button', { name: /Adicionar estudo/i }));

      expect(await screen.findByRole('button', { name: 'Excluir categoria Série Local' })).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Excluir categoria Série Presbitério' })).toBeNull();

      fireEvent.click(screen.getByRole('button', { name: 'Excluir categoria Série Local' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Excluir' }));

      await waitFor(() => {
        expect(mocks.apiFetch).toHaveBeenCalledWith('/ensino/estudos/categorias/cat-local', {
          method: 'DELETE',
        });
      });
    });
  });

  // =========================================================================
  // 7. OrcamentosPage — Grade editável mensal (UX-02)
  // =========================================================================
  describe('UX-02 — OrcamentosPage: grade editável mensal com upsertOrcamentoLinhas', () => {
    it.each(['ADMIN_LOCAL', 'FINANCEIRO'] as const)(
      'para %s, renderiza grade Jan-Dez, edita valores e chama PATCH /financeiro/orcamentos/:id/linhas',
      async (perfil) => {
        setProfile(perfil);
        mocks.apiFetch.mockImplementation(async (path: string, init?: RequestInit) => {
          if (path.startsWith('/financeiro/orcamentos?')) {
            return {
              data: [
                {
                  id: 'orc-1',
                  ano_fiscal: 2026,
                  nome: 'Orçamento 2026',
                  metodo_contabil: 'CAIXA',
                  versao_rotulo: 'v1',
                  status: 'RASCUNHO',
                  observacoes: null,
                },
              ],
            };
          }
          if (path === '/financeiro/orcamentos/orc-1') {
            return {
              data: {
                orcamento: {
                  id: 'orc-1',
                  ano_fiscal: 2026,
                  nome: 'Orçamento 2026',
                  metodo_contabil: 'CAIXA',
                  versao_rotulo: 'v1',
                  status: 'RASCUNHO',
                  observacoes: null,
                },
                moeda: 'BRL',
                resumo: {
                  receitas_planejadas: '0.00',
                  receitas_realizadas: '0.00',
                  despesas_planejadas: '0.00',
                  despesas_realizadas: '0.00',
                  saldo_planejado: '0.00',
                  saldo_realizado: '0.00',
                  execucao_receitas_pct: 0,
                  execucao_despesas_pct: 0,
                  desvio_saldo: '0.00',
                  saldo_projetado: '0.00',
                  nao_classificado_receitas: '0.00',
                  nao_classificado_despesas: '0.00',
                },
                linhas: [],
              },
            };
          }
          if (path === '/financeiro/categorias') {
            return {
              data: [
                { id: 'cat-rec-1', nome: 'Ofertas', descricao: null, tipo: 'RECEITA' },
              ],
            };
          }
          if (path === '/financeiro/centros-custos') {
            return { data: [] };
          }
          if (path === '/financeiro/orcamentos/orc-1/linhas' && init?.method === 'PATCH') {
            return { data: { linhas: [] } };
          }
          return { data: [] };
        });

        renderWithQuery(<OrcamentosPage />);

        const janInput = (await screen.findByLabelText('Ofertas - Jan')) as HTMLInputElement;
        fireEvent.change(janInput, { target: { value: '1500.50' } });

        fireEvent.click(screen.getByRole('button', { name: /Salvar Planejamento/i }));

        await waitFor(() => {
          expect(mocks.apiFetch).toHaveBeenCalledWith(
            '/financeiro/orcamentos/orc-1/linhas',
            expect.objectContaining({
              method: 'PATCH',
              body: JSON.stringify({
                linhas: [
                  {
                    categoria_id: 'cat-rec-1',
                    centro_custo_id: null,
                    mes: 1,
                    valor_planejado: 1500.5,
                  },
                ],
              }),
            })
          );
        });
      }
    );
  });
});
