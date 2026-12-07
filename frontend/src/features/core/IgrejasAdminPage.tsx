import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, Edit2, Plus, Trash2 } from 'lucide-react';
import { FormEvent, useState } from 'react';
import { useAuth } from '../../contexts/AuthContext';
import { apiFetch } from '../../lib/api-client';
import { IgrejaResumo } from '../../types/auth';

export function IgrejasAdminPage() {
  const { contextoAtivo } = useAuth();
  const qc = useQueryClient();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [nomeIgreja, setNomeIgreja] = useState('');
  const [nomeJuventude, setNomeJuventude] = useState('');
  const [slug, setSlug] = useState('');
  const [corPrimaria, setCorPrimaria] = useState('#1E3A8A');
  const [cidade, setCidade] = useState('');
  const [bairro, setBairro] = useState('');
  const [error, setError] = useState<string | null>(null);

  const isGlobalAdmin = contextoAtivo?.papel_codigo === 'ADMIN_GLOBAL';

  const igrejasQuery = useQuery({
    queryKey: ['core', 'igrejas', 'all'],
    queryFn: () => apiFetch<{ data: IgrejaResumo[] }>('/igrejas'),
    enabled: isGlobalAdmin,
  });

  const saveMut = useMutation({
    mutationFn: () => {
      const payload = {
        nomeIgreja,
        nomeJuventude,
        slug,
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
      setCidade('');
      setBairro('');
      setError(null);
    },
    onError: (err: Error) => setError(err.message),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/igrejas/${id}`, { method: 'DELETE' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['core', 'igrejas'] }),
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

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    saveMut.mutate();
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="lg:col-span-2 rounded-2xl bg-white p-4 sm:p-6 border border-slate-200 space-y-3">
        <div className="flex items-center gap-2">
          <Building2 className="h-5 w-5 text-primary" />
          <h2 className="text-lg font-semibold text-slate-900">Igrejas do Presbitério</h2>
        </div>

        <div className="divide-y divide-slate-100">
          {(igrejasQuery.data?.data ?? []).map((ig) => (
            <div key={ig.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  {ig.nome_igreja}{' '}
                  {!ig.ativo && (
                    <span className="ml-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                      Inativa
                    </span>
                  )}
                </p>
                <p className="text-xs text-slate-500">
                  {ig.nome_juventude} · /{ig.slug}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(ig.id);
                    setNomeIgreja(ig.nome_igreja);
                    setNomeJuventude(ig.nome_juventude);
                    setSlug(ig.slug);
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
                  onClick={() => deleteMut.mutate(ig.id)}
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-rose-600 hover:bg-rose-50"
                  aria-label="Inativar igreja"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl bg-white p-4 sm:p-5 border border-slate-200 space-y-3 h-fit"
      >
        <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
          <Plus className="h-4 w-4" /> {editingId ? 'Editar Igreja' : 'Nova Igreja'}
        </h3>

        {error && (
          <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}

        <input
          type="text"
          required
          placeholder="Nome da Igreja"
          value={nomeIgreja}
          onChange={(e) => setNomeIgreja(e.target.value)}
          className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
        />
        <input
          type="text"
          required
          placeholder="Nome da Juventude"
          value={nomeJuventude}
          onChange={(e) => setNomeJuventude(e.target.value)}
          className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
        />
        <input
          type="text"
          required
          placeholder="Slug (ex: vila-nova)"
          value={slug}
          onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
          className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
        />
        <div className="grid grid-cols-2 gap-2">
          <input
            type="text"
            placeholder="Cidade"
            value={cidade}
            onChange={(e) => setCidade(e.target.value)}
            className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
          />
          <input
            type="text"
            placeholder="Bairro"
            value={bairro}
            onChange={(e) => setBairro(e.target.value)}
            className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
          />
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs text-slate-600">Cor primária:</label>
          <input
            type="color"
            value={corPrimaria}
            onChange={(e) => setCorPrimaria(e.target.value)}
            className="h-10 w-14 rounded border border-slate-200"
          />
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
  );
}
