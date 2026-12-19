import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { apiFetch, refreshSessionSingleFlight, setAuthHeadersState } from '../lib/api-client';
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
  }) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const FIRST_ACCESS_DONE_STORAGE_KEY = 'lighthouse_first_access_done';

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
  const [usuario, setUsuario] = useState<UsuarioAuth | null>(null);
  const [presbiterio, setPresbiterio] = useState<PresbiterioBranding | null>(null);
  const [celulasLideradas, setCelulasLideradas] = useState<CelulaLideradaResumo[]>([]);
  const [contextosDisponiveis, setContextosDisponiveis] = useState<ContextoDisponivel[]>([]);
  const [contextoAtivo, setContextoAtivo] = useState<ContextoDisponivel | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const applyInitialContext = useCallback((contextos: ContextoDisponivel[]) => {
    const first = contextos[0] ?? null;
    setContextoAtivo(first);
    if (first) {
      setAuthHeadersState({
        modo: first.modo,
        igrejaId: first.igreja_id,
      });
    }
  }, []);

  useEffect(() => {
    let active = true;
    refreshSessionSingleFlight()
      .then((data) => {
        if (!active) return;
        setAuthHeadersState({ accessToken: data.access_token });
        setUsuario(data.usuario);
        if (data.usuario?.primeiro_acesso_concluido === true) {
          markFirstAccessDoneOnDevice();
        }
        setPresbiterio(data.presbiterio ?? null);
        setCelulasLideradas(data.celulas_lideradas ?? []);
        setContextosDisponiveis(data.contextos_disponiveis);
        applyInitialContext(data.contextos_disponiveis);
      })
      .catch(() => {
        if (!active) return;
        setAuthHeadersState({ accessToken: null });
        setUsuario(null);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [applyInitialContext]);

  const login = useCallback(
    async (email_login: string, senha: string) => {
      const data = await apiFetch<{
        access_token: string;
        usuario: UsuarioAuth;
        presbiterio?: PresbiterioBranding | null;
        celulas_lideradas?: CelulaLideradaResumo[];
        contextos_disponiveis: ContextoDisponivel[];
      }>(
        '/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({ email_login, senha }),
        },
        false
      );

      setAuthHeadersState({ accessToken: data.access_token });
      setUsuario(data.usuario);
      if (data.usuario?.primeiro_acesso_concluido === true) {
        markFirstAccessDoneOnDevice();
      }
      setPresbiterio(data.presbiterio ?? null);
      setCelulasLideradas(data.celulas_lideradas ?? []);
      setContextosDisponiveis(data.contextos_disponiveis);
      applyInitialContext(data.contextos_disponiveis);
    },
    [applyInitialContext]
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
      const usarModoDev = isModoBiometriaDevFrontend() && Boolean(localBio?.modo_dev);

      const credencialIdParaSalvar =
        desafio.credencial_permitida_id ?? localBio?.credencial_id ?? '';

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

      const data = await apiFetch<{
        access_token: string;
        usuario: UsuarioAuth;
        presbiterio?: PresbiterioBranding | null;
        celulas_lideradas?: CelulaLideradaResumo[];
        contextos_disponiveis: ContextoDisponivel[];
      }>(
        '/auth/biometria/verificar',
        {
          method: 'POST',
          body: JSON.stringify(payloadVerificar),
        },
        false
      );

      if (data.usuario?.email_login && payloadVerificar.credencial_id) {
        saveBiometriaLocal({
          email: data.usuario.email_login,
          credencial_id: payloadVerificar.credencial_id,
          modo_dev: usarModoDev || undefined,
        });
      }

      setAuthHeadersState({ accessToken: data.access_token });
      setUsuario(data.usuario);
      if (data.usuario?.primeiro_acesso_concluido === true) {
        markFirstAccessDoneOnDevice();
      }
      setPresbiterio(data.presbiterio ?? null);
      setCelulasLideradas(data.celulas_lideradas ?? []);
      setContextosDisponiveis(data.contextos_disponiveis);
      applyInitialContext(data.contextos_disponiveis);
    },
    [applyInitialContext]
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' }, false);
    } finally {
      setAuthHeadersState({ accessToken: null, modo: 'LOCAL', igrejaId: null });
      setUsuario(null);
      setPresbiterio(null);
      setCelulasLideradas([]);
      setContextosDisponiveis([]);
      setContextoAtivo(null);
      queryClient.clear();
    }
  }, [queryClient]);

  const switchContext = useCallback(
    async (params: { modo: ContextModo; igreja_id?: string | null; papel_codigo?: string }) => {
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
        body: JSON.stringify(params),
      });

      setAuthHeadersState({
        modo: result.modo,
        igrejaId: result.igreja_id,
      });

      setContextoAtivo({
        modo: result.modo,
        papel_codigo: result.papel_codigo,
        designacoes: result.designacoes ?? [],
        papel_nome: result.papel_codigo,
        presbiterio_id: result.presbiterio_id,
        igreja_id: result.igreja_id,
        igreja_slug: result.igreja?.slug ?? null,
        nome_igreja: result.igreja?.nome_igreja ?? null,
        nome_juventude: result.igreja?.nome_juventude ?? 'Visão Presbitério',
        logo_url: result.igreja?.logo_url ?? null,
        cor_primaria: result.igreja?.cor_primaria ?? '#1E3A8A',
        celula_id: result.celula_id ?? null,
        celula_nome: result.celula_nome ?? null,
      });

      await queryClient.invalidateQueries();
    },
    [queryClient]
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
    const data = await refreshSessionSingleFlight();

    setAuthHeadersState({ accessToken: data.access_token });
    setUsuario(data.usuario);
    if (data.usuario?.primeiro_acesso_concluido === true) {
      markFirstAccessDoneOnDevice();
    }
    setPresbiterio(data.presbiterio ?? null);
    setCelulasLideradas(data.celulas_lideradas ?? []);
    setContextosDisponiveis(data.contextos_disponiveis);

    setContextoAtivo((prev) => {
      if (!prev) {
        const first = data.contextos_disponiveis[0] ?? null;
        if (first) {
          setAuthHeadersState({ modo: first.modo, igrejaId: first.igreja_id });
        }
        return first;
      }
      const matched = data.contextos_disponiveis.find(
        (c) =>
          c.modo === prev.modo &&
          c.igreja_id === prev.igreja_id &&
          c.papel_codigo === prev.papel_codigo
      );
      return matched ?? prev;
    });
  }, []);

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
