import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ---------------------------------------------------------------------------
// Simulador fiel de IndexedDB (idb) com versionamento v1 -> v2 e NotFoundError
// ---------------------------------------------------------------------------
interface FakeDbRecord {
  version: number;
  stores: Map<string, Map<string, Record<string, unknown>>>;
}

const fakeIdbState = vi.hoisted(() => {
  const databases = new Map<string, FakeDbRecord>();
  let forcePutError: Error | null = null;

  function makeDbHandle(dbName: string, rec: FakeDbRecord) {
    const objectStoreNames = {
      contains: (storeName: string) => rec.stores.has(storeName),
    };

    const getStoreMap = (storeName: string) => {
      const store = rec.stores.get(storeName);
      if (!store) {
        throw new DOMException(
          `One of the specified object stores was not found: ${storeName}`,
          'NotFoundError'
        );
      }
      return store;
    };

    return {
      name: dbName,
      version: rec.version,
      objectStoreNames,
      createObjectStore: (storeName: string) => {
        if (!rec.stores.has(storeName)) {
          rec.stores.set(storeName, new Map());
        }
      },
      put: async (storeName: string, value: Record<string, unknown>) => {
        if (forcePutError) {
          throw forcePutError;
        }
        const store = getStoreMap(storeName);
        store.set(String(value.local_id), value);
      },
      getAll: async (storeName: string) => {
        const store = getStoreMap(storeName);
        return Array.from(store.values());
      },
      delete: async (storeName: string, key: string) => {
        const store = getStoreMap(storeName);
        store.delete(key);
      },
      transaction: (storeNames: string | string[]) => {
        const names = Array.isArray(storeNames) ? storeNames : [storeNames];
        for (const n of names) {
          getStoreMap(n);
        }
        const makeStoreApi = (name: string) => ({
          delete: async (key: string) => {
            getStoreMap(name).delete(key);
          },
          clear: async () => {
            getStoreMap(name).clear();
          },
        });
        return {
          store: names.length === 1 ? makeStoreApi(names[0]!) : undefined,
          objectStore: (name: string) => makeStoreApi(name),
          done: Promise.resolve(),
        };
      },
      close: () => {},
    };
  }

  return {
    databases,
    reset: () => {
      databases.clear();
      forcePutError = null;
    },
    setForcePutError: (err: Error | null) => {
      forcePutError = err;
    },
    openDB: vi.fn(
      async (
        name: string,
        version = 1,
        callbacks?: {
          upgrade?: (db: ReturnType<typeof makeDbHandle>, oldVersion: number, newVersion: number) => void;
        }
      ) => {
        const existing = databases.get(name);
        if (!existing) {
          const rec: FakeDbRecord = { version, stores: new Map() };
          databases.set(name, rec);
          const handle = makeDbHandle(name, rec);
          callbacks?.upgrade?.(handle, 0, version);
          return handle;
        }
        if (version < existing.version) {
          throw new DOMException('VersionError', 'VersionError');
        }
        if (version > existing.version) {
          const oldVersion = existing.version;
          existing.version = version;
          const handle = makeDbHandle(name, existing);
          callbacks?.upgrade?.(handle, oldVersion, version);
          return handle;
        }
        return makeDbHandle(name, existing);
      }
    ),
    deleteDB: vi.fn(async (name: string) => {
      databases.delete(name);
    }),
  };
});

vi.mock('idb', () => ({
  openDB: fakeIdbState.openDB,
  deleteDB: fakeIdbState.deleteDB,
}));

const pushMocks = vi.hoisted(() => ({
  unsubscribePushNotifications: vi.fn().mockResolvedValue(true),
}));

vi.mock('../../lib/push-notifications', () => ({
  unsubscribePushNotifications: pushMocks.unsubscribePushNotifications,
}));

import { openDB } from 'idb';
import { AuthProvider, useAuth } from '../../contexts/AuthContext';
import { OfflineSyncBanner } from '../../components/layout/OfflineSyncBanner';
import { TenantSwitcher } from '../../components/layout/TenantSwitcher';
import {
  CHAMADAS_STORE,
  CHECKINS_STORE,
  clearOfflineDb,
  enqueueChamadaOffline,
  enqueueOfflineCheckin,
  getOfflineQueueCounts,
  listChamadasPendentes,
  listPendingCheckinsByEvento,
  OFFLINE_DB_NAME,
  syncAllOfflineQueues,
} from '../../lib/offline-db';
import { apiFetch, getAccessToken, setAuthHeadersState } from '../../lib/api-client';
import {
  BIOMETRIA_STORAGE_KEY,
  getBiometriaLocal,
  saveBiometriaLocal,
} from '../../lib/webauthn';
import { EventoDetailPage } from '../agenda/EventoDetailPage';
import { ForceChangePasswordPage } from '../auth/ForceChangePasswordPage';
import { LoginPage } from '../auth/LoginPage';
import { CelulaChamadaDrawer } from '../grupos/CelulaChamadaDrawer';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function setNavigatorOnline(value: boolean) {
  Object.defineProperty(window.navigator, 'onLine', {
    configurable: true,
    value,
  });
}

describe('PR-04 (P0) — IndexedDB Offline v2, SW/Logout, Sessão 401 e Isolamento Multi-Tenant', () => {
  const originalFetch = globalThis.fetch;
  const originalIndexedDB = globalThis.indexedDB;

  beforeEach(() => {
    vi.clearAllMocks();
    fakeIdbState.reset();
    pushMocks.unsubscribePushNotifications.mockResolvedValue(true);
    window.localStorage.clear();
    window.sessionStorage.clear();
    setAuthHeadersState({ accessToken: null, modo: 'LOCAL', igrejaId: null });
    setNavigatorOnline(true);
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      value: {},
    });
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      value: originalIndexedDB,
    });
    setNavigatorOnline(true);
    vi.restoreAllMocks();
  });

  describe('FE-01 — IndexedDB offline v2 unificado, CelulaChamadaDrawer, EventoDetailPage e OfflineSyncBanner', () => {
    it('migra jpsp_offline_db v1 (somente chamadas) para v2 criando agenda_checkins_pendentes sem NotFoundError e preservando dados v1', async () => {
      // Simula dispositivo legado que abriu o banco v1 apenas com celula_chamadas_pendentes
      const v1Db = await openDB(OFFLINE_DB_NAME, 1, {
        upgrade(db) {
          if (!db.objectStoreNames.contains(CHAMADAS_STORE)) {
            db.createObjectStore(CHAMADAS_STORE, { keyPath: 'local_id' });
          }
        },
      });
      await v1Db.put(CHAMADAS_STORE, {
        local_id: '11111111-1111-4111-8111-111111111111',
        celula_id: 'cel-1',
        data_reuniao: '2026-12-20',
        tema: 'Reunião legada v1',
        qtd_visitantes: 1,
        presencas: [{ pessoa_id: 'p-1', presente: true }],
        criado_em: '2026-12-20T22:00:00.000Z',
      });
      v1Db.close();

      // Abrir via offline-db.ts (v2) cria agenda_checkins_pendentes sem NotFoundError
      await enqueueOfflineCheckin({
        local_id: '22222222-2222-4222-8222-222222222222',
        evento_id: 'ev-1',
        codigo_checkin: 'CHK-123456',
        checkin_em: '2026-12-21T19:00:00.000Z',
      });

      const chamadas = await listChamadasPendentes();
      const checkins = await listPendingCheckinsByEvento('ev-1');
      const counts = await getOfflineQueueCounts();

      expect(chamadas).toHaveLength(1);
      expect(chamadas[0]?.tema).toBe('Reunião legada v1');
      expect(checkins).toHaveLength(1);
      expect(checkins[0]?.codigo_checkin).toBe('CHK-123456');
      expect(counts).toEqual({ chamadas: 1, checkins: 1, total: 2 });

      // Sincronização unificada envia ambas as filas e limpa as duas stores
      const fetchMock = vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/celulas/cel-1/reunioes/sync')) {
          return Promise.resolve(jsonResponse({ sincronizadas: 1 }));
        }
        if (url.endsWith('/agenda/eventos/ev-1/checkin/sync')) {
          return Promise.resolve(jsonResponse({ data: { processados: 1 } }));
        }
        return Promise.reject(new Error(`Unexpected URL: ${url}`));
      });
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      const synced = await syncAllOfflineQueues();
      expect(synced).toEqual({ chamadas: 1, checkins: 1, total: 2 });
      expect(await getOfflineQueueCounts()).toEqual({ chamadas: 0, checkins: 0, total: 0 });
    });

    it('CelulaChamadaDrawer enfileira chamada no IndexedDB quando offline sem perder os dados', async () => {
      setNavigatorOnline(false);
      globalThis.fetch = vi.fn(() => Promise.resolve(jsonResponse({ data: [] }))) as unknown as typeof fetch;

      const onClose = vi.fn();
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

      render(
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <CelulaChamadaDrawer
              celulaId="cel-offline-1"
              membros={[
                {
                  id: 'm-1',
                  pessoa_id: 'p-1',
                  nome_completo: 'Ana Líder',
                  foto_url: null,
                  telefone: null,
                  funcao: 'LIDER',
                },
              ]}
              onClose={onClose}
            />
          </MemoryRouter>
        </QueryClientProvider>
      );

      fireEvent.click(screen.getByRole('checkbox', { name: /Ana Líder/i }));
      fireEvent.change(screen.getByLabelText('Assunto'), { target: { value: 'Chamada Offline' } });
      fireEvent.change(screen.getByLabelText('Recepção *'), { target: { value: 'Ótima' } });
      fireEvent.change(screen.getByLabelText('Nota Recepção (0-10) *'), { target: { value: '10' } });
      fireEvent.change(screen.getByLabelText('Quebra-gelo *'), { target: { value: 'Bom' } });
      fireEvent.change(screen.getByLabelText('Nota Quebra-gelo (0-10) *'), { target: { value: '9' } });
      fireEvent.change(screen.getByLabelText('Música *'), { target: { value: 'Louvor' } });
      fireEvent.change(screen.getByLabelText('Nota Música (0-10) *'), { target: { value: '9' } });
      fireEvent.change(screen.getByLabelText('Mensagem *'), { target: { value: 'Palavra' } });
      fireEvent.change(screen.getByLabelText('Nota Mensagem (0-10) *'), { target: { value: '10' } });
      fireEvent.change(screen.getByLabelText('Comunhão *'), { target: { value: 'Lanche' } });
      fireEvent.change(screen.getByLabelText('Nota Comunhão (0-10) *'), { target: { value: '9' } });
      fireEvent.change(screen.getByLabelText('Avaliação do Grupo (0-10) *'), { target: { value: '9' } });
      fireEvent.change(screen.getByLabelText('Avaliação do Líder (0-10) *'), { target: { value: '9' } });
      fireEvent.change(screen.getByLabelText('Nota Geral (0-10) *'), { target: { value: '10' } });
      fireEvent.change(screen.getByLabelText('Observações *'), { target: { value: 'Sem sinal no local' } });

      fireEvent.click(screen.getByRole('button', { name: 'Salvar Reunião' }));

      await waitFor(async () => {
        expect(onClose).toHaveBeenCalledTimes(1);
        const queued = await listChamadasPendentes();
        expect(queued).toHaveLength(1);
        expect(queued[0]?.celula_id).toBe('cel-offline-1');
        expect(queued[0]?.tema).toBe('Chamada Offline');
      });
    });

    it('EventoDetailPage salva check-in offline no IndexedDB e trata erro de armazenamento com try/catch', async () => {
      globalThis.fetch = vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/agenda/eventos/ev-99')) {
          return Promise.resolve(
            jsonResponse({
              data: {
                id: 'ev-99',
                escopo: 'LOCAL',
                titulo: 'Congresso Jovem',
                descricao: null,
                inicio_em: '2026-12-25T19:00:00.000Z',
                fim_em: null,
                local_nome: 'Sede',
                pago: false,
                valor_inscricao: '0',
                status: 'PUBLICADO',
                limite_vagas: 100,
                vagas_ocupadas: 10,
                total_checkins: 2,
              },
            })
          );
        }
        if (url.endsWith('/agenda/eventos/ev-99/inscricoes')) {
          return Promise.resolve(jsonResponse({ data: [] }));
        }
        return Promise.resolve(jsonResponse({ data: [] }));
      }) as unknown as typeof fetch;

      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/agenda/eventos/ev-99']}>
            <Routes>
              <Route path="/agenda/eventos/:id" element={<EventoDetailPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );

      expect(await screen.findByText('Congresso Jovem')).toBeTruthy();

      // Modo offline bem-sucedido
      setNavigatorOnline(false);
      fireEvent.change(screen.getByPlaceholderText(/Digite ou leia o código QR/i), {
        target: { value: 'QR-OFF-001' },
      });
      fireEvent.click(screen.getByRole('button', { name: /Validar/i }));

      expect(
        await screen.findByText(/Sem internet: check-in salvo na fila offline/i)
      ).toBeTruthy();
      expect(await screen.findByRole('button', { name: /Sincronizar \(1\)/i })).toBeTruthy();

      // Falha no IndexedDB é capturada sem rejeição não tratada
      fakeIdbState.setForcePutError(new Error('Quota exceeded'));
      fireEvent.change(screen.getByPlaceholderText(/Digite ou leia o código QR/i), {
        target: { value: 'QR-OFF-002' },
      });
      fireEvent.click(screen.getByRole('button', { name: /Validar/i }));
      expect(await screen.findByText('Quota exceeded')).toBeTruthy();
    });

    it('OfflineSyncBanner soma chamadas + check-ins pendentes e sincroniza ambos ao clicar em Sincronizar Agora', async () => {
      await enqueueChamadaOffline({
        local_id: '33333333-3333-4333-8333-333333333333',
        celula_id: 'cel-1',
        data_reuniao: '2026-12-21',
        tema: 'Reunião 1',
        qtd_visitantes: 0,
        presencas: [{ pessoa_id: 'p-1', presente: true }],
        criado_em: '2026-12-21T20:00:00.000Z',
      });
      await enqueueOfflineCheckin({
        local_id: '44444444-4444-4444-8444-444444444444',
        evento_id: 'ev-1',
        codigo_checkin: 'QR-999999',
        checkin_em: '2026-12-21T20:05:00.000Z',
      });

      const fetchMock = vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/celulas/cel-1/reunioes/sync')) {
          return Promise.resolve(jsonResponse({ sincronizadas: 1 }));
        }
        if (url.endsWith('/agenda/eventos/ev-1/checkin/sync')) {
          return Promise.resolve(jsonResponse({ data: { processados: 1 } }));
        }
        return Promise.reject(new Error(`Unexpected URL: ${url}`));
      });
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      render(<OfflineSyncBanner />);

      expect(
        await screen.findByText(/1 chamada\(s\) e 1 check-in\(s\) pendente\(s\) de sincronização\./i)
      ).toBeTruthy();

      fireEvent.click(screen.getByRole('button', { name: /Sincronizar Agora/i }));

      await waitFor(() => {
        expect(screen.queryByRole('status')).toBeNull();
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });

  describe('FE-03 / SEC-06 — Service Worker NetworkOnly em /api/v1/*', () => {
    it('registra NetworkOnly para todas as rotas /api/v1/* sem cachear celulas/agenda/dashboard e limpa caches legados no activate', async () => {
      vi.resetModules();

      const registeredRoutes: Array<{ matcher: (arg: { url: URL }) => boolean; handler: unknown }> = [];
      const listeners = new Map<string, (event: unknown) => void>();

      class MockNetworkOnly {
        readonly strategy = 'NetworkOnly';
      }

      vi.doMock('workbox-core', () => ({ clientsClaim: vi.fn() }));
      vi.doMock('workbox-precaching', () => ({
        precacheAndRoute: vi.fn(),
        cleanupOutdatedCaches: vi.fn(),
        createHandlerBoundToURL: vi.fn(() => vi.fn()),
      }));
      vi.doMock('workbox-routing', () => ({
        registerRoute: vi.fn((matcher: unknown, handler: unknown) => {
          if (typeof matcher === 'function') {
            registeredRoutes.push({
              matcher: matcher as (arg: { url: URL }) => boolean,
              handler,
            });
          }
        }),
        NavigationRoute: vi.fn(),
      }));
      vi.doMock('workbox-strategies', () => ({
        NetworkOnly: MockNetworkOnly,
      }));

      const prevSelf = (globalThis as Record<string, unknown>).self;
      const deleteCacheMock = vi.fn().mockResolvedValue(true);
      const prevCaches = globalThis.caches;

      Object.defineProperty(globalThis, 'caches', {
        configurable: true,
        value: {
          delete: deleteCacheMock,
          keys: vi.fn().mockResolvedValue([]),
        },
      });

      const originalAddEventListener = globalThis.self.addEventListener.bind(globalThis.self);
      const addEventListenerSpy = vi
        .spyOn(globalThis.self, 'addEventListener')
        .mockImplementation((type: string, listener: EventListenerOrEventListenerObject) => {
          listeners.set(type, listener as (event: unknown) => void);
        });
      (globalThis.self as unknown as { __WB_MANIFEST?: unknown[] }).__WB_MANIFEST = [];

      try {
        await import('../../sw');

        const apiPaths = [
          '/api/v1/auth/me',
          '/api/v1/celulas',
          '/api/v1/celulas/abc/reunioes',
          '/api/v1/agenda/calendario',
          '/api/v1/dashboard/igreja?periodo=30d',
          '/api/v1/ensino/estudos',
          '/api/v1/financeiro/transacoes',
          '/api/v1/pessoas',
          '/api/v1/notificacoes',
          '/api/v1/igrejas',
          '/api/v1/public/manifest.webmanifest',
        ];

        expect(registeredRoutes).toHaveLength(1);
        for (const path of apiPaths) {
          const matched = registeredRoutes.find((r) =>
            r.matcher({ url: new URL(`https://app.lighthouse.local${path}`) })
          );
          expect(matched, `rota ${path} deve casar com NetworkOnly`).toBeTruthy();
          expect(matched?.handler).toBeInstanceOf(MockNetworkOnly);
        }

        const activateHandler = listeners.get('activate');
        expect(activateHandler).toBeTruthy();
        const waitUntilPromises: Promise<unknown>[] = [];
        activateHandler?.({
          waitUntil: (p: Promise<unknown>) => waitUntilPromises.push(p),
        });
        await Promise.all(waitUntilPromises);

        expect(deleteCacheMock).toHaveBeenCalledWith('jpsp-celulas-cache');
        expect(deleteCacheMock).toHaveBeenCalledWith('jpsp-agenda-cache');
        expect(deleteCacheMock).toHaveBeenCalledWith('jpsp-analytics-agenda-cache');
      } finally {
        addEventListenerSpy.mockRestore();
        void originalAddEventListener;
        void prevSelf;
        Object.defineProperty(globalThis, 'caches', {
          configurable: true,
          value: prevCaches,
        });
        vi.doUnmock('workbox-core');
        vi.doUnmock('workbox-precaching');
        vi.doUnmock('workbox-routing');
        vi.doUnmock('workbox-strategies');
      }
    });
  });

  describe('FE-14 / SEC-20 — Biometria sem e-mail em localStorage e Passkey discoverable', () => {
    it('saveBiometriaLocal não persiste email em texto claro no localStorage', () => {
      saveBiometriaLocal({
        email: 'sigiloso@igreja.org',
        credencial_id: 'cred-opaca-999',
      });

      const raw = window.localStorage.getItem(BIOMETRIA_STORAGE_KEY);
      expect(raw).toBeTruthy();
      expect(raw).not.toContain('sigiloso@igreja.org');
      expect(getBiometriaLocal()).toEqual({
        email: undefined,
        credencial_id: 'cred-opaca-999',
        modo_dev: false,
      });
    });

    it('LoginPage libera Passkey discoverable (email undefined) quando o usuário limpa o campo de e-mail', async () => {
      Object.defineProperty(window, 'PublicKeyCredential', { value: class {}, configurable: true });
      Object.defineProperty(navigator, 'credentials', { value: {}, configurable: true });
      // Simula entrada legada com email
      window.localStorage.setItem(
        BIOMETRIA_STORAGE_KEY,
        JSON.stringify({ email: 'antigo@igreja.org', credencial_id: 'cred-old' })
      );

      const desafioCalls: Array<Record<string, unknown>> = [];
      globalThis.fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/auth/refresh')) {
          return Promise.resolve(jsonResponse({ message: 'No session' }, 401));
        }
        if (url.endsWith('/public/manifest')) {
          return Promise.resolve(jsonResponse({ name: 'Lighthouse', logo_url: null }));
        }
        if (url.endsWith('/auth/biometria/desafio')) {
          desafioCalls.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
          return Promise.resolve(jsonResponse({ message: 'Cancelado no teste' }, 401));
        }
        return Promise.resolve(jsonResponse({}));
      }) as unknown as typeof fetch;

      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/login']}>
            <AuthProvider>
              <LoginPage />
            </AuthProvider>
          </MemoryRouter>
        </QueryClientProvider>
      );

      const emailInput = screen.getByLabelText('E-mail') as HTMLInputElement;
      expect(emailInput.value).toBe('antigo@igreja.org');

      // Outro usuário limpa o campo de e-mail para usar sua própria Passkey discoverable
      fireEvent.change(emailInput, { target: { value: '' } });
      fireEvent.click(screen.getByRole('button', { name: /Entrar com Digital \/ Biometria/i }));

      await waitFor(() => {
        expect(desafioCalls).toHaveLength(1);
      });
      expect(desafioCalls[0]).toEqual({ finalidade: 'autenticacao' });
      expect(desafioCalls[0]).not.toHaveProperty('email');
    });
  });

  describe('FE-03 / FE-04 / FE-05 — Logout completo, fim de sessão zumbi 401, troca voluntária de senha e isolamento de tenant', () => {
    it('logout limpa React Query, caches runtime (preservando workbox-precache), IndexedDB, PushSubscription e BIOMETRIA_STORAGE_KEY', async () => {
      await enqueueOfflineCheckin({
        local_id: '55555555-5555-4555-8555-555555555555',
        evento_id: 'ev-1',
        codigo_checkin: 'QR-LOGOUT-1',
        checkin_em: '2026-12-21T20:00:00.000Z',
      });
      saveBiometriaLocal({ credencial_id: 'cred-logout' });
      sessionStorage.setItem('jpsp_prompt_biometria_pos_login', '1');

      const cacheKeys = [
        'workbox-precache-v2-https://app.lighthouse.local/',
        'jpsp-celulas-cache',
        'jpsp-analytics-agenda-cache',
      ];
      const deletedCaches: string[] = [];
      const prevCaches = window.caches;
      Object.defineProperty(window, 'caches', {
        configurable: true,
        value: {
          keys: vi.fn().mockResolvedValue(cacheKeys),
          delete: vi.fn(async (key: string) => {
            deletedCaches.push(key);
            return true;
          }),
        },
      });

      globalThis.fetch = vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/auth/refresh')) {
          return Promise.resolve(
            jsonResponse({
              access_token: 'tok-init',
              usuario: {
                id: 'u-1',
                pessoa_id: 'p-1',
                nome_completo: 'Usuário Teste',
                email_login: 'u@igreja.org',
                foto_url: null,
                precisa_trocar_senha: false,
                biometria_habilitada: true,
                is_global_admin: false,
              },
              contextos_disponiveis: [
                {
                  modo: 'LOCAL',
                  papel_codigo: 'ADMIN_LOCAL',
                  papel_nome: 'Admin Local',
                  presbiterio_id: null,
                  igreja_id: 'ig-1',
                  igreja_slug: 'ig-1',
                  nome_juventude: 'Jovens 1',
                  logo_url: null,
                  cor_primaria: '#1E3A8A',
                  celula_id: null,
                  celula_nome: null,
                },
              ],
            })
          );
        }
        if (url.endsWith('/auth/logout')) {
          return Promise.resolve(jsonResponse({ message: 'ok' }));
        }
        return Promise.resolve(jsonResponse({ data: [] }));
      }) as unknown as typeof fetch;

      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      qc.setQueryData(['pessoas', 'list'], { data: [{ id: 'p-secret' }] });

      function Harness() {
        const { isAuthenticated, isLoading, logout } = useAuth();
        if (isLoading) return <div>carregando</div>;
        return (
          <div>
            <span data-testid="auth-state">{isAuthenticated ? 'logado' : 'deslogado'}</span>
            <button type="button" onClick={() => void logout()}>
              Sair Agora
            </button>
          </div>
        );
      }

      try {
        render(
          <QueryClientProvider client={qc}>
            <MemoryRouter>
              <AuthProvider>
                <Harness />
              </AuthProvider>
            </MemoryRouter>
          </QueryClientProvider>
        );

        expect((await screen.findByTestId('auth-state')).textContent).toBe('logado');

        fireEvent.click(screen.getByRole('button', { name: 'Sair Agora' }));

        await waitFor(() => {
          expect(screen.getByTestId('auth-state').textContent).toBe('deslogado');
        });

        expect(getAccessToken()).toBeNull();
        expect(qc.getQueryData(['pessoas', 'list'])).toBeUndefined();
        expect(window.localStorage.getItem(BIOMETRIA_STORAGE_KEY)).toBeNull();
        expect(sessionStorage.getItem('jpsp_prompt_biometria_pos_login')).toBeNull();
        expect(pushMocks.unsubscribePushNotifications).toHaveBeenCalledWith({
          persistOptOut: false,
          notifyBackend: true,
        });
        expect(deletedCaches).toContain('jpsp-celulas-cache');
        expect(deletedCaches).toContain('jpsp-analytics-agenda-cache');
        expect(deletedCaches).not.toContain('workbox-precache-v2-https://app.lighthouse.local/');
        expect(fakeIdbState.deleteDB).toHaveBeenCalledWith(OFFLINE_DB_NAME, expect.any(Object));
      } finally {
        await clearOfflineDb();
        Object.defineProperty(window, 'caches', {
          configurable: true,
          value: prevCaches,
        });
      }
    });

    it('encerra sessão zumbi 401 e redireciona imediatamente para /login quando /auth/refresh falha', async () => {
      let refreshCount = 0;
      globalThis.fetch = vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/auth/refresh')) {
          refreshCount += 1;
          if (refreshCount === 1) {
            return Promise.resolve(
              jsonResponse({
                access_token: 'tok-valido-1',
                usuario: {
                  id: 'u-1',
                  pessoa_id: 'p-1',
                  nome_completo: 'Usuário Ativo',
                  email_login: 'ativo@igreja.org',
                  foto_url: null,
                  precisa_trocar_senha: false,
                  biometria_habilitada: false,
                  is_global_admin: false,
                },
                contextos_disponiveis: [
                  {
                    modo: 'LOCAL',
                    papel_codigo: 'ADMIN_LOCAL',
                    papel_nome: 'Admin Local',
                    presbiterio_id: null,
                    igreja_id: 'ig-1',
                    igreja_slug: 'ig-1',
                    nome_juventude: 'Jovens 1',
                    logo_url: null,
                    cor_primaria: '#1E3A8A',
                    celula_id: null,
                    celula_nome: null,
                  },
                ],
              })
            );
          }
          return Promise.resolve(jsonResponse({ message: 'Sessão revogada' }, 401));
        }
        if (url.endsWith('/pessoas')) {
          return Promise.resolve(jsonResponse({ message: 'Unauthorized' }, 401));
        }
        return Promise.resolve(jsonResponse({}));
      }) as unknown as typeof fetch;

      function ProtectedHarness() {
        const { isAuthenticated, isLoading } = useAuth();
        if (isLoading) return <div>carregando</div>;
        if (!isAuthenticated) return <Navigate to="/login" replace />;
        return (
          <button
            type="button"
            onClick={() => {
              void apiFetch('/pessoas').catch(() => undefined);
            }}
          >
            Buscar Pessoas
          </button>
        );
      }

      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/pessoas']}>
            <AuthProvider>
              <Routes>
                <Route path="/login" element={<div data-testid="login-screen">Tela Login</div>} />
                <Route path="/pessoas" element={<ProtectedHarness />} />
              </Routes>
            </AuthProvider>
          </MemoryRouter>
        </QueryClientProvider>
      );

      const btn = await screen.findByRole('button', { name: 'Buscar Pessoas' });
      fireEvent.click(btn);

      expect(await screen.findByTestId('login-screen')).toBeTruthy();
      expect(getAccessToken()).toBeNull();
    });

    it('ForceChangePasswordPage reautentica após troca voluntária de senha (precisa_trocar_senha = false)', async () => {
      const fetchCalls: string[] = [];
      globalThis.fetch = vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        fetchCalls.push(url);
        if (url.endsWith('/auth/refresh')) {
          return Promise.resolve(
            jsonResponse({
              access_token: 'tok-v1',
              usuario: {
                id: 'u-1',
                pessoa_id: 'p-1',
                nome_completo: 'Usuário Voluntário',
                email_login: 'voluntario@igreja.org',
                foto_url: null,
                precisa_trocar_senha: false,
                primeiro_acesso_concluido: true,
                biometria_habilitada: false,
                is_global_admin: false,
              },
              contextos_disponiveis: [
                {
                  modo: 'LOCAL',
                  papel_codigo: 'MEMBRO',
                  papel_nome: 'Membro',
                  presbiterio_id: null,
                  igreja_id: 'ig-1',
                  igreja_slug: 'ig-1',
                  nome_juventude: 'Jovens 1',
                  logo_url: null,
                  cor_primaria: '#1E3A8A',
                  celula_id: null,
                  celula_nome: null,
                },
              ],
            })
          );
        }
        if (url.endsWith('/auth/change-password')) {
          return Promise.resolve(jsonResponse({ success: true }));
        }
        if (url.endsWith('/auth/login')) {
          return Promise.resolve(
            jsonResponse({
              access_token: 'tok-v2-novo',
              usuario: {
                id: 'u-1',
                pessoa_id: 'p-1',
                nome_completo: 'Usuário Voluntário',
                email_login: 'voluntario@igreja.org',
                foto_url: null,
                precisa_trocar_senha: false,
                primeiro_acesso_concluido: true,
                biometria_habilitada: false,
                is_global_admin: false,
              },
              contextos_disponiveis: [
                {
                  modo: 'LOCAL',
                  papel_codigo: 'MEMBRO',
                  papel_nome: 'Membro',
                  presbiterio_id: null,
                  igreja_id: 'ig-1',
                  igreja_slug: 'ig-1',
                  nome_juventude: 'Jovens 1',
                  logo_url: null,
                  cor_primaria: '#1E3A8A',
                  celula_id: null,
                  celula_nome: null,
                },
              ],
            })
          );
        }
        return Promise.resolve(jsonResponse({}));
      }) as unknown as typeof fetch;

      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/alterar-senha-obrigatoria']}>
            <AuthProvider>
              <Routes>
                <Route path="/alterar-senha-obrigatoria" element={<ForceChangePasswordPage />} />
                <Route path="/" element={<div data-testid="home-screen">Home</div>} />
              </Routes>
            </AuthProvider>
          </MemoryRouter>
        </QueryClientProvider>
      );

      expect(await screen.findByText('Troca Obrigatória de Senha')).toBeTruthy();

      fireEvent.change(screen.getByLabelText('Senha atual / provisória'), {
        target: { value: 'SenhaAntiga123!' },
      });
      fireEvent.change(screen.getByLabelText('Nova senha (mínimo 8 caracteres)'), {
        target: { value: 'NovaSenhaForte123!' },
      });
      fireEvent.change(screen.getByLabelText('Confirmar nova senha'), {
        target: { value: 'NovaSenhaForte123!' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Salvar Nova Senha' }));

      expect(await screen.findByTestId('home-screen')).toBeTruthy();
      expect(fetchCalls.some((u) => u.endsWith('/auth/change-password'))).toBe(true);
      expect(fetchCalls.some((u) => u.endsWith('/auth/login'))).toBe(true);
      expect(getAccessToken()).toBe('tok-v2-novo');
    });

    it('TenantSwitcher diferencia 2 grupos liderados na mesma igreja com celula_id e switchContext limpa queries e redireciona rota de detalhe', async () => {
      let currentTenantHeader: string | null = null;
      let refreshSeq = 0;

      globalThis.fetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const headers = new Headers(init?.headers);

        if (url.endsWith('/auth/refresh')) {
          refreshSeq += 1;
          if (refreshSeq === 1) {
            return Promise.resolve(
              jsonResponse({
                access_token: 'tok-lider',
                usuario: {
                  id: 'u-lider',
                  pessoa_id: 'p-lider',
                  nome_completo: 'Líder Multi',
                  email_login: 'lider@igreja.org',
                  foto_url: null,
                  precisa_trocar_senha: false,
                  biometria_habilitada: false,
                  is_global_admin: false,
                },
                celulas_lideradas: [
                  { id: 'cel-1', nome: 'Grupo Alfa', igreja_id: 'ig-1' },
                  { id: 'cel-2', nome: 'Grupo Beta', igreja_id: 'ig-1' },
                ],
                contextos_disponiveis: [
                  {
                    modo: 'LOCAL',
                    papel_codigo: 'LIDER_CELULA',
                    papel_nome: 'Líder de Grupo',
                    presbiterio_id: null,
                    igreja_id: 'ig-1',
                    igreja_slug: 'ig-1',
                    nome_juventude: 'Jovens 1',
                    logo_url: null,
                    cor_primaria: '#1E3A8A',
                    celula_id: 'cel-1',
                    celula_nome: 'Grupo Alfa',
                  },
                  {
                    modo: 'LOCAL',
                    papel_codigo: 'LIDER_CELULA',
                    papel_nome: 'Líder de Grupo',
                    presbiterio_id: null,
                    igreja_id: 'ig-1',
                    igreja_slug: 'ig-1',
                    nome_juventude: 'Jovens 1',
                    logo_url: null,
                    cor_primaria: '#1E3A8A',
                    celula_id: 'cel-2',
                    celula_nome: 'Grupo Beta',
                  },
                  {
                    modo: 'LOCAL',
                    papel_codigo: 'ADMIN_LOCAL',
                    papel_nome: 'Admin Local',
                    presbiterio_id: null,
                    igreja_id: 'ig-2',
                    igreja_slug: 'ig-2',
                    nome_juventude: 'Jovens 2',
                    logo_url: null,
                    cor_primaria: '#0F766E',
                    celula_id: null,
                    celula_nome: null,
                  },
                ],
              })
            );
          }
          // 2o refresh: papel na ig-2 foi revogado; só resta ig-1 / cel-1
          return Promise.resolve(
            jsonResponse({
              access_token: 'tok-lider-2',
              usuario: {
                id: 'u-lider',
                pessoa_id: 'p-lider',
                nome_completo: 'Líder Multi',
                email_login: 'lider@igreja.org',
                foto_url: null,
                precisa_trocar_senha: false,
                biometria_habilitada: false,
                is_global_admin: false,
              },
              celulas_lideradas: [{ id: 'cel-1', nome: 'Grupo Alfa', igreja_id: 'ig-1' }],
              contextos_disponiveis: [
                {
                  modo: 'LOCAL',
                  papel_codigo: 'LIDER_CELULA',
                  papel_nome: 'Líder de Grupo',
                  presbiterio_id: null,
                  igreja_id: 'ig-1',
                  igreja_slug: 'ig-1',
                  nome_juventude: 'Jovens 1',
                  logo_url: null,
                  cor_primaria: '#1E3A8A',
                  celula_id: 'cel-1',
                  celula_nome: 'Grupo Alfa',
                },
              ],
            })
          );
        }

        if (url.endsWith('/auth/switch-context')) {
          const body = JSON.parse(String(init?.body ?? '{}')) as {
            modo: 'LOCAL' | 'PRESBITERIO';
            igreja_id?: string | null;
            papel_codigo?: string;
          };
          return Promise.resolve(
            jsonResponse({
              modo: body.modo,
              presbiterio_id: null,
              igreja_id: body.igreja_id ?? null,
              papel_codigo: body.papel_codigo ?? 'LIDER_CELULA',
              designacoes: [],
              celula_id: body.igreja_id === 'ig-1' ? 'cel-1' : null,
              celula_nome: body.igreja_id === 'ig-1' ? 'Grupo Alfa' : null,
              igreja: {
                id: body.igreja_id ?? 'ig-1',
                slug: body.igreja_id ?? 'ig-1',
                nome_juventude: body.igreja_id === 'ig-2' ? 'Jovens 2' : 'Jovens 1',
                logo_url: null,
                cor_primaria: '#1E3A8A',
              },
            })
          );
        }

        if (url.endsWith('/pessoas')) {
          currentTenantHeader = headers.get('X-Context-Igreja-Id');
          return Promise.resolve(
            jsonResponse({
              data: [{ id: `pessoa-${currentTenantHeader}` }],
            })
          );
        }

        return Promise.resolve(jsonResponse({ data: [] }));
      }) as unknown as typeof fetch;

      function ContextHarness() {
        const { contextoAtivo, refreshSession } = useAuth();
        const location = useLocation();
        const pessoasQuery = useQuery({
          queryKey: ['pessoas'],
          queryFn: () => apiFetch<{ data: Array<{ id: string }> }>('/pessoas'),
          enabled: Boolean(contextoAtivo),
        });

        return (
          <div>
            <TenantSwitcher />
            <span data-testid="pathname">{location.pathname}</span>
            <span data-testid="active-ctx">
              {contextoAtivo
                ? `${contextoAtivo.igreja_id}:${contextoAtivo.papel_codigo}:${contextoAtivo.celula_id ?? 'none'}:${contextoAtivo.celula_nome ?? 'none'}`
                : 'none'}
            </span>
            <span data-testid="pessoas-data">
              {pessoasQuery.data?.data[0]?.id ?? 'loading'}
            </span>
            <button type="button" onClick={() => void refreshSession()}>
              Atualizar Sessão
            </button>
          </div>
        );
      }

      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      qc.setQueryData(['inactive-ig1-query'], { secret: 'ig-1' });

      render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/pessoas/p-999']}>
            <AuthProvider>
              <ContextHarness />
            </AuthProvider>
          </MemoryRouter>
        </QueryClientProvider>
      );

      // Aguarda carga inicial na rota de detalhe /pessoas/p-999
      expect(await screen.findByText('pessoa-ig-1')).toBeTruthy();
      expect(screen.getByTestId('pathname').textContent).toBe('/pessoas/p-999');

      const select = screen.getByLabelText('Contexto ativo') as HTMLSelectElement;
      const optionValues = Array.from(select.options).map((o) => o.value);
      expect(optionValues).toEqual([
        'ig-1:LIDER_CELULA:cel-1',
        'ig-1:LIDER_CELULA:cel-2',
        'ig-2:ADMIN_LOCAL:',
      ]);

      // 1) Seleciona o segundo grupo liderado na mesma igreja (cel-2)
      await act(async () => {
        fireEvent.change(select, { target: { value: 'ig-1:LIDER_CELULA:cel-2' } });
      });

      await waitFor(() => {
        expect(screen.getByTestId('active-ctx').textContent).toBe(
          'ig-1:LIDER_CELULA:cel-2:Grupo Beta'
        );
      });
      // Rota de detalhe /pessoas/p-999 deve redirecionar para /
      expect(screen.getByTestId('pathname').textContent).toBe('/');
      // Query inativa do contexto anterior deve ter sido removida
      expect(qc.getQueryData(['inactive-ig1-query'])).toBeUndefined();

      // 2) Troca para outra igreja (ig-2) e confirma novo header X-Context-Igreja-Id
      await act(async () => {
        fireEvent.change(select, { target: { value: 'ig-2:ADMIN_LOCAL:' } });
      });

      await waitFor(() => {
        expect(screen.getByTestId('pessoas-data').textContent).toBe('pessoa-ig-2');
      });
      expect(currentTenantHeader).toBe('ig-2');

      // 3) refreshSession quando papel em ig-2 foi revogado faz fallback para contextos_disponiveis[0]
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Atualizar Sessão' }));
      });

      await waitFor(() => {
        expect(screen.getByTestId('active-ctx').textContent).toBe(
          'ig-1:LIDER_CELULA:cel-1:Grupo Alfa'
        );
      });
    });
  });
});
