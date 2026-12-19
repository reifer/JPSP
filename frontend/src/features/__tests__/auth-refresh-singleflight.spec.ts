import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  apiFetch,
  getAccessToken,
  refreshSessionSingleFlight,
  setAuthHeadersState,
} from '../../lib/api-client';

describe('refreshSessionSingleFlight', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    setAuthHeadersState({ accessToken: null });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('deduplica 3 chamadas simultâneas (refreshSessionSingleFlight + retry 401 do apiFetch) em 1 POST /auth/refresh', async () => {
    let resolveRefresh!: (value: Response) => void;
    const deferredRefresh = new Promise<Response>((resolve) => {
      resolveRefresh = resolve;
    });

    let pessoasCalls = 0;
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/auth/refresh')) {
        return deferredRefresh;
      }
      if (url.endsWith('/pessoas')) {
        pessoasCalls += 1;
        if (pessoasCalls === 1) {
          return Promise.resolve(
            new Response(JSON.stringify({ message: 'Unauthorized' }), {
              status: 401,
              headers: { 'Content-Type': 'application/json' },
            })
          );
        }
        return Promise.resolve(
          new Response(JSON.stringify({ data: ['ok'] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        );
      }
      return Promise.reject(new Error(`Unexpected URL: ${url}`));
    });

    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const p1 = refreshSessionSingleFlight();
    const p2 = refreshSessionSingleFlight();
    const p3 = apiFetch<{ data: string[] }>('/pessoas');

    // Libera o único /auth/refresh em voo
    resolveRefresh(
      new Response(
        JSON.stringify({
          access_token: 'tok-novo',
          usuario: {
            id: 'u1',
            pessoa_id: 'p1',
            email_login: 'teste@gaaj.local',
            nome_completo: 'Teste',
            precisa_trocar_senha: false,
            biometria_habilitada: false,
          },
          contextos_disponiveis: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);

    const refreshCalls = fetchMock.mock.calls.filter(([url]) =>
      String(url).endsWith('/auth/refresh')
    );
    expect(refreshCalls).toHaveLength(1);
    expect(r1.access_token).toBe('tok-novo');
    expect(r2.access_token).toBe('tok-novo');
    expect(r3).toEqual({ data: ['ok'] });
    expect(getAccessToken()).toBe('tok-novo');
  });

  it('limpa o lock em caso de falha para permitir nova tentativa posterior', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            access_token: 'tok-recuperado',
            usuario: {
              id: 'u1',
              pessoa_id: 'p1',
              email_login: 'teste@gaaj.local',
              nome_completo: 'Teste',
              precisa_trocar_senha: false,
              biometria_habilitada: false,
            },
            contextos_disponiveis: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(refreshSessionSingleFlight()).rejects.toThrow('Network down');

    const recovered = await refreshSessionSingleFlight();
    expect(recovered.access_token).toBe('tok-recuperado');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
