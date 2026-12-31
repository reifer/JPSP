import { FormEvent, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Eye, EyeOff, KeyRound } from 'lucide-react';
import { apiFetch } from '../../lib/api-client';

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const initialToken = searchParams.get('token')?.trim() ?? '';
  const isPrimeiroAcesso = searchParams.get('modo') === 'primeiro-acesso';

  const [token, setToken] = useState(initialToken);
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submittingRef.current) return;

    setError(null);
    setMessage(null);

    const normalizedToken = token.trim();
    if (!normalizedToken) {
      setError('Token de redefinição ausente ou inválido.');
      return;
    }

    if (newPassword.length < 8) {
      setError('A nova senha deve ter no mínimo 8 caracteres.');
      return;
    }

    if (newPassword !== confirmNewPassword) {
      setError('A confirmação da nova senha não confere.');
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const res = await apiFetch<{ success: boolean; message: string }>(
        '/auth/reset-password',
        {
          method: 'POST',
          body: JSON.stringify({
            token: normalizedToken,
            newPassword,
            confirmNewPassword,
          }),
        },
        false
      );
      setMessage(res.message);
      setNewPassword('');
      setConfirmNewPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao redefinir a senha.');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 flex items-center justify-center">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl bg-white p-6 shadow-sm border border-slate-200 space-y-5"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-white shrink-0">
            <KeyRound className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-slate-900">
              {isPrimeiroAcesso ? 'Definir Senha de Primeiro Acesso' : 'Redefinir Senha'}
            </h1>
            <p className="text-sm text-slate-500">
              {isPrimeiroAcesso
                ? 'Cadastre sua senha pessoal para concluir seu primeiro acesso no Lighthouse.'
                : 'Escolha uma nova senha pessoal para a sua conta no Lighthouse.'}
            </p>
          </div>
        </div>

        {message && (
          <div role="status" className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2.5 text-sm text-emerald-800 space-y-2">
            <p>{message}</p>
            <Link to="/login" className="inline-flex font-semibold text-emerald-900 underline">
              Ir para o login
            </Link>
          </div>
        )}

        {error && (
          <div role="alert" className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-700">
            {error}
          </div>
        )}

        {!message && (
          <>
            {!initialToken && (
              <div className="space-y-1.5">
                <label htmlFor="reset-token" className="block text-sm font-medium text-slate-700">
                  Token de verificação
                </label>
                <input
                  id="reset-token"
                  type="text"
                  required
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="Cole o código recebido por e-mail"
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <label htmlFor="reset-new-password" className="block text-sm font-medium text-slate-700">
                Nova senha (mínimo 8 caracteres)
              </label>
              <div className="relative flex items-center">
                <input
                  id="reset-new-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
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

            <div className="space-y-1.5">
              <label
                htmlFor="reset-confirm-password"
                className="block text-sm font-medium text-slate-700"
              >
                Confirmar nova senha
              </label>
              <input
                id="reset-confirm-password"
                type="password"
                required
                minLength={8}
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[44px] rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-white transition hover:opacity-95 disabled:opacity-60"
            >
              {submitting ? 'Salvando...' : 'Confirmar nova senha'}
            </button>
          </>
        )}

        <Link
          to="/login"
          className="min-h-[44px] inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" /> Voltar para o login
        </Link>
      </form>
    </main>
  );
}
