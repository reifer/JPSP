import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Globe, Pencil, Plus, Trash2 } from 'lucide-react';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/FeedbackStates';
import { useAuth } from '../../contexts/AuthContext';
import { createEscola, deleteEscola, EscolaItem, listEscolas, updateEscola } from './ensinoApi';

export function EscolasPage() {
  const qc = useQueryClient();
  const { contextoAtivo } = useAuth();
  const isGlobal = contextoAtivo?.papel_codigo === 'ADMIN_GLOBAL';
  const canManage = isGlobal || contextoAtivo?.papel_codigo === 'ADMIN_LOCAL';

  const [nome, setNome] = useState('');
  const [viewItem, setViewItem] = useState<EscolaItem | null>(null);
  const [editing, setEditing] = useState<{ id: string; nome: string; descricao: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<EscolaItem | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery({ queryKey: ['ensino', 'escolas'], queryFn: listEscolas });

  const createMut = useMutation({
    mutationFn: () => createEscola({ nome }),
    onSuccess: () => {
      setActionError(null);
      setNome('');
      void qc.invalidateQueries({ queryKey: ['ensino', 'escolas'] });
    },
    onError: (err: Error) => setActionError(err.message || 'Erro ao criar escola.'),
  });

  const updateMut = useMutation({
    mutationFn: () =>
      updateEscola(editing!.id, { nome: editing!.nome, descricao: editing!.descricao || null }),
    onSuccess: () => {
      setActionError(null);
      setEditing(null);
      void qc.invalidateQueries({ queryKey: ['ensino', 'escolas'] });
    },
    onError: (err: Error) => setActionError(err.message || 'Erro ao atualizar escola.'),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteEscola(id),
    onSuccess: () => {
      setActionError(null);
      setDeleteTarget(null);
      void qc.invalidateQueries({ queryKey: ['ensino', 'escolas'] });
    },
    onError: (err: Error) => {
      setDeleteTarget(null);
      setActionError(err.message || 'Erro ao excluir escola.');
    },
  });

  function handleEditSubmit(e: FormEvent) {
    e.preventDefault();
    if (editing) updateMut.mutate();
  }

  return (
    <div className="space-y-4">
      {canManage && (
        <div className="flex gap-2">
          <input
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            placeholder="Nova escola / trilha"
            className="flex-1 min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
          />
          <button
            type="button"
            disabled={nome.length < 2 || createMut.isPending}
            onClick={() => createMut.mutate()}
            className="min-h-[44px] inline-flex items-center gap-1 rounded-xl bg-primary px-4 text-sm font-medium text-white disabled:opacity-50"
          >
            <Plus className="h-4 w-4" /> Criar
          </button>
        </div>
      )}

      {actionError && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {actionError}
        </div>
      )}

      {isLoading ? (
        <LoadingState label="Carregando escolas..." />
      ) : isError ? (
        <ErrorState
          title="Não foi possível carregar as escolas."
          error={error}
          onRetry={() => void refetch()}
        />
      ) : (data?.data ?? []).length === 0 ? (
        <EmptyState
          title="Nenhuma escola cadastrada."
          description="Crie uma escola ou trilha de ensino para organizar suas turmas."
        />
      ) : (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {(data?.data ?? []).map((esc) => {
          const canMutate = canManage && (isGlobal || esc.escopo === 'LOCAL');
          return (
            <div key={esc.id} className="rounded-2xl bg-white p-4 border border-slate-200 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <h3 className="font-semibold text-slate-900">{esc.nome}</h3>
                {esc.escopo === 'PRESBITERIO' && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 text-indigo-700 px-2.5 py-0.5 text-xs font-medium">
                    <Globe className="h-3 w-3" /> Presbitério
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500">{esc.total_turmas} turmas vinculadas</p>
              <div className="pt-2 border-t border-slate-100 flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setViewItem(esc)}
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-slate-700"
                  aria-label={`Visualizar ${esc.nome}`}
                >
                  <Eye className="h-4 w-4" />
                </button>
                {canMutate && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setEditing({ id: esc.id, nome: esc.nome, descricao: esc.descricao ?? '' })
                      }
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-slate-700"
                      aria-label={`Editar ${esc.nome}`}
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(esc)}
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-red-200 text-red-700"
                      aria-label={`Excluir ${esc.nome}`}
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
          <div className="w-full max-w-md rounded-2xl bg-white p-5 space-y-2 text-sm" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-semibold text-slate-900 text-base">{viewItem.nome}</h3>
            <p><strong>Escopo:</strong> {viewItem.escopo}</p>
            <p><strong>Descrição:</strong> {viewItem.descricao ?? '—'}</p>
            <p><strong>Turmas:</strong> {viewItem.total_turmas}</p>
            <div className="flex justify-end pt-2">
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
            <h3 className="font-semibold text-slate-900">Editar Escola</h3>
            <input
              required
              value={editing.nome}
              onChange={(e) => setEditing({ ...editing, nome: e.target.value })}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
            <textarea
              rows={2}
              value={editing.descricao}
              onChange={(e) => setEditing({ ...editing, descricao: e.target.value })}
              placeholder="Descrição"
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
        title="Excluir escola"
        description={`Deseja excluir a escola "${deleteTarget?.nome ?? ''}"?`}
        isLoading={deleteMut.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMut.mutate(deleteTarget.id)}
      />
    </div>
  );
}
