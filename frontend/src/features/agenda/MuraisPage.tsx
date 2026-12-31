import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Globe, Pencil, Trash2 } from 'lucide-react';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/FeedbackStates';
import { useAuth } from '../../contexts/AuthContext';
import { resolveAssetUrl } from '../../lib/api-client';
import { createMural, deleteMural, listMurais, MuralItem, updateMural } from './agendaApi';

export function MuraisPage() {
  const qc = useQueryClient();
  const { contextoAtivo } = useAuth();
  const isGlobal = contextoAtivo?.papel_codigo === 'ADMIN_GLOBAL';
  const canManage = isGlobal || contextoAtivo?.papel_codigo === 'ADMIN_LOCAL';

  const [titulo, setTitulo] = useState('');
  const [texto, setTexto] = useState('');
  const [viewItem, setViewItem] = useState<MuralItem | null>(null);
  const [editing, setEditing] = useState<{ id: string; titulo: string; conteudo_texto: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<MuralItem | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery({ queryKey: ['agenda', 'murais'], queryFn: listMurais });

  const mut = useMutation({
    mutationFn: () =>
      createMural({
        tipo_item: 'TEXTO',
        titulo,
        conteudo_texto: texto,
      }),
    onSuccess: () => {
      setActionError(null);
      setTitulo('');
      setTexto('');
      void qc.invalidateQueries({ queryKey: ['agenda', 'murais'] });
    },
    onError: (err: Error) => setActionError(err.message || 'Erro ao publicar aviso.'),
  });

  const updateMut = useMutation({
    mutationFn: () =>
      updateMural(editing!.id, {
        titulo: editing!.titulo || null,
        conteudo_texto: editing!.conteudo_texto,
      }),
    onSuccess: () => {
      setActionError(null);
      setEditing(null);
      void qc.invalidateQueries({ queryKey: ['agenda', 'murais'] });
    },
    onError: (err: Error) => setActionError(err.message || 'Erro ao atualizar aviso.'),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteMural(id),
    onSuccess: () => {
      setActionError(null);
      setDeleteTarget(null);
      void qc.invalidateQueries({ queryKey: ['agenda', 'murais'] });
    },
    onError: (err: Error) => {
      setDeleteTarget(null);
      setActionError(err.message || 'Erro ao excluir aviso.');
    },
  });

  function handleEditSubmit(e: FormEvent) {
    e.preventDefault();
    if (editing) updateMut.mutate();
  }

  return (
    <div className="space-y-4">
      {canManage && (
        <div className="rounded-2xl bg-white p-4 border border-slate-200 space-y-2">
          <input
            value={titulo}
            onChange={(e) => setTitulo(e.target.value)}
            placeholder="Título do aviso"
            className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
          <textarea
            rows={2}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Conteúdo do aviso..."
            className="w-full rounded-xl border border-slate-300 p-3 text-sm"
          />
          <button
            type="button"
            disabled={!texto.trim() || mut.isPending}
            onClick={() => mut.mutate()}
            className="min-h-[44px] px-4 rounded-xl bg-primary text-white text-sm font-medium disabled:opacity-50"
          >
            Publicar Aviso
          </button>
        </div>
      )}

      {actionError && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {actionError}
        </div>
      )}

      {isLoading ? (
        <LoadingState label="Carregando mural de avisos..." />
      ) : isError ? (
        <ErrorState
          title="Não foi possível carregar o mural de avisos."
          error={error}
          onRetry={() => void refetch()}
        />
      ) : (data?.data ?? []).length === 0 ? (
        <EmptyState
          title="Nenhum aviso publicado."
          description="Os avisos locais e do presbitério aparecerão aqui."
        />
      ) : (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {(data?.data ?? []).map((m) => {
          const canMutateItem = canManage && (isGlobal || m.escopo === 'LOCAL');
          return (
            <div key={m.id} className="rounded-2xl bg-white p-4 border border-slate-200 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <h3 className="font-semibold text-slate-900">{m.titulo ?? 'Aviso'}</h3>
                {m.escopo === 'PRESBITERIO' && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 text-indigo-700 px-2 py-0.5 text-xs font-medium">
                    <Globe className="h-3 w-3" /> Presbitério
                  </span>
                )}
              </div>
              {m.conteudo_texto && <p className="text-sm text-slate-700">{m.conteudo_texto}</p>}
              {m.imagem_url && (
                <img
                  src={resolveAssetUrl(m.imagem_url) ?? m.imagem_url}
                  alt={m.titulo ?? 'Aviso'}
                  className="rounded-xl mt-2"
                />
              )}
              <div className="pt-2 border-t border-slate-100 flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setViewItem(m)}
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-slate-700"
                  aria-label="Visualizar aviso"
                >
                  <Eye className="h-4 w-4" />
                </button>
                {canMutateItem && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setEditing({
                          id: m.id,
                          titulo: m.titulo ?? '',
                          conteudo_texto: m.conteudo_texto ?? '',
                        })
                      }
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-slate-700"
                      aria-label="Editar aviso"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(m)}
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-red-200 text-red-700"
                      aria-label="Excluir aviso"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
      )}

      {viewItem && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4" onClick={() => setViewItem(null)}>
          <div className="w-full max-w-md rounded-2xl bg-white p-5 space-y-3 text-sm" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-semibold text-slate-900 text-base">{viewItem.titulo ?? 'Aviso'}</h3>
            {viewItem.conteudo_texto && <p className="text-slate-700">{viewItem.conteudo_texto}</p>}
            {viewItem.imagem_url && (
              <img
                src={resolveAssetUrl(viewItem.imagem_url) ?? viewItem.imagem_url}
                alt={viewItem.titulo ?? 'Aviso'}
                className="rounded-xl max-h-80 object-contain"
              />
            )}
            <div className="flex justify-end">
              <button type="button" onClick={() => setViewItem(null)} className="min-h-[44px] px-4 rounded-xl border border-slate-300">
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleEditSubmit} className="w-full max-w-md rounded-2xl bg-white p-5 space-y-3">
            <h3 className="font-semibold text-slate-900">Editar Aviso</h3>
            <input
              value={editing.titulo}
              onChange={(e) => setEditing({ ...editing, titulo: e.target.value })}
              placeholder="Título"
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
            <textarea
              required
              rows={3}
              value={editing.conteudo_texto}
              onChange={(e) => setEditing({ ...editing, conteudo_texto: e.target.value })}
              className="w-full rounded-xl border border-slate-300 p-3 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setEditing(null)} className="min-h-[44px] px-4 rounded-xl border border-slate-300 text-sm">
                Cancelar
              </button>
              <button type="submit" disabled={updateMut.isPending} className="min-h-[44px] px-4 rounded-xl bg-primary text-white text-sm font-medium disabled:opacity-60">
                {updateMut.isPending ? 'Salvando...' : 'Salvar'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Excluir aviso"
        description={`Deseja excluir o aviso "${deleteTarget?.titulo ?? 'Aviso'}"?`}
        isLoading={deleteMut.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMut.mutate(deleteTarget.id)}
      />
    </div>
  );
}
