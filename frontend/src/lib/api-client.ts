import { ContextModo } from '../types/auth';

const API_BASE_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:3001/api/v1';

let accessTokenMemory: string | null = null;
let contextModoMemory: ContextModo = 'LOCAL';
let contextIgrejaIdMemory: string | null = null;
let refreshPromise: Promise<string | null> | null = null;

export function setAuthHeadersState(params: {
  accessToken?: string | null;
  modo?: ContextModo;
  igrejaId?: string | null;
}): void {
  if (params.accessToken !== undefined) {
    accessTokenMemory = params.accessToken;
  }
  if (params.modo !== undefined) {
    contextModoMemory = params.modo;
  }
  if (params.igrejaId !== undefined) {
    contextIgrejaIdMemory = params.igrejaId;
  }
}

export function getAccessToken(): string | null {
  return accessTokenMemory;
}

async function tryRefreshToken(): Promise<string | null> {
  if (!refreshPromise) {
    refreshPromise = fetch(`${API_BASE_URL}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
    })
      .then(async (res) => {
        if (!res.ok) return null;
        const data = (await res.json()) as { access_token?: string };
        accessTokenMemory = data.access_token ?? null;
        return accessTokenMemory;
      })
      .catch(() => null)
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit = {},
  retryOn401 = true
): Promise<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body && !(init.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (accessTokenMemory) {
    headers.set('Authorization', `Bearer ${accessTokenMemory}`);
  }
  headers.set('X-Context-Modo', contextModoMemory);
  if (contextModoMemory === 'LOCAL' && contextIgrejaIdMemory) {
    headers.set('X-Context-Igreja-Id', contextIgrejaIdMemory);
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers,
    credentials: 'include',
  });

  if (response.status === 401 && retryOn401 && !path.startsWith('/auth/login')) {
    const newToken = await tryRefreshToken();
    if (newToken) {
      return apiFetch<T>(path, init, false);
    }
  }

  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({ message: response.statusText }));
    throw new Error(errorBody.message ?? `Erro HTTP ${response.status}`);
  }

  return response.json() as Promise<T>;
}
