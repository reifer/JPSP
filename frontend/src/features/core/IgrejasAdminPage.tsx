import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Building2, Camera, Edit2, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { ChangeEvent, FormEvent, useEffect, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/FeedbackStates';
import { ImageCropModal } from '../../components/ui/ImageCropModal';
import { apiFetch, resolveAssetUrl, uploadImagem } from '../../lib/api-client';
import { DEFAULT_PRIMARY_HEX, evaluatePrimaryColorContrast } from '../../lib/theme-colors';
import { IgrejaResumo, PresbiterioBranding } from '../../types/auth';
import { DesignacoesPanel } from './DesignacoesPanel';

export function IgrejasAdminPage() {
  const { contextoAtivo, updatePresbiterioBrandingState } = useAuth();
  const qc = useQueryClient();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [nomeIgreja, setNomeIgreja] = useState('');
  const [nomeJuventude, setNomeJuventude] = useState('');
  const [slug, setSlug] = useState('');
  const [logoUrl, setLogoUrl] = useState<string>('');
  const [corPrimaria, setCorPrimaria] = useState('#1E3A8A');
  const [cidade, setCidade] = useState('');
  const [bairro, setBairro] = useState('');
  const [uploadingIgrejaLogo, setUploadingIgrejaLogo] = useState(false);
  const [igrejaLogoNotice, setIgrejaLogoNotice] = useState<string | null>(null);
  const [cropLogoState, setCropLogoState] = useState<{
    file: File;
    target: 'presbiterio' | 'igreja';
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [presbNomeMinisterio, setPresbNomeMinisterio] = useState('Lighthouse Sistema de Gestão Ministerial');
  const [presbLogoUrl, setPresbLogoUrl] = useState('');
  const [presbImgError, setPresbImgError] = useState(false);
  const [uploadingPresbLogo, setUploadingPresbLogo] = useState(false);
  const [presbMsg, setPresbMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [expandedDesignacoesId, setExpandedDesignacoesId] = useState<string | null>(null);
  const [inativarTarget, setInativarTarget] = useState<IgrejaResumo | null>(null);
  const [listError, setListError] = useState<string | null>(null);

  const isGlobalAdmin = contextoAtivo?.papel_codigo === 'ADMIN_GLOBAL';

  const presbiterioQuery = useQuery({
    queryKey: ['core', 'presbiterio', 'branding'],
    queryFn: () => apiFetch<{ data: PresbiterioBranding }>('/presbiterio/branding'),
    enabled: isGlobalAdmin,
  });

  useEffect(() => {
    if (presbiterioQuery.data?.data) {
      setPresbNomeMinisterio(presbiterioQuery.data.data.nome_ministerio || 'Lighthouse Sistema de Gestão Ministerial');
      setPresbLogoUrl(presbiterioQuery.data.data.logo_url ?? '');
    }
  }, [presbiterioQuery.data]);

  const igrejasQuery = useQuery({
    queryKey: ['core', 'igrejas', 'all'],
    queryFn: () => apiFetch<{ data: IgrejaResumo[] }>('/igrejas'),
    enabled: isGlobalAdmin,
  });

  const savePresbMut = useMutation({
    mutationFn: (overrideLogoUrl?: string | null) =>
      apiFetch<{ data: PresbiterioBranding }>('/presbiterio/branding', {
        method: 'PATCH',
        body: JSON.stringify({
          nomeMinisterio: presbNomeMinisterio,
          logoUrl: overrideLogoUrl !== undefined ? overrideLogoUrl : (presbLogoUrl.trim() || null),
        }),
      }),
    onSuccess: (res) => {
      updatePresbiterioBrandingState(res.data);
      void qc.invalidateQueries({ queryKey: ['core', 'presbiterio', 'branding'] });
      void qc.invalidateQueries({ queryKey: ['public', 'manifest'] });
      setPresbMsg({ type: 'success', text: 'Identidade do Presbitério atualizada com sucesso.' });
    },
    onError: (err: Error) =>
      setPresbMsg({ type: 'error', text: err.message || 'Erro ao atualizar identidade do Presbitério.' }),
  });

  const saveMut = useMutation({
    mutationFn: () => {
      const payload = {
        nomeIgreja,
        nomeJuventude,
        slug,
        logoUrl: logoUrl || null,
        corPrimaria,
        cidade: cidade || undefined,
        bairro: bairro || undefined,
      };
      if (editingId) {
        return apiFetch(`/igrejas/${editingId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }
      return apiFetch('/igrejas', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['core', 'igrejas'] });
      setEditingId(null);
      setNomeIgreja('');
      setNomeJuventude('');
      setSlug('');
      setLogoUrl('');
      setCorPrimaria(DEFAULT_PRIMARY_HEX);
      setCidade('');
      setBairro('');
      setIgrejaLogoNotice(null);
      setError(null);
    },
    onError: (err: Error) => setError(err.message),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/igrejas/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      setListError(null);
      setInativarTarget(null);
      void qc.invalidateQueries({ queryKey: ['core', 'igrejas'] });
    },
    onError: (err: Error) => {
      setInativarTarget(null);
      setListError(err.message || 'Erro ao inativar igreja.');
    },
  });

  const reactivateMut = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/igrejas/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ ativo: true }),
      }),
    onSuccess: () => {
      setListError(null);
      void qc.invalidateQueries({ queryKey: ['core', 'igrejas'] });
    },
    onError: (err: Error) => {
      setListError(err.message || 'Erro ao reativar igreja.');
    },
  });

  if (!isGlobalAdmin) {
    return (
      <div className="rounded-2xl bg-white p-6 border border-slate-200">
        <h2 className="text-lg font-semibold text-slate-900">Acesso Restrito</h2>
        <p className="text-sm text-slate-600 mt-1">
          Apenas o Administrador Global pode gerenciar as igrejas do Presbitério.
        </p>
      </div>
    );
  }

  async function uploadLogoDirect(file: File, target: 'presbiterio' | 'igreja') {
    if (target === 'presbiterio') {
      setPresbMsg(null);
      setUploadingPresbLogo(true);
      try {
        const res = await uploadImagem(file, 'logos');
        setPresbLogoUrl(res.data.url);
        setPresbImgError(false);
      } catch (err) {
        setPresbMsg({
          type: 'error',
          text: err instanceof Error ? err.message : 'Erro ao enviar logo.',
        });
      } finally {
        setUploadingPresbLogo(false);
      }
      return;
    }

    setError(null);
    setUploadingIgrejaLogo(true);
    try {
      const res = await uploadImagem(file, 'logos');
      setLogoUrl(res.data.url);
      setIgrejaLogoNotice('Logo carregada. Clique em Salvar para aplicar na igreja.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao enviar logo.');
    } finally {
      setUploadingIgrejaLogo(false);
    }
  }

  function handlePresbLogoUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    if (file.type === 'image/svg+xml') {
      void uploadLogoDirect(file, 'presbiterio');
      return;
    }
    setPresbMsg(null);
    setCropLogoState({ file, target: 'presbiterio' });
  }

  function handleIgrejaLogoUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    if (file.type === 'image/svg+xml') {
      void uploadLogoDirect(file, 'igreja');
      return;
    }
    setError(null);
    setCropLogoState({ file, target: 'igreja' });
  }

  const colorEval = evaluatePrimaryColorContrast(corPrimaria);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!colorEval.meetsAAButton) {
      setError(
        'A cor primária escolhida não atinge o contraste mínimo WCAG AA (4.5:1). Ajuste a cor antes de salvar.'
      );
      return;
    }
    saveMut.mutate();
  }

  const resolvedPresbLogo = resolveAssetUrl(presbLogoUrl || null);

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-white p-4 sm:p-6 border border-slate-200 space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5 text-primary" />
          <div>
            <h2 className="text-base sm:text-lg font-semibold text-slate-900">
              Identidade do Presbitério
            </h2>
            <p className="text-xs text-slate-500">
              Logo oficial do Ministério de Jovens do Presbitério exibido na Visão Presbitério.
            </p>
          </div>
        </div>

        {presbMsg && (
          <div
            role={presbMsg.type === 'error' ? 'alert' : 'status'}
            className={`rounded-xl border px-3 py-2 text-xs ${
              presbMsg.type === 'error'
                ? 'bg-red-50 border-red-200 text-red-700'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}
          >
            {presbMsg.text}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-4">
          {resolvedPresbLogo && !presbImgError ? (
            <img
              src={resolvedPresbLogo}
              alt="Logo do Sistema Lighthouse"
              onError={() => setPresbImgError(true)}
              className="h-14 w-14 rounded-2xl object-contain bg-white border border-slate-200 p-1 shrink-0"
            />
          ) : (
            <div className="h-14 w-14 rounded-2xl bg-primary text-white flex items-center justify-center shrink-0">
              <ShieldCheck className="h-7 w-7" />
            </div>
          )}

          <div className="flex-1 min-w-[220px] space-y-2">
            <div>
              <label htmlFor="presb-nome-ministerio" className="block text-xs font-medium text-slate-700 mb-1">
                Nome do Ministério do Presbitério
              </label>
              <input
                id="presb-nome-ministerio"
                type="text"
                value={presbNomeMinisterio}
                onChange={(e) => setPresbNomeMinisterio(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
              />
            </div>
            <div>
              <label htmlFor="presb-logo-url" className="block text-xs font-medium text-slate-700 mb-1">
                Link de URL da Logo do Sistema (Lighthouse)
              </label>
              <input
                id="presb-logo-url"
                type="url"
                value={presbLogoUrl}
                onChange={(e) => {
                  setPresbLogoUrl(e.target.value);
                  setPresbImgError(false);
                }}
                placeholder="https://exemplo.com/logo.png ou /uploads/logos/..."
                className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium text-slate-700 cursor-pointer hover:bg-slate-50">
              <Camera className="h-4 w-4" />
              <span>{uploadingPresbLogo ? 'Enviando...' : 'Enviar Logo'}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/svg+xml,image/heic,image/heif,.heic,.heif"
                onChange={(e) => void handlePresbLogoUpload(e)}
                disabled={uploadingPresbLogo}
                className="sr-only"
              />
            </label>
            {presbLogoUrl && (
              <button
                type="button"
                onClick={() => {
                  setPresbLogoUrl('');
                  setPresbImgError(false);
                  savePresbMut.mutate(null);
                }}
                className="min-h-[44px] px-3 rounded-xl border border-red-200 text-xs font-medium text-red-700"
              >
                Remover / Padrão
              </button>
            )}
            <button
              type="button"
              disabled={savePresbMut.isPending}
              onClick={() => savePresbMut.mutate(undefined)}
              className="min-h-[44px] px-4 rounded-xl bg-primary text-white text-sm font-medium disabled:opacity-60"
            >
              {savePresbMut.isPending ? 'Salvando...' : 'Salvar Identidade'}
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="lg:col-span-2 rounded-2xl bg-white p-4 sm:p-6 border border-slate-200 space-y-3">
        <div className="flex items-center gap-2">
          <Building2 className="h-5 w-5 text-primary" />
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Igrejas & Ministérios de Jovens</h2>
            <p className="text-xs text-slate-500">Hierarquia: Igreja → Ministério de Jovens → Grupos</p>
          </div>
        </div>

        {listError && (
          <div role="alert" className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
            {listError}
          </div>
        )}

        {igrejasQuery.isLoading ? (
          <LoadingState label="Carregando igrejas..." compact />
        ) : igrejasQuery.isError ? (
          <ErrorState
            compact
            title="Não foi possível carregar as igrejas."
            error={igrejasQuery.error}
            onRetry={() => void igrejasQuery.refetch()}
          />
        ) : (igrejasQuery.data?.data ?? []).length === 0 ? (
          <EmptyState
            compact
            title="Nenhuma igreja cadastrada."
            description="Use o formulário ao lado para cadastrar a primeira igreja local."
          />
        ) : (
        <div className="divide-y divide-slate-100">
          {(igrejasQuery.data?.data ?? []).map((ig) => {
            const igLogo = resolveAssetUrl(ig.logo_url);
            return (
            <div key={ig.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3 min-w-0">
                {igLogo ? (
                  <img
                    src={igLogo}
                    alt={ig.nome_juventude}
                    className="h-10 w-10 rounded-xl object-cover border border-slate-200 shrink-0"
                  />
                ) : (
                  <div className="h-10 w-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center font-bold text-xs shrink-0">
                    {ig.nome_juventude.slice(0, 3).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 truncate">
                    {ig.nome_igreja}{' '}
                    {!ig.ativo && (
                      <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                        Inativa
                      </span>
                    )}
                  </p>
                  <p className="text-xs text-slate-500 truncate">
                    Ministério: <strong className="text-slate-700">{ig.nome_juventude}</strong> · /{ig.slug}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(ig.id);
                    setNomeIgreja(ig.nome_igreja);
                    setNomeJuventude(ig.nome_juventude);
                    setSlug(ig.slug);
                    setLogoUrl(ig.logo_url ?? '');
                    setCorPrimaria(ig.cor_primaria || '#1E3A8A');
                    setCidade(ig.cidade ?? '');
                    setBairro(ig.bairro ?? '');
                  }}
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100"
                  aria-label="Editar igreja"
                >
                  <Edit2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-expanded={expandedDesignacoesId === ig.id}
                  onClick={() =>
                    setExpandedDesignacoesId((prev) => (prev === ig.id ? null : ig.id))
                  }
                  className="min-h-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Designações
                </button>
                {!ig.ativo ? (
                  <button
                    type="button"
                    disabled={reactivateMut.isPending}
                    onClick={() => reactivateMut.mutate(ig.id)}
                    className="min-h-[44px] inline-flex items-center justify-center rounded-xl border border-emerald-200 px-2.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
                  >
                    Reativar
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setInativarTarget(ig)}
                    className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-rose-600 hover:bg-rose-50"
                    aria-label="Inativar igreja"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
              {expandedDesignacoesId === ig.id && (
                <div className="w-full pt-3 mt-2 border-t border-slate-100">
                  <DesignacoesPanel igrejaId={ig.id} canManage={false} />
                </div>
              )}
            </div>
            );
          })}
        </div>
        )}
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl bg-white p-4 sm:p-5 border border-slate-200 space-y-3 h-fit"
      >
        <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
          <Plus className="h-4 w-4" /> {editingId ? 'Editar Igreja & Ministério' : 'Nova Igreja & Ministério'}
        </h3>

        {error && (
          <div role="alert" className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}

        <div>
          <label htmlFor="igreja-nome" className="block text-xs font-medium text-slate-700 mb-1">Nome da Igreja *</label>
          <input
            id="igreja-nome"
            type="text"
            required
            placeholder="Ex.: Igreja Presbiteriana Renovada..."
            value={nomeIgreja}
            onChange={(e) => setNomeIgreja(e.target.value)}
            className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
          />
        </div>
        <div>
          <label htmlFor="igreja-nome-juventude" className="block text-xs font-medium text-slate-700 mb-1">
            Nome do Ministério / Grupo de Jovens *
          </label>
          <input
            id="igreja-nome-juventude"
            type="text"
            required
            placeholder="Ex.: GAAJ"
            value={nomeJuventude}
            onChange={(e) => setNomeJuventude(e.target.value)}
            className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
          />
        </div>
        <div>
          <span className="block text-xs font-medium text-slate-700 mb-1">Logo do Ministério</span>
          <div className="flex items-center gap-2">
            {resolveAssetUrl(logoUrl || null) && (
              <img
                src={resolveAssetUrl(logoUrl)!}
                alt="Logo"
                className="h-11 w-11 rounded-xl object-cover border border-slate-200"
              />
            )}
            <label className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-700 cursor-pointer hover:bg-slate-50">
              <Camera className="h-4 w-4" />
              <span>{uploadingIgrejaLogo ? 'Enviando...' : 'Upload Logo'}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/svg+xml,image/heic,image/heif,.heic,.heif"
                onChange={(e) => void handleIgrejaLogoUpload(e)}
                disabled={uploadingIgrejaLogo}
                className="sr-only"
              />
            </label>
            {logoUrl && (
              <button
                type="button"
                onClick={() => {
                  setLogoUrl('');
                  setIgrejaLogoNotice('Logo removida. Clique em Salvar para confirmar.');
                }}
                className="min-h-[44px] px-2.5 rounded-xl border border-red-200 text-xs text-red-700"
              >
                Remover
              </button>
            )}
          </div>
          {igrejaLogoNotice && (
            <p role="status" className="mt-1 text-xs font-medium text-amber-700">
              {igrejaLogoNotice}
            </p>
          )}
        </div>
        <div>
          <label htmlFor="igreja-slug" className="sr-only">Slug da Igreja *</label>
          <input
            id="igreja-slug"
            type="text"
            required
            placeholder="Slug (ex: vila-nova)"
            value={slug}
            onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
            className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="igreja-cidade" className="sr-only">Cidade</label>
            <input
              id="igreja-cidade"
              type="text"
              placeholder="Cidade"
              value={cidade}
              onChange={(e) => setCidade(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
            />
          </div>
          <div>
            <label htmlFor="igreja-bairro" className="sr-only">Bairro</label>
            <input
              id="igreja-bairro"
              type="text"
              placeholder="Bairro"
              value={bairro}
              onChange={(e) => setBairro(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
            />
          </div>
        </div>
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="igreja-cor-primaria" className="text-xs font-medium text-slate-700">
              Cor primária:
            </label>
            <input
              id="igreja-cor-primaria"
              type="color"
              value={corPrimaria}
              onChange={(e) => {
                setCorPrimaria(e.target.value);
                setError(null);
              }}
              className="min-h-[44px] h-11 w-14 rounded border border-slate-200 cursor-pointer"
            />
            <span className="text-xs font-mono text-slate-600">{colorEval.hex}</span>
            <span
              className="inline-flex items-center rounded-lg px-2.5 py-1 text-xs font-medium border border-slate-200"
              style={{ backgroundColor: colorEval.hex, color: colorEval.onPrimary }}
            >
              Prévia
            </span>
          </div>
          <p className="text-[11px] text-slate-500">
            Contraste WCAG: {colorEval.contrastWithOnPrimary.toFixed(2)}:1 no botão ·{' '}
            {colorEval.contrastOnWhite.toFixed(2)}:1 no fundo claro
          </p>
          {!colorEval.meetsAAOnWhite && (
            <div
              role="status"
              data-testid="cor-primaria-contrast-warning"
              className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 space-y-2"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" aria-hidden="true" />
                <span>
                  {!colorEval.meetsAAButton
                    ? `Contraste insuficiente (${colorEval.contrastWithOnPrimary.toFixed(2)}:1, mínimo WCAG AA: 4.5:1). Ajuste para um tom mais escuro antes de salvar.`
                    : `Cor clara (${colorEval.contrastOnWhite.toFixed(2)}:1 sobre fundo branco, abaixo de 4.5:1 WCAG AA). Os botões usarão texto escuro (${colorEval.onPrimary}) automaticamente, ou você pode aplicar o tom ajustado.`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setCorPrimaria(colorEval.accessibleTextHex);
                  setError(null);
                }}
                className="min-h-[44px] inline-flex items-center rounded-lg border border-amber-300 bg-white px-2.5 text-xs font-medium text-amber-900 hover:bg-amber-100"
              >
                Ajustar para contraste AA ({colorEval.accessibleTextHex})
              </button>
            </div>
          )}
        </div>

        <div className="flex gap-2">
          {editingId && (
            <button
              type="button"
              onClick={() => {
                setEditingId(null);
                setNomeIgreja('');
                setNomeJuventude('');
                setSlug('');
                setLogoUrl('');
                setCorPrimaria(DEFAULT_PRIMARY_HEX);
                setCidade('');
                setBairro('');
                setIgrejaLogoNotice(null);
                setError(null);
              }}
              className="min-h-[44px] flex-1 rounded-xl border border-slate-200 text-sm"
            >
              Cancelar
            </button>
          )}
          <button
            type="submit"
            disabled={saveMut.isPending}
            className="min-h-[44px] flex-1 rounded-xl bg-primary text-sm font-medium text-white disabled:opacity-60"
          >
            {saveMut.isPending ? 'Salvando...' : 'Salvar'}
          </button>
        </div>
      </form>
      </div>

      <ImageCropModal
        file={cropLogoState?.file ?? null}
        aspect={1}
        cropShape="rect"
        categoria="logos"
        title="Recortar logo"
        onCancel={() => setCropLogoState(null)}
        onConfirm={(croppedFile) => {
          if (cropLogoState) {
            const target = cropLogoState.target;
            setCropLogoState(null);
            void uploadLogoDirect(croppedFile, target);
          }
        }}
      />

      <ConfirmDeleteModal
        open={Boolean(inativarTarget)}
        title="Inativar igreja"
        description={`Tem certeza que deseja inativar a igreja "${inativarTarget?.nome_igreja ?? ''}"? Os usuários vinculados perderão acesso até que ela seja reativada.`}
        confirmLabel="Inativar Igreja"
        requireConfirmationText={inativarTarget?.slug}
        isLoading={deleteMut.isPending}
        onCancel={() => setInativarTarget(null)}
        onConfirm={() => inativarTarget && deleteMut.mutate(inativarTarget.id)}
      />
    </div>
  );
}
