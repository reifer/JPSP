import {
  CelulaLideradaResumo,
  ContextModo,
  ContextoDisponivel,
  PresbiterioBranding,
  UsuarioAuth,
} from '../types/auth';

export interface RefreshSessionResponse {
  access_token: string;
  usuario: UsuarioAuth;
  presbiterio?: PresbiterioBranding | null;
  celulas_lideradas?: CelulaLideradaResumo[];
  contextos_disponiveis: ContextoDisponivel[];
}

export const API_BASE_URL =
  import.meta.env.VITE_API_URL ||
  (import.meta.env.PROD ? '/api/v1' : 'http://localhost:3001/api/v1');

let accessTokenMemory: string | null = null;
let contextModoMemory: ContextModo = 'LOCAL';
let contextIgrejaIdMemory: string | null = null;
let refreshSessionPromise: Promise<RefreshSessionResponse> | null = null;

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

export function refreshSessionSingleFlight(): Promise<RefreshSessionResponse> {
  if (!refreshSessionPromise) {
    refreshSessionPromise = fetch(`${API_BASE_URL}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
    })
      .then(async (res) => {
        if (!res.ok) {
          const errorBody = await res.json().catch(() => ({ message: res.statusText }));
          throw new Error(errorBody.message ?? `Erro HTTP ${res.status}`);
        }
        const data = (await res.json()) as RefreshSessionResponse;
        accessTokenMemory = data.access_token ?? null;
        return data;
      })
      .finally(() => {
        refreshSessionPromise = null;
      });
  }
  return refreshSessionPromise;
}

async function tryRefreshToken(): Promise<string | null> {
  try {
    const data = await refreshSessionSingleFlight();
    return data.access_token ?? null;
  } catch {
    return null;
  }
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

export function resolveAssetUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith('/uploads/')) {
    const apiOrigin = API_BASE_URL.replace(/\/api\/v1\/?$/, '');
    return `${apiOrigin}${url}`;
  }
  return url;
}

export async function uploadImagem(
  file: File,
  categoria: 'avatars' | 'logos' | 'grupos' = 'avatars'
): Promise<{ data: { url: string; mimeType: string; size: number } }> {
  const allowedTypes =
    categoria === 'logos'
      ? ['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml']
      : ['image/jpeg', 'image/png', 'image/webp'];
  if (!allowedTypes.includes(file.type)) {
    throw new Error(
      categoria === 'logos'
        ? 'Formato inválido. Use apenas imagens JPEG, PNG, WebP ou SVG.'
        : 'Formato inválido. Use apenas imagens JPEG, PNG ou WebP.'
    );
  }
  const maxMb = categoria === 'grupos' ? 5 : 3;
  if (file.size > maxMb * 1024 * 1024) {
    throw new Error(`A imagem deve ter no máximo ${maxMb} MB.`);
  }

  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Falha ao ler o arquivo de imagem.'));
    reader.readAsDataURL(file);
  });

  return apiFetch<{ data: { url: string; mimeType: string; size: number } }>('/uploads/imagem', {
    method: 'POST',
    body: JSON.stringify({ dataUrl, categoria }),
  });
}
