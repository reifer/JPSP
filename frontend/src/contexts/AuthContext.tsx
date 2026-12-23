import {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  apiFetch,
  RefreshSessionResponse,
  refreshSessionSingleFlight,
  registerAuthSessionListeners,
  setAuthHeadersState,
} from '../lib/api-client';
import { clearOfflineDb } from '../lib/offline-db';
import { unsubscribePushNotifications } from '../lib/push-notifications';
import {
  assinarDesafioWebAuthn,
  BiometriaDesafioResponse,
  clearBiometriaLocal,
  getBiometriaLocal,
  isModoBiometriaDevFrontend,
  saveBiometriaLocal,
} from '../lib/webauthn';
import {
  CelulaLideradaResumo,
  ContextModo,
  ContextoDisponivel,
  DesignacaoTipo,
  PresbiterioBranding,
  UsuarioAuth,
} from '../types/auth';

interface AuthContextValue {
  usuario: UsuarioAuth | null;
  presbiterio: PresbiterioBranding | null;
  celulasLideradas: CelulaLideradaResumo[];
  contextosDisponiveis: ContextoDisponivel[];
  contextoAtivo: ContextoDisponivel | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  mustChangePassword: boolean;
  markPasswordChanged: () => void;
  setBiometriaHabilitadaState: (habilitada: boolean) => void;
  updatePresbiterioBrandingState: (branding: PresbiterioBranding) => void;
  login: (email_login: string, senha: string) => Promise<void>;
  loginWithBiometria: (email_login?: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
  switchContext: (params: {
    modo: ContextModo;
    igreja_id?: string | null;
    papel_codigo?: string;
    celula_id?: string | null;
  }) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const FIRST_ACCESS_DONE_STORAGE_KEY = 'lighthouse_first_access_done';

const DETAIL_ROUTE_PATTERNS: RegExp[] = [
  /^\/pessoas\/(?!novo(?:\/|$)|aniversariantes(?:\/|$)|taxonomias(?:\/|$)|relatorios(?:\/|$)|historico(?:\/|$)|igrejas(?:\/|$)|designacoes(?:\/|$))[^/]+/,
  /^\/celulas\/(?!nova(?:\/|$)|categorias(?:\/|$)|relatorios(?:\/|$)|igrejas(?:\/|$)|designacoes(?:\/|$))[^/]+/,
  /^\/dashboard\/celula\/[^/]+/,
  /^\/agenda\/eventos\/[^/]+/,
  /^\/ensino\/turmas\/[^/]+/,
];

function shouldRedirectOnContextSwitch(
  pathname: string,
  nextContext: {
    papel_codigo: ContextoDisponivel['papel_codigo'];
    designacoes?: DesignacaoTipo[];
  }
): boolean {
  if (DETAIL_ROUTE_PATTERNS.some((pattern) => pattern.test(pathname))) {
    return true;
  }
  if (
    pathname.startsWith('/financeiro') &&
    pathname !== '/financeiro/meus-comprovantes' &&
    nextContext.papel_codigo !== 'ADMIN_LOCAL' &&
    !(nextContext.designacoes ?? []).includes('FINANCEIRO')
  ) {
    return true;
  }
  return false;
}

async function clearBrowserCaches(): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window) || !window.caches) {
    return;
  }
  try {
    const keys = await window.caches.keys();
    await Promise.all(
      keys
        .filter((key) => !key.startsWith('workbox-precache'))
        .map((key) => window.caches.delete(key))
    );
  } catch {
    // ignore Cache Storage errors
  }
}

async function purgeClientSessionStorage(opts: { notifyPushBackend: boolean }): Promise<void> {
  clearBiometriaLocal();
  try {
    sessionStorage.removeItem('jpsp_prompt_biometria_pos_login');
  } catch {
    // ignore storage errors
  }

  await Promise.allSettled([
    unsubscribePushNotifications({
      persistOptOut: false,
      notifyBackend: opts.notifyPushBackend,
    }),
    clearOfflineDb(),
    clearBrowserCaches(),
  ]);
}

export function markFirstAccessDoneOnDevice(): void {
  try {
    window.localStorage.setItem(FIRST_ACCESS_DONE_STORAGE_KEY, '1');
  } catch {
    // ignore storage errors
  }
}

export function isFirstAccessDoneOnDevice(): boolean {
  try {
    return window.localStorage.getItem(FIRST_ACCESS_DONE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();
  const [usuario, setUsuario] = useState<UsuarioAuth | null>(null);
  const [presbiterio, setPresbiterio] = useState<PresbiterioBranding | null>(null);
  const [celulasLideradas, setCelulasLideradas] = useState<CelulaLideradaResumo[]>([]);
  const [contextosDisponiveis, setContextosDisponiveis] = useState<ContextoDisponivel[]>([]);
  const [contextoAtivo, setContextoAtivo] = useState<ContextoDisponivel | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const hasInitializedRef = useRef(false);

  const clearReactSessionState = useCallback(() => {
    setAuthHeadersState({ accessToken: null, modo: 'LOCAL', igrejaId: null });
    setUsuario(null);
    setPresbiterio(null);
    setCelulasLideradas([]);
    setContextosDisponiveis([]);
    setContextoAtivo(null);
    queryClient.clear();
  }, [queryClient]);

  const applySessionData = useCallback(
    (data: RefreshSessionResponse, preserveActiveContext: boolean) => {
      setAuthHeadersState({ accessToken: data.access_token });
      setUsuario((prev) => ({
        ...data.usuario,
        biometria_habilitada:
          data.usuario.biometria_habilitada ??
          (preserveActiveContext ? prev?.biometria_habilitada : undefined),
      }));
      if (data.usuario?.primeiro_acesso_concluido === true) {
        markFirstAccessDoneOnDevice();
      }
      setPresbiterio(data.presbiterio ?? null);
      setCelulasLideradas(data.celulas_lideradas ?? []);
      setContextosDisponiveis(data.contextos_disponiveis);

      setContextoAtivo((prev) => {
        if (!preserveActiveContext || !prev) {
          const first = data.contextos_disponiveis[0] ?? null;
          setAuthHeadersState({
            modo: first?.modo ?? 'LOCAL',
            igrejaId: first?.igreja_id ?? null,
          });
          return first;
        }

        const matched =
          data.contextos_disponiveis.find(
            (c) =>
              c.modo === prev.modo &&
              c.igreja_id === prev.igreja_id &&
              c.papel_codigo === prev.papel_codigo &&
              (c.celula_id ?? null) === (prev.celula_id ?? null)
          ) ??
          data.contextos_disponiveis.find(
            (c) =>
              c.modo === prev.modo &&
              c.igreja_id === prev.igreja_id &&
              c.papel_codigo === prev.papel_codigo
          );

        if (matched) {
          setAuthHeadersState({
            modo: matched.modo,
            igrejaId: matched.igreja_id,
          });
          return matched;
        }

        const isGlobalStillActive =
          Boolean(data.usuario?.is_global_admin) &&
          data.contextos_disponiveis.some((c) => c.papel_codigo === 'ADMIN_GLOBAL');
        if (
          isGlobalStillActive &&
          prev.papel_codigo === 'ADMIN_GLOBAL' &&
          prev.modo === 'LOCAL' &&
          prev.igreja_id
        ) {
          setAuthHeadersState({
            modo: 'LOCAL',
            igrejaId: prev.igreja_id,
          });
          return prev;
        }

        const fallback = data.contextos_disponiveis[0] ?? null;
        setAuthHeadersState({
          modo: fallback?.modo ?? 'LOCAL',
          igrejaId: fallback?.igreja_id ?? null,
        });
        queueMicrotask(() => {
          queryClient.removeQueries({ type: 'inactive' });
          void queryClient.resetQueries();
        });
        return fallback;
      });
    },
    [queryClient]
  );

  useEffect(() => {
    return registerAuthSessionListeners({
      onSessionRefreshed: (data) => {
        applySessionData(data, hasInitializedRef.current);
      },
      onSessionExpired: () => {
        clearReactSessionState();
        void purgeClientSessionStorage({ notifyPushBackend: false });
      },
    });
  }, [applySessionData, clearReactSessionState]);

  useEffect(() => {
    let active = true;
    refreshSessionSingleFlight()
      .then((data) => {
        if (!active) return;
        applySessionData(data, false);
        hasInitializedRef.current = true;
      })
      .catch(() => {
        if (!active) return;
        setAuthHeadersState({ accessToken: null, modo: 'LOCAL', igrejaId: null });
        setUsuario(null);
        setContextoAtivo(null);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [applySessionData]);

  const login = useCallback(
    async (email_login: string, senha: string) => {
      const data = await apiFetch<RefreshSessionResponse>(
        '/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({ email_login, senha }),
        },
        false
      );

      applySessionData(data, false);
      hasInitializedRef.current = true;
    },
    [applySessionData]
  );

  const loginWithBiometria = useCallback(
    async (email_login?: string) => {
      const emailLimpo = email_login?.trim() || undefined;
      const desafio = await apiFetch<BiometriaDesafioResponse>(
        '/auth/biometria/desafio',
        {
          method: 'POST',
          body: JSON.stringify({
            ...(emailLimpo ? { email: emailLimpo } : {}),
            finalidade: 'autenticacao',
          }),
        },
        false
      );

      const localBio = getBiometriaLocal();
      const localBioPertenceAoAlvo = Boolean(
        localBio &&
          (!emailLimpo ||
            !localBio.email ||
            localBio.email.toLowerCase() === emailLimpo.toLowerCase())
      );
      const usarModoDev =
        isModoBiometriaDevFrontend() && localBioPertenceAoAlvo && Boolean(localBio?.modo_dev);

      const credencialIdParaSalvar =
        desafio.credencial_permitida_id ?? (localBioPertenceAoAlvo ? localBio?.credencial_id : '') ?? '';

      const payloadVerificar = usarModoDev
        ? {
            desafio_id: desafio.desafio_id,
            ...(emailLimpo ? { email: emailLimpo } : {}),
            credencial_id: credencialIdParaSalvar,
            modo_dispositivo: true,
          }
        : {
            desafio_id: desafio.desafio_id,
            ...(emailLimpo ? { email: emailLimpo } : {}),
            ...(await assinarDesafioWebAuthn(desafio)),
          };

      const data = await apiFetch<RefreshSessionResponse>(
        '/auth/biometria/verificar',
        {
          method: 'POST',
          body: JSON.stringify(payloadVerificar),
        },
        false
      );

      if (payloadVerificar.credencial_id) {
        saveBiometriaLocal({
          credencial_id: payloadVerificar.credencial_id,
          modo_dev: usarModoDev || undefined,
        });
      }

      applySessionData(data, false);
      hasInitializedRef.current = true;
    },
    [applySessionData]
  );

  const logout = useCallback(async () => {
    await unsubscribePushNotifications({
      persistOptOut: false,
      notifyBackend: true,
    }).catch(() => undefined);

    try {
      await apiFetch('/auth/logout', { method: 'POST' }, false);
    } catch {
      // prosseguir com limpeza local mesmo offline ou com token já expirado
    } finally {
      hasInitializedRef.current = false;
      clearReactSessionState();
      clearBiometriaLocal();
      try {
        sessionStorage.removeItem('jpsp_prompt_biometria_pos_login');
      } catch {
        // ignore storage errors
      }
      await Promise.allSettled([clearOfflineDb(), clearBrowserCaches()]);
    }
  }, [clearReactSessionState]);

  const switchContext = useCallback(
    async (params: {
      modo: ContextModo;
      igreja_id?: string | null;
      papel_codigo?: string;
      celula_id?: string | null;
    }) => {
      const requestBody: {
        modo: ContextModo;
        igreja_id?: string | null;
        papel_codigo?: string;
      } = {
        modo: params.modo,
        ...(params.igreja_id !== undefined ? { igreja_id: params.igreja_id } : {}),
        ...(params.papel_codigo ? { papel_codigo: params.papel_codigo } : {}),
      };

      const result = await apiFetch<{
        modo: ContextModo;
        presbiterio_id: string | null;
        igreja_id: string | null;
        papel_codigo: ContextoDisponivel['papel_codigo'];
        designacoes?: DesignacaoTipo[];
        celula_id?: string | null;
        celula_nome?: string | null;
        igreja: {
          id: string;
          slug: string;
          nome_igreja?: string;
          nome_juventude: string;
          logo_url: string | null;
          cor_primaria: string;
        } | null;
      }>('/auth/switch-context', {
        method: 'POST',
        body: JSON.stringify(requestBody),
      });

      await queryClient.cancelQueries();

      setAuthHeadersState({
        modo: result.modo,
        igrejaId: result.igreja_id,
      });

      const matchedDisponivel = contextosDisponiveis.find(
        (c) =>
          c.modo === result.modo &&
          c.igreja_id === result.igreja_id &&
          c.papel_codigo === result.papel_codigo &&
          (params.celula_id !== undefined
            ? (c.celula_id ?? null) === (params.celula_id ?? null)
            : true)
      );
      const matchedLiderada = params.celula_id
        ? celulasLideradas.find((cl) => cl.id === params.celula_id)
        : undefined;

      const resolvedCelulaId =
        params.celula_id !== undefined
          ? (matchedDisponivel?.celula_id ?? params.celula_id ?? null)
          : (result.celula_id ?? null);
      const resolvedCelulaNome =
        params.celula_id !== undefined
          ? (matchedDisponivel?.celula_nome ?? matchedLiderada?.nome ?? result.celula_nome ?? null)
          : (result.celula_nome ?? null);

      setContextoAtivo({
        modo: result.modo,
        papel_codigo: result.papel_codigo,
        designacoes: result.designacoes ?? [],
        papel_nome: matchedDisponivel?.papel_nome ?? result.papel_codigo,
        presbiterio_id: result.presbiterio_id,
        igreja_id: result.igreja_id,
        igreja_slug: result.igreja?.slug ?? null,
        nome_igreja: result.igreja?.nome_igreja ?? null,
        nome_juventude: result.igreja?.nome_juventude ?? 'Visão Presbitério',
        logo_url: result.igreja?.logo_url ?? null,
        cor_primaria: result.igreja?.cor_primaria ?? '#1E3A8A',
        celula_id: resolvedCelulaId,
        celula_nome: resolvedCelulaNome,
      });

      if (shouldRedirectOnContextSwitch(location.pathname, result)) {
        navigate('/', { replace: true });
      }

      const hasActiveObservers = queryClient
        .getQueryCache()
        .getAll()
        .some((q) => q.getObserversCount() > 0);
      if (!hasActiveObservers) {
        queryClient.clear();
      } else {
        queryClient.getMutationCache().clear();
        queryClient.removeQueries({ type: 'inactive' });
        await queryClient.resetQueries();
      }
    },
    [celulasLideradas, contextosDisponiveis, location.pathname, navigate, queryClient]
  );

  const markPasswordChanged = useCallback(() => {
    clearBiometriaLocal();
    markFirstAccessDoneOnDevice();
    setUsuario((prev) =>
      prev
        ? {
            ...prev,
            precisa_trocar_senha: false,
            mustChangePassword: false,
            primeiro_acesso_concluido: true,
            biometria_habilitada: false,
          }
        : prev
    );
  }, []);

  const setBiometriaHabilitadaState = useCallback((habilitada: boolean) => {
    setUsuario((prev) => (prev ? { ...prev, biometria_habilitada: habilitada } : prev));
  }, []);

  const updatePresbiterioBrandingState = useCallback((branding: PresbiterioBranding) => {
    setPresbiterio(branding);
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      const data = await refreshSessionSingleFlight();
      applySessionData(data, true);
    } catch (err) {
      hasInitializedRef.current = false;
      clearReactSessionState();
      void purgeClientSessionStorage({ notifyPushBackend: false });
      throw err;
    }
  }, [applySessionData, clearReactSessionState]);

  const mustChangePassword = Boolean(
    usuario?.mustChangePassword ?? usuario?.precisa_trocar_senha
  );

  return (
    <AuthContext.Provider
      value={{
        usuario,
        presbiterio,
        celulasLideradas,
        contextosDisponiveis,
        contextoAtivo,
        isLoading,
        isAuthenticated: Boolean(usuario),
        mustChangePassword,
        markPasswordChanged,
        setBiometriaHabilitadaState,
        updatePresbiterioBrandingState,
        login,
        loginWithBiometria,
        logout,
        refreshSession,
        switchContext,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth deve ser usado dentro de AuthProvider');
  return ctx;
}
