import { FormEvent, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, KeyRound } from 'lucide-react';
import { apiFetch } from '../../lib/api-client';

export function PrimeiroAcessoPage() {
  const [email, setEmail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    setSubmitting(true);
    try {
      const res = await apiFetch<{ success: boolean; message: string }>(
        '/auth/first-access',
        {
          method: 'POST',
          body: JSON.stringify({ email }),
        },
        false
      );
      setMessage(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao processar solicitação.');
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
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-white shrink-0">
            <KeyRound className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-slate-900">Primeiro Acesso</h1>
            <p className="text-sm text-slate-500">
              Informe seu e-mail cadastrado para receber um link de uso único e definir sua senha pessoal.
            </p>
          </div>
        </div>

        {message && (
          <div role="status" className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2.5 text-sm text-emerald-800">
            {message}
          </div>
        )}

        {error && (
          <div role="alert" className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-700">
            {error}
          </div>
        )}

        <div className="space-y-1.5">
          <label htmlFor="first-access-email" className="block text-sm font-medium text-slate-700">
            E-mail cadastrado
          </label>
          <input
            id="first-access-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="seu.email@igreja.org.br"
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="w-full min-h-[44px] rounded-xl bg-primary px-4 py-2.5 text-sm font-medium text-white transition hover:opacity-95 disabled:opacity-60"
        >
          {submitting ? 'Enviando...' : 'Receber link de primeiro acesso'}
        </button>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <Link
            to="/login"
            className="min-h-[44px] inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="h-4 w-4" /> Voltar para o login
          </Link>
          <Link
            to="/esqueci-minha-senha"
            className="min-h-[44px] inline-flex items-center text-xs font-medium text-primary hover:underline"
          >
            Já acessou antes? Esqueci minha senha
          </Link>
        </div>
      </form>
    </main>
  );
}
