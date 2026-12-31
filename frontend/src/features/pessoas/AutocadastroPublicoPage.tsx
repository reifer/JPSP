import { useQuery } from '@tanstack/react-query';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { FormField } from '../../components/ui/FormField';
import { apiFetch, resolveAssetUrl } from '../../lib/api-client';
import { formatIgrejaSelectLabel } from '../../lib/enum-labels';
import { syncStealthGateMetaTag } from '../../lib/stealth-gate';
import { applyTenantThemeCssVars } from '../../lib/theme-colors';

interface PublicIgrejaBranding {
  slug: string;
  nome_igreja: string;
  nome_juventude: string;
  cor_primaria: string;
  logo_url: string | null;
  presbiterio_nome: string;
  stealth_gate_enabled?: boolean;
}

export function AutocadastroPublicoPage() {
  const { slug } = useParams();
  const [nome, setNome] = useState('');
  const [telefone, setTelefone] = useState('');
  const [email, setEmail] = useState('');
  const [lgpd, setLgpd] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [logoError, setLogoError] = useState(false);
  const submittingRef = useRef(false);

  const brandingQuery = useQuery({
    queryKey: ['public', 'igreja-branding', slug],
    queryFn: () =>
      apiFetch<{ data: PublicIgrejaBranding }>(
        `/public/igrejas/${encodeURIComponent(slug ?? '')}/branding`,
        undefined,
        false
      ),
    enabled: Boolean(slug),
    retry: false,
    staleTime: 60_000,
  });

  const branding = brandingQuery.data?.data;
  const resolvedLogoUrl = resolveAssetUrl(branding?.logo_url ?? null);

  useEffect(() => {
    setLogoError(false);
  }, [resolvedLogoUrl]);

  useEffect(() => {
    if (!branding) return;
    applyTenantThemeCssVars(branding.cor_primaria);
    syncStealthGateMetaTag(branding.stealth_gate_enabled);
    document.title = `Autocadastro — ${formatIgrejaSelectLabel(branding)}`;
  }, [branding]);

  const fallbackLabel = slug ? slug.replace(/-/g, ' ') : 'Juventude';
  const brandingTitle = branding ? formatIgrejaSelectLabel(branding) : fallbackLabel;
  const fallbackInitials = (branding?.nome_juventude ?? fallbackLabel).slice(0, 3).toUpperCase();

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
        <div className="flex items-center gap-3">
          {resolvedLogoUrl && !logoError ? (
            <img
              src={resolvedLogoUrl}
              alt={brandingTitle}
              onError={() => setLogoError(true)}
              className="h-12 w-12 rounded-xl object-contain border border-slate-200 bg-white p-1 shrink-0"
            />
          ) : (
            <div className="h-12 w-12 rounded-xl bg-primary text-white flex items-center justify-center text-sm font-bold shrink-0">
              {fallbackInitials}
            </div>
          )}
          <div className="min-w-0">
            <h1 className="text-lg font-semibold text-slate-900">Autocadastro</h1>
            <p className="text-xs text-slate-600 truncate">{brandingTitle}</p>
          </div>
        </div>

        {done ? (
          <p role="status" className="text-sm text-emerald-700 bg-emerald-50 p-3 rounded-xl">
            Cadastro enviado! Nossa liderança irá revisar e confirmar seu acesso.
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3">
            {error && (
              <p role="alert" className="text-sm text-red-600">
                {error}
              </p>
            )}
            <FormField id="autocadastro-nome" label="Nome completo *">
              <input
                required
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                placeholder="Nome completo"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
            </FormField>
            <FormField id="autocadastro-telefone" label="WhatsApp (DDD + número)">
              <input
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={telefone}
                onChange={(e) => setTelefone(e.target.value)}
                placeholder="WhatsApp (DDD + número)"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
            </FormField>
            <FormField id="autocadastro-email" label="E-mail">
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="E-mail"
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
            </FormField>
            <label className="min-h-[44px] flex items-center gap-2 text-xs text-slate-700">
              <input type="checkbox" checked={lgpd} onChange={(e) => setLgpd(e.target.checked)} required />
              <span>Autorizo o uso dos meus dados conforme a LGPD.</span>
            </label>
            <Button
              type="submit"
              variant="primary"
              disabled={submitting}
              className="w-full"
            >
              {submitting ? 'Enviando...' : 'Enviar Cadastro'}
            </Button>
          </form>
        )}
      </div>
    </main>
  );
}
