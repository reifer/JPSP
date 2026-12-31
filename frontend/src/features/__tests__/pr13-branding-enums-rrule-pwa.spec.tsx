import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TenantSwitcher } from '../../components/layout/TenantSwitcher';
import { TenantThemeProvider } from '../../contexts/TenantThemeContext';
import { PublicOnlyRoute } from '../../App';
import { CalendarioPage } from '../agenda/CalendarioPage';
import { buildRruleString, describeRrulePtBr } from '../agenda/RecorrenciaRruleBuilder';
import { ForceChangePasswordPage } from '../auth/ForceChangePasswordPage';
import { DashboardIgrejaPage } from '../dashboard/DashboardIgrejaPage';
import { DashboardPresbiterioPage } from '../dashboard/DashboardPresbiterioPage';
import { FinanceiroOverviewPage } from '../financeiro/FinanceiroOverviewPage';
import { OrcamentosPage } from '../financeiro/OrcamentosPage';
import { AutocadastroPublicoPage } from '../pessoas/AutocadastroPublicoPage';
import { PessoaHistoricoPage } from '../pessoas/PessoaHistoricoPage';
import { formatWhatsAppHref } from '../../lib/phone';

const mocks = vi.hoisted(() => ({
  auth: {} as Record<string, unknown>,
  apiFetch: vi.fn(),
  getCalendario: vi.fn(),
  createAtividade: vi.fn(),
  listAgendaCategorias: vi.fn(),
}));

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => mocks.auth,
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('../../lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/api-client')>();
  return {
    ...actual,
    apiFetch: (...args: unknown[]) => mocks.apiFetch(...args),
  };
});

vi.mock('../agenda/agendaApi', async () => {
  const actual = await vi.importActual<typeof import('../agenda/agendaApi')>('../agenda/agendaApi');
  return {
    ...actual,
    getCalendario: (...args: unknown[]) => mocks.getCalendario(...args),
    createAtividade: (...args: unknown[]) => mocks.createAtividade(...args),
    listAgendaCategorias: (...args: unknown[]) => mocks.listAgendaCategorias(...args),
  };
});

function renderWithQuery(ui: React.ReactElement, initialEntries = ['/']) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('PR-13 [P2] — Branding/Domínio, Tradução pt-BR, RRULE Visual, PWA Head Links e Auth Redirect', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    if (typeof globalThis.ResizeObserver === 'undefined') {
      globalThis.ResizeObserver = class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
    }
    mocks.getCalendario.mockResolvedValue({ data: [] });
    mocks.listAgendaCategorias.mockResolvedValue({ data: [] });
  });

  afterEach(() => {
    cleanup();
  });

  it('UX-07 & FE-10: TenantSwitcher padroniza "${nome_juventude} — ${nome_igreja}" e TenantThemeProvider atualiza manifest/apple-touch-icon e fallback GRP', async () => {
    document.head.innerHTML =
      '<link rel="manifest" href="/api/v1/public/manifest.webmanifest" />' +
      '<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />' +
      '<meta name="theme-color" content="#1E3A8A" />';

    mocks.auth = {
      usuario: { is_global_admin: true },
      presbiterio: null,
      celulasLideradas: [],
      contextoAtivo: {
        modo: 'LOCAL',
        papel_codigo: 'ADMIN_GLOBAL',
        igreja_id: 'ig-1',
        igreja_slug: 'ipr-sao-miguel',
        nome_juventude: 'GAAJ',
        nome_igreja: 'IPR São Miguel',
        cor_primaria: '#1E3A8A',
      },
      contextosDisponiveis: [],
      switchContext: vi.fn(),
    };

    mocks.apiFetch.mockResolvedValue({
      data: [
        { id: 'ig-1', nome_juventude: 'GAAJ', nome_igreja: 'IPR São Miguel', ativo: true },
        { id: 'ig-2', nome_juventude: 'Penha', nome_igreja: 'IPR Penha', ativo: true },
      ],
    });

    renderWithQuery(
      <TenantThemeProvider>
        <TenantSwitcher />
      </TenantThemeProvider>
    );

    expect(await screen.findByRole('option', { name: 'GAAJ — IPR São Miguel' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Penha — IPR Penha' })).toBeTruthy();

    await waitFor(() => {
      const manifestEl = document.querySelector('link[rel="manifest"]') as HTMLLinkElement;
      const appleEl = document.querySelector('link[rel="apple-touch-icon"]') as HTMLLinkElement;
      expect(manifestEl.getAttribute('href')).toBe(
        '/api/v1/public/manifest.webmanifest?igreja=ipr-sao-miguel'
      );
      expect(appleEl.getAttribute('href')).toBe(
        '/api/v1/public/icone-pwa/180?igreja=ipr-sao-miguel'
      );
    });
  });

  it('UX-07: AutocadastroPublicoPage hidrata branding público da igreja (logo, nome_juventude e nome_igreja)', async () => {
    mocks.apiFetch.mockImplementation(async (path: string) => {
      if (String(path).includes('/public/igrejas/vila-nova/branding')) {
        return {
          data: {
            slug: 'vila-nova',
            nome_igreja: 'IPR Vila Nova',
            nome_juventude: 'Conectados',
            cor_primaria: '#0F766E',
            logo_url: '/uploads/logos/vila-nova.png',
            presbiterio_nome: 'Lighthouse Sistema de Gestão Ministerial',
          },
        };
      }
      return { data: {} };
    });

    renderWithQuery(
      <Routes>
        <Route path="/cadastro/:slug" element={<AutocadastroPublicoPage />} />
      </Routes>,
      ['/cadastro/vila-nova']
    );

    expect(await screen.findByText('Conectados — IPR Vila Nova')).toBeTruthy();
    const logo = screen.getByAltText('Conectados — IPR Vila Nova') as HTMLImageElement;
    expect(logo.src).toContain('/uploads/logos/vila-nova.png');
  });

  it('UX-07 & UX-13 & UX-14: remove "13 Igrejas", corrige "Grupos Ativos / Inativos", traduz auditoria/enums e normaliza wa.me/+55', async () => {
    expect(formatWhatsAppHref('(11) 99999-8888')).toBe('https://wa.me/5511999998888');
    expect(formatWhatsAppHref('+55 (11) 98888-7777')).toBe('https://wa.me/5511988887777');

    // DashboardPresbiterioPage sem "13 Igrejas"
    mocks.auth = {
      contextoAtivo: { modo: 'PRESBITERIO', papel_codigo: 'ADMIN_GLOBAL', designacoes: [] },
      switchContext: vi.fn(),
    };
    mocks.apiFetch.mockImplementation(async (path: string) => {
      if (String(path).startsWith('/dashboard/presbiterio')) {
        return {
          data: {
            kpis: {
              jovens_ativos: 120,
              celulas_ativas: 8,
              celulas_inativas: 1,
              assiduidade_media_pct: 80,
              pessoas_sem_celula: 5,
              inscritos_eventos_globais: 30,
            },
            comparativo_igrejas: [
              {
                igreja_id: 'ig-1',
                nome_igreja: 'IPR São Miguel',
                nome_juventude: 'GAAJ',
                jovens_ativos: 60,
                celulas_ativas: 4,
                assiduidade_pct: 85,
              },
              {
                igreja_id: 'ig-2',
                nome_igreja: 'IPR Penha',
                nome_juventude: 'Penha',
                jovens_ativos: 60,
                celulas_ativas: 4,
                assiduidade_pct: 75,
              },
            ],
            celulas_em_risco: [],
          },
        };
      }
      if (String(path).startsWith('/dashboard/igreja')) {
        return {
          data: {
            kpis: {
              jovens_ativos: 60,
              visitantes_pendentes_revisao: 2,
              celulas_ativas: 4,
              celulas_inativas: 1,
              assiduidade_geral_pct: 85,
              pessoas_sem_celula: 3,
              alunos_ensino_ativos: 10,
              saldo_atual: '1500.00',
            },
            graficos: { assiduidade_por_celula: [] },
            radar_evasao: [
              {
                celula_id: 'c-1',
                celula_nome: 'Grupo Alfa',
                pessoa_id: 'p-1',
                nome_completo: 'Lucas Evasão',
                faltas_consecutivas: 4,
                nivel_alerta: 'CRITICO',
                telefone: '(11) 99999-8888',
              },
            ],
            ranking_mais_presentes: [],
          },
        };
      }
      if (String(path).startsWith('/pessoas/historico')) {
        return {
          data: [
            {
              id: 'h-1',
              acao: 'HARD_DELETE',
              entidade: 'pessoas',
              email_login: 'admin@teste.org',
              created_at: '2026-12-20T12:00:00.000Z',
            },
          ],
        };
      }
      if (String(path).startsWith('/financeiro/visao-geral')) {
        return {
          data: {
            escopo: 'PRESBITERIO',
            moeda: 'BRL',
            saldo_total: '1000.00',
            contas: [],
            kpis: {
              recebido_hoje: '100.00',
              pago_hoje: '50.00',
              a_receber_hoje: '0.00',
              a_pagar_hoje: '0.00',
              recebimentos_atraso: '0.00',
              pagamentos_atraso: '0.00',
              janela_receitas: '1200.00',
              janela_despesas: '400.00',
            },
            resumo_anual: [],
            resumo_mensal: [],
          },
        };
      }
      if (String(path).startsWith('/financeiro/orcamentos')) {
        return { data: [] };
      }
      return { data: [] };
    });

    renderWithQuery(<DashboardPresbiterioPage />);
    expect(await screen.findByText('Saúde das 2 Igrejas (Drill-down)')).toBeTruthy();
    expect(screen.queryByText(/13 Igrejas/)).toBeNull();
    expect(screen.getByText('GAAJ — IPR São Miguel')).toBeTruthy();

    cleanup();
    renderWithQuery(<DashboardIgrejaPage />);
    expect(await screen.findByText('Grupos Ativos / Inativos')).toBeTruthy();
    expect(screen.getByText(/Crítico/)).toBeTruthy();
    const waLink = screen.getByRole('link', { name: /WhatsApp/i }) as HTMLAnchorElement;
    expect(waLink.href).toBe('https://wa.me/5511999998888');

    cleanup();
    renderWithQuery(<PessoaHistoricoPage />);
    expect(await screen.findByText('Exclusão definitiva')).toBeTruthy();
    expect(screen.queryByText('HARD_DELETE')).toBeNull();

    cleanup();
    renderWithQuery(<FinanceiroOverviewPage />);
    expect(await screen.findByText('Consolidado das Igrejas')).toBeTruthy();
    expect(screen.queryByText(/13 Igrejas/)).toBeNull();
    expect(await screen.findByText('Receitas previstas (Mês Atual)')).toBeTruthy();

    cleanup();
    renderWithQuery(<OrcamentosPage />);
    expect(await screen.findByLabelText('Nome do Orçamento')).toBeTruthy();

    cleanup();
    mocks.auth = {
      usuario: { email_login: 'u@teste.org', primeiro_acesso_concluido: true, mustChangePassword: true },
      login: vi.fn(),
      markPasswordChanged: vi.fn(),
      logout: vi.fn(),
    };
    renderWithQuery(<ForceChangePasswordPage />);
    expect(screen.getByText('Requisitos da nova senha:')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mostrar confirmação de senha' })).toBeTruthy();
  });

  it('UX-07: CalendarioPage usa construtor visual de RRULE e link .ics de presbiterio sem fallback igreja-01', async () => {
    mocks.auth = {
      contextoAtivo: {
        modo: 'PRESBITERIO',
        papel_codigo: 'ADMIN_GLOBAL',
        igreja_id: null,
        igreja_slug: null,
      },
    };
    mocks.apiFetch.mockResolvedValue({ data: [] });
    mocks.createAtividade.mockResolvedValue({ data: { id: 'at-1' } });

    const rruleStr = buildRruleString({
      freq: 'WEEKLY',
      interval: 1,
      byday: ['SA'],
      endMode: 'COUNT',
      count: 4,
      untilDate: '',
    });
    expect(rruleStr).toBe('FREQ=WEEKLY;BYDAY=SA;COUNT=4');
    expect(describeRrulePtBr(rruleStr)).toContain('Sábado');

    renderWithQuery(<CalendarioPage />);

    const icsBtn = await screen.findByRole('button', {
      name: /Assinar Agenda do Presbitério \(\.ics\)/i,
    });
    fireEvent.click(icsBtn);
    const icsInput = (await screen.findByLabelText('Link do calendário .ics')) as HTMLInputElement;
    expect(icsInput.value).toContain('/public/presbiterio/agenda.ics');
    expect(icsInput.value).not.toContain('igreja-01');

    fireEvent.click(screen.getByRole('button', { name: /Nova Atividade/i }));
    fireEvent.change(screen.getByPlaceholderText('Título da atividade'), {
      target: { value: 'Encontro Semanal' },
    });
    fireEvent.click(screen.getByLabelText('Repetir atividade (opcional)'));

    expect(screen.queryByPlaceholderText(/FREQ=WEEKLY/i)).toBeNull();
    fireEvent.change(screen.getByLabelText('Término da repetição'), {
      target: { value: 'COUNT' },
    });
    fireEvent.change(screen.getByLabelText('Quantidade de ocorrências'), {
      target: { value: '4' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() => {
      expect(mocks.createAtividade).toHaveBeenCalledWith(
        expect.objectContaining({
          titulo: 'Encontro Semanal',
          rrule: 'FREQ=WEEKLY;BYDAY=SA;COUNT=4',
        })
      );
    });
  });

  it('FE-12: PublicOnlyRoute redireciona usuário já autenticado fora de /login', async () => {
    mocks.auth = {
      isAuthenticated: true,
      isLoading: false,
      mustChangePassword: false,
    };

    renderWithQuery(
      <Routes>
        <Route
          path="/login"
          element={
            <PublicOnlyRoute>
              <div>Tela de Login</div>
            </PublicOnlyRoute>
          }
        />
        <Route path="/" element={<div>Dashboard Principal</div>} />
      </Routes>,
      ['/login']
    );

    expect(await screen.findByText('Dashboard Principal')).toBeTruthy();
    expect(screen.queryByText('Tela de Login')).toBeNull();
  });
});
