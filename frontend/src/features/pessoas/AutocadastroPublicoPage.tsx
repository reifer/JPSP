import { FormEvent, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { apiFetch } from '../../lib/api-client';

export function AutocadastroPublicoPage() {
  const { slug } = useParams();
  const [nome, setNome] = useState('');
  const [telefone, setTelefone] = useState('');
  const [email, setEmail] = useState('');
  const [lgpd, setLgpd] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submittingRef.current) return;

    setError(null);
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await apiFetch(
        `/public/igrejas/${slug}/autocadastro`,
        {
          method: 'POST',
          body: JSON.stringify({
            nome_completo: nome,
            telefone: telefone || null,
            email: email || null,
            lgpd_consent: lgpd,
          }),
        },
        false
      );
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar cadastro');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 flex items-center justify-center">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 border border-slate-200 shadow-sm space-y-4">
        <h1 className="text-lg font-semibold text-slate-900">Autocadastro — {slug}</h1>
        {done ? (
          <p className="text-sm text-emerald-700 bg-emerald-50 p-3 rounded-xl">
            Cadastro enviado! Nossa liderança irá revisar e confirmar seu acesso.
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3">
            {error && (
              <p role="alert" className="text-sm text-red-600">
                {error}
              </p>
            )}
            <input
              required
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              placeholder="Nome completo"
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
            <input
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              value={telefone}
              onChange={(e) => setTelefone(e.target.value)}
              placeholder="WhatsApp (DDD + número)"
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="E-mail"
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input type="checkbox" checked={lgpd} onChange={(e) => setLgpd(e.target.checked)} required />
              <span>Autorizo o uso dos meus dados conforme a LGPD.</span>
            </label>
            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[44px] rounded-xl bg-primary text-white text-sm font-medium disabled:opacity-60"
            >
              {submitting ? 'Enviando...' : 'Enviar Cadastro'}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
