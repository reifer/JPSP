import fs from 'node:fs';
import path from 'node:path';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TenantThemeProvider, useTenantTheme } from '../../contexts/TenantThemeContext';
import { IgrejasAdminPage } from '../core/IgrejasAdminPage';
import { FinanceiroRelatoriosPage } from '../financeiro/FinanceiroRelatoriosPage';
import { PessoaRelatoriosPage } from '../pessoas/PessoaRelatoriosPage';
import {
  API_BASE_URL,
  apiDownloadBlob,
  extractFilenameFromContentDisposition,
  registerAuthSessionListeners,
  setAuthHeadersState,
} from '../../lib/api-client';
import {
  applyTenantThemeCssVars,
  ensureAccessibleTextOnWhite,
  evaluatePrimaryColorContrast,
  getContrastRatio,
  getRelativeLuminance,
  hexToRgbChannels,
  normalizeHexColor,
  ON_PRIMARY_DARK,
  ON_PRIMARY_LIGHT,
  resolveOnPrimaryColor,
  WCAG_AA_MIN_CONTRAST,
} from '../../lib/theme-colors';

const authMockState = vi.hoisted(() => ({
  contextoAtivo: {
    modo: 'LOCAL' as 'LOCAL' | 'PRESBITERIO',
    igreja_id: 'igreja-a',
    papel_codigo: 'ADMIN_GLOBAL',
    nome_igreja: 'Igreja Teste',
    nome_juventude: 'Juventude Teste',
    cor_primaria: '#1E3A8A',
    logo_url: null as string | null,
    celula_nome: null as string | null,
  },
  presbiterio: {
    id: 'presb-1',
    nome: 'Presbitério Teste',
    sigla: 'JPSP',
    nome_ministerio: 'Lighthouse',
    logo_url: null as string | null,
  },
  celulasLideradas: [] as Array<{ id: string; nome: string; igreja_id: string }>,
  updatePresbiterioBrandingState: vi.fn(),
}));

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => authMockState,
}));

vi.mock('recharts', async () => {
  const React = await import('react');
  return {
    ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
      <div data-testid="recharts-responsive">{children}</div>
    ),
    BarChart: ({ children }: { children: React.ReactNode }) => (
      <div data-testid="recharts-barchart">{children}</div>
    ),
    Bar: ({ fill, dataKey }: { fill?: string; dataKey?: string }) => (
      <div data-testid={`recharts-bar-${String(dataKey ?? 'bar')}`} data-fill={fill} />
    ),
    XAxis: () => null,
    YAxis: () => null,
    Tooltip: () => null,
    CartesianGrid: () => null,
  };
});

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

describe('PR-05 (FE-02) — Exportação financeira autenticada via api-client', () => {
  const originalFetch = globalThis.fetch;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    setAuthHeadersState({
      accessToken: 'jwt-tenant-a-token',
      modo: 'LOCAL',
      igrejaId: 'igreja-a-uuid',
    });
    URL.createObjectURL = vi.fn(() => 'blob:mock-relatorio-url');
    URL.revokeObjectURL = vi.fn();
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
    registerAuthSessionListeners({ onSessionRefreshed: null, onSessionExpired: null });
    setAuthHeadersState({ accessToken: null, modo: 'LOCAL', igrejaId: null });
    vi.restoreAllMocks();
  });

  it('extrai filename de Content-Disposition simples e RFC 5987 UTF-8', () => {
    expect(
      extractFilenameFromContentDisposition('attachment; filename="fluxo-caixa-mensal.csv"')
    ).toBe('fluxo-caixa-mensal.csv');
    expect(
      extractFilenameFromContentDisposition(
        "attachment; filename*=UTF-8''relat%C3%B3rio-2026.pdf"
      )
    ).toBe('relatório-2026.pdf');
    expect(extractFilenameFromContentDisposition(null)).toBeNull();
  });

  it('substitui links diretos por botões autenticados e envia Bearer + headers de tenant + período com Blob e revokeObjectURL', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('formato=json')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              tipo: 'fluxo-caixa-mensal',
              titulo: 'Fluxo de Caixa Mensal',
              moeda: 'BRL',
              colunas: ['periodo', 'receitas', 'despesas'],
              linhas: [{ periodo: '2026-01', receitas: '1000.00', despesas: '450.00' }],
            },
          }),
        } as unknown as Response;
      }

      const headers = new Headers(init?.headers);
      expect(headers.get('Authorization')).toBe('Bearer jwt-tenant-a-token');
      expect(headers.get('X-Context-Modo')).toBe('LOCAL');
      expect(headers.get('X-Context-Igreja-Id')).toBe('igreja-a-uuid');
      expect(init?.credentials).toBe('include');

      return {
        ok: true,
        status: 200,
        headers: new Headers({
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="fluxo-caixa-mensal.csv"',
        }),
        blob: async () => new Blob(['periodo;receitas;despesas\n2026-01;1000.00;450.00'], { type: 'text/csv' }),
      } as unknown as Response;
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const qc = createTestQueryClient();
    const { container } = render(
      <QueryClientProvider client={qc}>
        <FinanceiroRelatoriosPage />
      </QueryClientProvider>
    );

    await screen.findByText('Fluxo de Caixa Mensal');

    // Garante ausência de links diretos /api/v1/... sem autenticação
    expect(container.querySelectorAll('a[href*="/api/v1/financeiro/relatorios"]')).toHaveLength(0);

    fireEvent.change(screen.getByLabelText('Data inicial'), {
      target: { value: '2026-01-01' },
    });
    fireEvent.change(screen.getByLabelText('Data final'), {
      target: { value: '2026-03-31' },
    });

    const csvButton = screen.getByRole('button', { name: /^csv$/i });
    fireEvent.click(csvButton);

    await waitFor(() => {
      expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    });
    expect(clickSpy).toHaveBeenCalledTimes(1);

    await waitFor(() => {
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-relatorio-url');
    });

    const exportCall = fetchMock.mock.calls.find(([u]) => String(u).includes('formato=csv'));
    expect(exportCall).toBeDefined();
    expect(String(exportCall?.[0])).toBe(
      `${API_BASE_URL}/financeiro/relatorios/fluxo-caixa-mensal?formato=csv&data_inicio=2026-01-01&data_fim=2026-03-31`
    );
  });

  it('isola contexto PRESBITERIO sem enviar X-Context-Igreja-Id na exportação autenticada', async () => {
    setAuthHeadersState({
      accessToken: 'jwt-presb-token',
      modo: 'PRESBITERIO',
      igrejaId: null,
    });

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      expect(headers.get('Authorization')).toBe('Bearer jwt-presb-token');
      expect(headers.get('X-Context-Modo')).toBe('PRESBITERIO');
      expect(headers.get('X-Context-Igreja-Id')).toBeNull();
      return {
        ok: true,
        status: 200,
        headers: new Headers({
          'Content-Type': 'application/pdf',
          'Content-Disposition': 'attachment; filename="saldos-por-conta.pdf"',
        }),
        blob: async () => new Blob(['%PDF-1.4'], { type: 'application/pdf' }),
      } as unknown as Response;
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await apiDownloadBlob('/financeiro/relatorios/saldos-por-conta?formato=pdf');
    expect(result.filename).toBe('saldos-por-conta.pdf');
    expect(result.contentType).toBe('application/pdf');
    expect(result.blob).toBeInstanceOf(Blob);
  });

  it('faz retry single-flight após 401 com token renovado e exibe erro amigável em falha de exportação', async () => {
    let exportAttempts = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/auth/refresh')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            access_token: 'jwt-renovado',
            usuario: { id: 'u1', email_login: 'a@b.com', nome_completo: 'Teste', precisa_trocar_senha: false },
            contextos_disponiveis: [],
          }),
        } as unknown as Response;
      }

      exportAttempts += 1;
      const headers = new Headers(init?.headers);
      if (exportAttempts === 1) {
        expect(headers.get('Authorization')).toBe('Bearer jwt-tenant-a-token');
        return {
          ok: false,
          status: 401,
          statusText: 'Unauthorized',
          json: async () => ({ message: 'Token expirado.' }),
        } as unknown as Response;
      }

      expect(headers.get('Authorization')).toBe('Bearer jwt-renovado');
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'Content-Type': 'application/pdf' }),
        blob: async () => new Blob(['%PDF-1.4'], { type: 'application/pdf' }),
      } as unknown as Response;
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const okResult = await apiDownloadBlob('/financeiro/relatorios/fluxo-caixa-mensal?formato=pdf');
    expect(exportAttempts).toBe(2);
    expect(okResult.blob).toBeInstanceOf(Blob);

    // Agora testa erro 403 amigável na UI
    const onExpired = vi.fn();
    registerAuthSessionListeners({ onSessionExpired: onExpired });
    const uiFetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('formato=json')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            data: {
              tipo: 'fluxo-caixa-mensal',
              titulo: 'Fluxo de Caixa Mensal',
              moeda: 'BRL',
              colunas: ['periodo'],
              linhas: [],
            },
          }),
        } as unknown as Response;
      }
      return {
        ok: false,
        status: 403,
        statusText: 'Forbidden',
        json: async () => ({ message: 'Sem permissão para exportar relatórios desta igreja.' }),
      } as unknown as Response;
    });
    globalThis.fetch = uiFetchMock as typeof fetch;

    const qc = createTestQueryClient();
    render(
      <QueryClientProvider client={qc}>
        <FinanceiroRelatoriosPage />
      </QueryClientProvider>
    );

    await screen.findByText('Fluxo de Caixa Mensal');
    fireEvent.click(screen.getByRole('button', { name: /^pdf$/i }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Sem permissão para exportar relatórios desta igreja.');
    expect(onExpired).not.toHaveBeenCalled();
  });
});

describe('PR-05 (UX-01 & FE-15) — Design tokens RGB, contraste WCAG e tema do tenant', () => {
  afterEach(() => {
    cleanup();
    document.documentElement.style.removeProperty('--color-primary');
    document.documentElement.style.removeProperty('--color-primary-rgb');
    document.documentElement.style.removeProperty('--color-on-primary');
    document.documentElement.style.removeProperty('--color-primary-text');
    document.documentElement.style.removeProperty('--color-primary-text-rgb');
    authMockState.contextoAtivo.cor_primaria = '#1E3A8A';
    vi.restoreAllMocks();
  });

  it('converte hex para canais RGB, calcula luminância e contraste WCAG e deriva --color-on-primary', () => {
    expect(normalizeHexColor('#1e3a8a')).toBe('#1E3A8A');
    expect(normalizeHexColor('#abc')).toBe('#AABBCC');
    expect(normalizeHexColor('invalido')).toBe('#1E3A8A');

    expect(hexToRgbChannels('#1E3A8A')).toBe('30 58 138');
    expect(hexToRgbChannels('#FACC15')).toBe('250 204 21');

    expect(getRelativeLuminance('#000000')).toBeCloseTo(0, 5);
    expect(getRelativeLuminance('#FFFFFF')).toBeCloseTo(1, 5);
    expect(getContrastRatio('#FFFFFF', '#000000')).toBeCloseTo(21, 1);

    // Cor escura padrão -> texto claro (#FFFFFF) com contraste >= 4.5:1
    expect(resolveOnPrimaryColor('#1E3A8A')).toBe(ON_PRIMARY_LIGHT);
    const darkEval = evaluatePrimaryColorContrast('#1E3A8A');
    expect(darkEval.meetsAAOnWhite).toBe(true);
    expect(darkEval.meetsAAButton).toBe(true);
    expect(darkEval.accessibleTextHex).toBe('#1E3A8A');

    // Cor clara (amarelo/ciano) -> texto escuro (#0F172A) e texto sobre branco escurecido para >= 4.5:1
    expect(resolveOnPrimaryColor('#FACC15')).toBe(ON_PRIMARY_DARK);
    expect(resolveOnPrimaryColor('#22D3EE')).toBe(ON_PRIMARY_DARK);

    const lightEval = evaluatePrimaryColorContrast('#FACC15');
    expect(lightEval.meetsAAOnWhite).toBe(false);
    expect(lightEval.meetsAAButton).toBe(true);
    expect(lightEval.onPrimary).toBe(ON_PRIMARY_DARK);
    expect(getContrastRatio(lightEval.accessibleTextHex, '#FFFFFF')).toBeGreaterThanOrEqual(
      WCAG_AA_MIN_CONTRAST
    );
    expect(getContrastRatio(ensureAccessibleTextOnWhite('#22D3EE'), '#FFFFFF')).toBeGreaterThanOrEqual(
      WCAG_AA_MIN_CONTRAST
    );
  });

  it('aplica --color-primary-rgb, --color-on-primary e --color-primary-text-rgb no TenantThemeProvider', async () => {
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'theme-color');
      document.head.appendChild(meta);
    }

    function Probe() {
      const theme = useTenantTheme();
      return (
        <div
          data-testid="theme-probe"
          data-primary={theme.corPrimaria}
          data-on-primary={theme.corOnPrimary}
          data-accessible={theme.corPrimariaAcessivel}
        />
      );
    }

    authMockState.contextoAtivo.cor_primaria = '#FACC15';
    render(
      <TenantThemeProvider>
        <Probe />
      </TenantThemeProvider>
    );

    await waitFor(() => {
      expect(document.documentElement.style.getPropertyValue('--color-primary-rgb')).toBe('250 204 21');
    });

    expect(document.documentElement.style.getPropertyValue('--color-primary')).toBe('#FACC15');
    expect(document.documentElement.style.getPropertyValue('--color-on-primary')).toBe('#0F172A');
    const accessibleRgb = document.documentElement.style.getPropertyValue('--color-primary-text-rgb');
    expect(accessibleRgb).not.toBe('250 204 21');
    expect(meta.getAttribute('content')).toBe('#FACC15');

    const probe = screen.getByTestId('theme-probe');
    expect(probe.getAttribute('data-primary')).toBe('#FACC15');
    expect(probe.getAttribute('data-on-primary')).toBe('#0F172A');

    // Verifica helper direto com cor escura
    applyTenantThemeCssVars('#1E3A8A');
    expect(document.documentElement.style.getPropertyValue('--color-primary-rgb')).toBe('30 58 138');
    expect(document.documentElement.style.getPropertyValue('--color-on-primary')).toBe('#FFFFFF');
  });

  it('alerta contraste < 4.5:1 em IgrejasAdminPage, permite ajuste AA em 1 clique e bloqueia cor sem contraste AA no botão', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/presbiterio/branding')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ data: authMockState.presbiterio }),
        } as unknown as Response;
      }
      if (url.includes('/igrejas')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ data: [] }),
        } as unknown as Response;
      }
      return { ok: true, status: 200, json: async () => ({ data: {} }) } as unknown as Response;
    });
    const originalFetch = globalThis.fetch;
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    try {
      const qc = createTestQueryClient();
      render(
        <QueryClientProvider client={qc}>
          <IgrejasAdminPage />
        </QueryClientProvider>
      );

      const colorInput = screen.getByLabelText(/cor primária/i) as HTMLInputElement;
      expect(screen.queryByTestId('cor-primaria-contrast-warning')).toBeNull();

      // Cor clara (#FACC15) -> alerta contraste sobre fundo branco + botão de ajuste AA
      fireEvent.change(colorInput, { target: { value: '#facc15' } });
      const warning = await screen.findByTestId('cor-primaria-contrast-warning');
      expect(warning.textContent).toContain('4.5:1');

      const adjustBtn = screen.getByRole('button', { name: /ajustar para contraste aa/i });
      fireEvent.click(adjustBtn);
      await waitFor(() => {
        expect(screen.queryByTestId('cor-primaria-contrast-warning')).toBeNull();
      });
      expect(getContrastRatio(colorInput.value, '#FFFFFF')).toBeGreaterThanOrEqual(
        WCAG_AA_MIN_CONTRAST
      );

      // Cor intermediária (#7C7C7C: nem branco nem #0F172A atingem 4.5:1 no botão) -> bloqueia envio
      fireEvent.change(colorInput, { target: { value: '#7c7c7c' } });
      fireEvent.change(screen.getByPlaceholderText(/Igreja Presbiteriana Renovada/i), {
        target: { value: 'Igreja Contraste' },
      });
      fireEvent.change(screen.getByPlaceholderText(/Ex\.: GAAJ/i), {
        target: { value: 'Jovens Contraste' },
      });
      fireEvent.change(screen.getByPlaceholderText(/Slug/i), {
        target: { value: 'igreja-contraste' },
      });
      fireEvent.click(screen.getByRole('button', { name: /^salvar$/i }));

      expect(
        await screen.findByText(/não atinge o contraste mínimo WCAG AA \(4\.5:1\)/i)
      ).toBeTruthy();
      const postCalls = fetchMock.mock.calls.filter(
        ([url, init]) => String(url).endsWith('/igrejas') && init?.method === 'POST'
      );
      expect(postCalls).toHaveLength(0);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('propaga corPrimaria do TenantThemeProvider para os gráficos Recharts e mantém tokens RGB no tailwind.config.js e index.css', async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        tipo: 'faixa_etaria',
        data: [{ label: '18-25', total: 12 }],
      }),
    }));
    const originalFetch = globalThis.fetch;
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    try {
      authMockState.contextoAtivo.cor_primaria = '#7C3AED';
      const qc = createTestQueryClient();
      render(
        <QueryClientProvider client={qc}>
          <TenantThemeProvider>
            <PessoaRelatoriosPage />
          </TenantThemeProvider>
        </QueryClientProvider>
      );

      const bar = await screen.findByTestId('recharts-bar-total');
      expect(bar.getAttribute('data-fill')).toBe('#7C3AED');
    } finally {
      globalThis.fetch = originalFetch;
    }

    const frontendRoot = path.resolve(process.cwd());
    const tailwindConfig = fs.readFileSync(path.join(frontendRoot, 'tailwind.config.js'), 'utf-8');
    const indexCss = fs.readFileSync(path.join(frontendRoot, 'src', 'index.css'), 'utf-8');

    expect(tailwindConfig).toContain('rgb(var(--color-primary-rgb');
    expect(tailwindConfig).toContain('<alpha-value>');
    expect(indexCss).toContain('--color-primary-rgb: 30 58 138;');
    expect(indexCss).toContain('--color-on-primary: #FFFFFF;');
    expect(indexCss).toContain('.bg-primary.text-white');
  });
});
