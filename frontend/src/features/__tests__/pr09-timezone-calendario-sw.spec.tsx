import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { formatDateOnlyPtBr, todayLocalISO } from '../../lib/formatDate';

vi.mock('workbox-core', () => ({ clientsClaim: vi.fn() }));
vi.mock('workbox-precaching', () => ({
  precacheAndRoute: vi.fn(),
  cleanupOutdatedCaches: vi.fn(),
  createHandlerBoundToURL: vi.fn(() => vi.fn()),
}));
vi.mock('workbox-routing', () => ({
  registerRoute: vi.fn(),
  NavigationRoute: vi.fn(),
}));
vi.mock('workbox-strategies', () => ({
  NetworkOnly: class MockNetworkOnly {},
}));

import { parsePushEventData, resolveSameOriginUrl } from '../../sw';

const mocks = vi.hoisted(() => ({
  getCalendario: vi.fn(),
  listAgendaCategorias: vi.fn(),
  listMeusComprovantes: vi.fn(),
  getPessoa: vi.fn(),
}));

vi.mock('../../contexts/AuthContext', () => ({
  useAuth: () => ({
    usuario: { id: 'u-1', nome: 'Admin PR09', email_login: 'admin@teste.org' },
    contextoAtivo: {
      papel_codigo: 'ADMIN_LOCAL',
      modo: 'IGREJA_LOCAL',
      igreja_id: 'ig-1',
      nome_igreja: 'Igreja Teste',
    },
    celulasLideradas: [],
  }),
}));

vi.mock('../agenda/agendaApi', () => ({
  getCalendario: mocks.getCalendario,
  listAgendaCategorias: mocks.listAgendaCategorias,
  createAtividade: vi.fn(),
  updateAtividade: vi.fn(),
  deleteAtividade: vi.fn(),
  createAgendaCategoria: vi.fn(),
  updateAgendaCategoria: vi.fn(),
  deleteAgendaCategoria: vi.fn(),
}));

vi.mock('../financeiro/financeiroApi', () => ({
  financeiroApi: {
    listMeusComprovantes: mocks.listMeusComprovantes,
  },
}));

vi.mock('../pessoas/pessoasApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../pessoas/pessoasApi')>();
  return {
    ...actual,
    getPessoa: mocks.getPessoa,
    hardDeletePessoa: vi.fn(),
    updateStatusPessoa: vi.fn(),
    listPendentes: vi.fn().mockResolvedValue({ data: [] }),
  };
});

import { CalendarioPage } from '../agenda/CalendarioPage';
import { MeusComprovantesPage } from '../financeiro/MeusComprovantesPage';
import { PessoaDetailPage } from '../pessoas/PessoaDetailPage';

function renderWithQuery(ui: ReactNode, initialEntry = '/') {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialEntry]}>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('PR-09 [P1] — Frontend Timezone America/Sao_Paulo, CalendarioPage e Service Worker', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getCalendario.mockResolvedValue({ data: [] });
    mocks.listAgendaCategorias.mockResolvedValue({ data: [] });
    mocks.listMeusComprovantes.mockResolvedValue({
      data: [
        {
          id: 't-1',
          descricao: 'Oferta Missionária',
          categoria_nome: 'Ofertas',
          data_vencimento: '2026-12-28',
          valor: 150,
          status: 'PAGO',
        },
      ],
    });
    mocks.getPessoa.mockResolvedValue({
      data: {
        id: 'p-1',
        nome_completo: 'João Teste',
        genero: 'MASCULINO',
        estado_civil: 'SOLTEIRO',
        escolaridade: 'ENSINO_MEDIO',
        status: 'ATIVO',
        data_nascimento: '2000-12-29',
        data_conversao: '2018-05-10',
        batizado: true,
        data_batismo: '2019-07-14T00:00:00.000Z',
        categorias: [],
        cargos: [],
      },
    });
  });

  it('FE-07: todayLocalISO mantém dia local às 23:30 BRT e formatDateOnlyPtBr evita D-1', () => {
    const lateNightBrt = new Date('2026-12-29T02:30:00.000Z');
    expect(todayLocalISO(lateNightBrt)).toBe('2026-12-28');
    expect(formatDateOnlyPtBr('2026-12-28')).toBe('28/12/2026');
    expect(formatDateOnlyPtBr('2019-07-14T00:00:00.000Z')).toBe('14/07/2019');
  });

  it('FE-07: MeusComprovantesPage e PessoaDetailPage exibem datas em DD/MM/YYYY', async () => {
    renderWithQuery(<MeusComprovantesPage />);
    expect(await screen.findByText(/28\/12\/2026/)).toBeTruthy();

    renderWithQuery(
      <Routes>
        <Route path="/pessoas/:id" element={<PessoaDetailPage />} />
      </Routes>,
      '/pessoas/p-1'
    );
    expect(await screen.findByText('29/12/2000')).toBeTruthy();
    expect(screen.getByText('10/05/2018')).toBeTruthy();
    expect(screen.getByText('14/07/2019')).toBeTruthy();
  });

  it('FE-07: CalendarioPage permite navegar entre meses e atualiza intervalo na query', async () => {
    renderWithQuery(<CalendarioPage />);

    await waitFor(() => {
      expect(mocks.getCalendario).toHaveBeenCalledTimes(1);
    });

    const firstStart = mocks.getCalendario.mock.calls[0]?.[0] as string;
    fireEvent.click(screen.getByRole('button', { name: 'Próximo mês' }));

    await waitFor(() => {
      expect(mocks.getCalendario).toHaveBeenCalledTimes(2);
    });

    const secondStart = mocks.getCalendario.mock.calls[1]?.[0] as string;
    expect(secondStart).not.toBe(firstStart);
  });

  it('FE-13: parsePushEventData faz fallback seguro em JSON inválido e resolveSameOriginUrl bloqueia URL externa', () => {
    const parsedInvalid = parsePushEventData({
      json: () => {
        throw new SyntaxError('Unexpected token');
      },
      text: () => 'Mensagem em texto puro',
    });
    expect(parsedInvalid).toEqual({
      title: 'Lighthouse',
      body: 'Mensagem em texto puro',
      url: '/',
    });

    const origin = 'https://app.lighthouse.local';
    expect(resolveSameOriginUrl('/agenda', origin)).toBe('/agenda');
    expect(resolveSameOriginUrl('https://app.lighthouse.local/ensino?tab=1', origin)).toBe(
      '/ensino?tab=1'
    );
    expect(resolveSameOriginUrl('https://evil.example.com/phish', origin)).toBe('/');
    expect(resolveSameOriginUrl('//evil.example.com/phish', origin)).toBe('/');
    expect(resolveSameOriginUrl('javascript:alert(1)', origin)).toBe('/');
  });

  it('FE-13: listeners push e notificationclick em sw.ts aplicam fallback e bloqueiam URL externa', async () => {
    vi.resetModules();

    const listeners = new Map<string, (event: unknown) => void>();
    const showNotification = vi.fn().mockResolvedValue(undefined);
    const navigate = vi.fn().mockResolvedValue(undefined);
    const focus = vi.fn().mockResolvedValue(undefined);
    const openWindow = vi.fn().mockResolvedValue(undefined);

    const prevSelf = globalThis.self;
    const swSelf = globalThis.self as unknown as {
      __WB_MANIFEST?: unknown[];
      location: { origin: string };
      registration: { showNotification: typeof showNotification };
      clients: {
        matchAll: () => Promise<Array<{ focus: typeof focus; navigate: typeof navigate }>>;
        openWindow: typeof openWindow;
      };
    };

    const prevRegistration = swSelf.registration;
    const prevClients = swSelf.clients;
    const prevManifest = swSelf.__WB_MANIFEST;

    const addEventListenerSpy = vi
      .spyOn(globalThis.self, 'addEventListener')
      .mockImplementation((type: string, listener: EventListenerOrEventListenerObject) => {
        listeners.set(type, listener as (event: unknown) => void);
      });

    swSelf.__WB_MANIFEST = [];
    swSelf.registration = { showNotification };
    swSelf.clients = {
      matchAll: vi.fn().mockResolvedValue([{ focus, navigate }]),
      openWindow,
    };

    try {
      await import('../../sw');

      const pushHandler = listeners.get('push');
      expect(pushHandler).toBeTruthy();
      const pushWaitUntil: Promise<unknown>[] = [];
      pushHandler?.({
        data: {
          json: () => {
            throw new SyntaxError('Unexpected token');
          },
          text: () => 'Aviso em texto puro',
        },
        waitUntil: (p: Promise<unknown>) => pushWaitUntil.push(p),
      });
      await Promise.all(pushWaitUntil);

      expect(showNotification).toHaveBeenCalledWith(
        'Lighthouse',
        expect.objectContaining({
          body: 'Aviso em texto puro',
          data: { url: '/' },
        })
      );

      const clickHandler = listeners.get('notificationclick');
      expect(clickHandler).toBeTruthy();
      const close = vi.fn();
      const clickWaitUntil: Promise<unknown>[] = [];
      clickHandler?.({
        notification: { close, data: { url: 'https://evil.example.com/phish' } },
        waitUntil: (p: Promise<unknown>) => clickWaitUntil.push(p),
      });
      await Promise.all(clickWaitUntil);

      expect(close).toHaveBeenCalled();
      expect(navigate).toHaveBeenCalledWith('/');

      // Também valida fallback para //evil.example.com/phish abrindo janela
      swSelf.clients.matchAll = vi.fn().mockResolvedValue([]);
      const clickWaitUntil2: Promise<unknown>[] = [];
      clickHandler?.({
        notification: { close, data: { url: '//evil.example.com/phish' } },
        waitUntil: (p: Promise<unknown>) => clickWaitUntil2.push(p),
      });
      await Promise.all(clickWaitUntil2);

      expect(openWindow).toHaveBeenCalledWith('/');
    } finally {
      addEventListenerSpy.mockRestore();
      swSelf.registration = prevRegistration;
      swSelf.clients = prevClients;
      swSelf.__WB_MANIFEST = prevManifest;
      void prevSelf;
    }
  });
});
