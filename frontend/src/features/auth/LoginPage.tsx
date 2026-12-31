import { FormEvent, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Fingerprint, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { apiFetch, resolveAssetUrl } from '../../lib/api-client';
import { syncStealthGateMetaTag } from '../../lib/stealth-gate';
import {
  formatWebAuthnError,
  getBiometriaLocal,
  isModoBiometriaDevFrontend,
  isWebAuthnSuportado,
} from '../../lib/webauthn';

export function LoginPage() {
  const { login, loginWithBiometria } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState(() => getBiometriaLocal()?.email ?? '');
  const [senha, setSenha] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [biometriaLoading, setBiometriaLoading] = useState(false);
  const [logoError, setLogoError] = useState(false);

  const { data: manifest } = useQuery({
    queryKey: ['public', 'manifest'],
    queryFn: () =>
      apiFetch<{
        logo_url?: string | null;
        name?: string;
        stealth_gate_enabled?: boolean;
      }>('/public/manifest'),
    retry: false,
    staleTime: 0,
    refetchOnMount: 'always',
  });

  useEffect(() => {
    if (manifest?.stealth_gate_enabled !== undefined) {
      syncStealthGateMetaTag(manifest.stealth_gate_enabled);
    }
  }, [manifest?.stealth_gate_enabled]);

  const resolvedLogoUrl = resolveAssetUrl(manifest?.logo_url ?? null);

  useEffect(() => {
    setLogoError(false);
  }, [resolvedLogoUrl]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, senha);
      if (isWebAuthnSuportado() || isModoBiometriaDevFrontend()) {
        try {
          sessionStorage.setItem('jpsp_prompt_biometria_pos_login', '1');
        } catch {
          // ignore storage errors
        }
      }
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao autenticar');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleBiometriaLogin() {
    const targetEmail = email.trim() || undefined;
    setError(null);
    setBiometriaLoading(true);
    try {
      await loginWithBiometria(targetEmail);
      navigate('/', { replace: true });
    } catch (err) {
      setError(formatWebAuthnError(err));
    } finally {
      setBiometriaLoading(false);
    }
  }

  const podeUsarBiometria = isWebAuthnSuportado() || isModoBiometriaDevFrontend();

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 flex items-center justify-center">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl bg-white p-6 shadow-sm border border-slate-200 space-y-5"
      >
        <div className="flex items-center gap-4">
          {resolvedLogoUrl && !logoError ? (
            <img
              src={resolvedLogoUrl}
              alt="Logo Lighthouse"
              onError={() => setLogoError(true)}
              className="h-16 sm:h-20 w-auto max-w-[148px] object-contain shrink-0"
            />
          ) : (
            <div className="flex h-16 w-16 sm:h-20 sm:w-20 items-center justify-center rounded-2xl bg-primary text-white shrink-0">
              <ShieldCheck className="h-9 w-9" />
            </div>
          )}
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              GESTÃO MINISTERIAL
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold leading-tight text-slate-900">
              Sistema Lighthouse
            </h1>
          </div>
        </div>

        {error && (
          <div role="alert" className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-700">
            {error}
          </div>
        )}

        <div className="space-y-1.5">
          <label htmlFor="email" className="block text-sm font-medium text-slate-700">
            E-mail
          </label>
          <input
            id="email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="seu@email.com"
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="senha" className="block text-sm font-medium text-slate-700">
              Senha
            </label>
            <Link
              to="/esqueci-minha-senha"
              className="min-h-[44px] inline-flex items-center text-xs font-medium text-primary hover:underline"
            >
              Esqueci minha senha
            </Link>
          </div>
          <div className="relative flex items-center">
            <input
              id="senha"
              type={showPassword ? 'text' : 'password'}
              required
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
              placeholder="••••••••"
              className="w-full min-h-[44px] rounded-xl border border-slate-300 pl-3 pr-12 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
              aria-pressed={showPassword}
              className="absolute right-1 min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-700"
            >
              {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
            </button>
          </div>
        </div>

        <button
          type="submit"
          disabled={submitting || biometriaLoading}
          className="w-full min-h-[44px] rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-white transition hover:opacity-95 disabled:opacity-60"
        >
          {submitting ? 'Entrando...' : 'Entrar'}
        </button>

        {podeUsarBiometria && (
          <button
            type="button"
            disabled={biometriaLoading || submitting}
            onClick={() => void handleBiometriaLogin()}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            <Fingerprint className="h-5 w-5 text-primary" />
            <span>{biometriaLoading ? 'Verificando digital...' : 'Entrar com Digital / Biometria'}</span>
          </button>
        )}

        <div className="pt-1 border-t border-slate-100 text-center">
          <Link
            to="/primeiro-acesso"
            className="min-h-[44px] w-full inline-flex items-center justify-center rounded-xl text-sm font-medium text-primary hover:bg-slate-50"
          >
            Primeiro acesso? Receber instruções
          </Link>
        </div>
      </form>
    </main>
  );
}
