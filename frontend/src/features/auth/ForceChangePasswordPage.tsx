import { FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Eye, EyeOff, KeyRound } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { apiFetch } from '../../lib/api-client';

export function ForceChangePasswordPage() {
  const { usuario, login, markPasswordChanged, logout } = useAuth();
  const isFirstAccess = usuario?.primeiro_acesso_concluido === false;
  const navigate = useNavigate();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 8) {
      setError('A nova senha deve ter no mínimo 8 caracteres.');
      return;
    }
    if (newPassword === currentPassword) {
      setError('A nova senha deve ser diferente da senha atual.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('A confirmação da nova senha não confere.');
      return;
    }
    setSubmitting(true);
    const wasMandatoryChange = Boolean(
      usuario?.mustChangePassword ?? usuario?.precisa_trocar_senha
    );
    const emailLogin = usuario?.email_login;
    try {
      await apiFetch('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword,
          newPassword,
          confirmNewPassword,
        }),
      });
      markPasswordChanged();
      if (!wasMandatoryChange) {
        if (emailLogin) {
          try {
            await login(emailLogin, newPassword);
          } catch {
            await logout();
            navigate('/login', { replace: true });
            return;
          }
        } else {
          await logout();
          navigate('/login', { replace: true });
          return;
        }
      }
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar senha.');
    } finally {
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
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-500 text-white">
            <KeyRound className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-slate-900">
              {isFirstAccess ? 'Concluir Primeiro Acesso' : 'Troca Obrigatória de Senha'}
            </h1>
            <p className="text-sm text-slate-500">
              {isFirstAccess
                ? 'Você entrou com sua senha inicial temporária. Defina agora sua senha pessoal para liberar o acesso completo.'
                : 'Por segurança, defina uma nova senha pessoal para continuar.'}
            </p>
          </div>
        </div>

        {error && (
          <div role="alert" className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-700">
            {error}
          </div>
        )}

        <div className="space-y-1.5">
          <label htmlFor="current-pw" className="block text-sm font-medium text-slate-700">
            {isFirstAccess ? 'Senha inicial (temporária)' : 'Senha atual / provisória'}
          </label>
          <input
            id="current-pw"
            type="password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="new-pw" className="block text-sm font-medium text-slate-700">
            Nova senha (mínimo 8 caracteres)
          </label>
          <div className="relative flex items-center">
            <input
              id="new-pw"
              type={showNew ? 'text' : 'password'}
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 pl-3 pr-12 py-2 text-sm"
            />
            <button
              type="button"
              onClick={() => setShowNew((prev) => !prev)}
              aria-label={showNew ? 'Ocultar senha' : 'Mostrar senha'}
              aria-pressed={showNew}
              className="absolute right-1 min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-slate-500"
            >
              {showNew ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
            </button>
          </div>
        </div>

        <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-600 space-y-1">
          <p className="font-medium text-slate-700">Requisitos da nova senha:</p>
          <ul className="list-disc pl-4 space-y-0.5">
            <li>Mínimo de 8 caracteres;</li>
            <li>Deve ser diferente da senha atual/provisória;</li>
            <li>A confirmação deve ser idêntica à nova senha.</li>
          </ul>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="confirm-pw" className="block text-sm font-medium text-slate-700">
            Confirmar nova senha
          </label>
          <div className="relative flex items-center">
            <input
              id="confirm-pw"
              type={showConfirm ? 'text' : 'password'}
              required
              minLength={8}
              value={confirmNewPassword}
              onChange={(e) => setConfirmNewPassword(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 pl-3 pr-12 py-2 text-sm"
            />
            <button
              type="button"
              onClick={() => setShowConfirm((prev) => !prev)}
              aria-label={showConfirm ? 'Ocultar confirmação de senha' : 'Mostrar confirmação de senha'}
              aria-pressed={showConfirm}
              className="absolute right-1 min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-slate-500"
            >
              {showConfirm ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[44px] rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-white disabled:opacity-60"
          >
            {submitting ? 'Salvando...' : 'Salvar Nova Senha'}
          </button>
          <button
            type="button"
            onClick={() => void logout()}
            className="w-full min-h-[44px] rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600"
          >
            Sair
          </button>
        </div>
      </form>
    </main>
  );
}
