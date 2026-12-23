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

type SessionRefreshedListener = (data: RefreshSessionResponse) => void;
type SessionExpiredListener = () => void;

let sessionRefreshedListener: SessionRefreshedListener | null = null;
let sessionExpiredListener: SessionExpiredListener | null = null;

export function registerAuthSessionListeners(listeners: {
  onSessionRefreshed?: SessionRefreshedListener | null;
  onSessionExpired?: SessionExpiredListener | null;
}): () => void {
  sessionRefreshedListener = listeners.onSessionRefreshed ?? null;
  sessionExpiredListener = listeners.onSessionExpired ?? null;
  return () => {
    if (sessionRefreshedListener === (listeners.onSessionRefreshed ?? null)) {
      sessionRefreshedListener = null;
    }
    if (sessionExpiredListener === (listeners.onSessionExpired ?? null)) {
      sessionExpiredListener = null;
    }
  };
}

function shouldAttemptRefreshOn401(path: string): boolean {
  const cleanPath = path.split('?')[0] ?? path;
  if (
    cleanPath.startsWith('/auth/login') ||
    cleanPath.startsWith('/auth/refresh') ||
    cleanPath.startsWith('/auth/logout') ||
    cleanPath.startsWith('/auth/forgot-password') ||
    cleanPath.startsWith('/auth/first-access') ||
    cleanPath.startsWith('/auth/change-password') ||
    cleanPath === '/auth/biometria' ||
    cleanPath.startsWith('/auth/biometria/')
  ) {
    return false;
  }
  return true;
}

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
        sessionRefreshedListener?.(data);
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

  if (response.status === 401 && shouldAttemptRefreshOn401(path)) {
    if (retryOn401) {
      const newToken = await tryRefreshToken();
      if (newToken) {
        return apiFetch<T>(path, init, false);
      }
    }
    setAuthHeadersState({ accessToken: null, modo: 'LOCAL', igrejaId: null });
    sessionExpiredListener?.();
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

const STRICT_IMAGE_DATA_URL_REGEX =
  /^data:(image\/(?:jpeg|png|webp|svg\+xml));base64,([A-Za-z0-9+/=]+)$/;

export function normalizeImageDataUrl(rawDataUrl: string, fallbackMime: string): string {
  const trimmed = rawDataUrl.trim();
  const commaIdx = trimmed.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('Formato de imagem inválido para envio.');
  }

  const header = trimmed.slice(0, commaIdx);
  const rawBase64 = trimmed.slice(commaIdx + 1).replace(/\s+/g, '');

  const mimeMatch = /^data:([^;,]+)/i.exec(header);
  const extractedMime = (mimeMatch?.[1] ?? fallbackMime).toLowerCase();
  const normalized = `data:${extractedMime};base64,${rawBase64}`;

  if (!STRICT_IMAGE_DATA_URL_REGEX.test(normalized)) {
    throw new Error('Formato inválido. Use apenas imagens JPEG, PNG, WebP ou SVG.');
  }

  return normalized;
}

function estimateBase64Bytes(base64: string): number {
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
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
  const maxBytes = maxMb * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new Error(`A imagem deve ter no máximo ${maxMb} MB.`);
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Falha ao ler o arquivo de imagem.'));
    reader.readAsDataURL(file);
  });

  const dataUrl = normalizeImageDataUrl(rawDataUrl, file.type);
  const base64Part = dataUrl.slice(dataUrl.indexOf(',') + 1);
  if (estimateBase64Bytes(base64Part) > maxBytes) {
    throw new Error(`A imagem deve ter no máximo ${maxMb} MB.`);
  }

  return apiFetch<{ data: { url: string; mimeType: string; size: number } }>('/uploads/imagem', {
    method: 'POST',
    body: JSON.stringify({ dataUrl, categoria }),
  });
}
