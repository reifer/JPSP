import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Pencil, Plus, Trash2 } from 'lucide-react';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/FeedbackStates';
import { getLedCelulaIds, isAdminRole, useOptionalAuth } from '../../lib/rbac';
import {
  AcompanhamentoItem,
  createAcompanhamento,
  deleteAcompanhamento,
  listAcompanhamentos,
  updateAcompanhamento,
} from './ensinoApi';

export function AcompanhamentosPage() {
  const qc = useQueryClient();
  const auth = useOptionalAuth();
  const papel = auth ? (auth.contextoAtivo?.papel_codigo ?? 'MEMBRO') : 'ADMIN_LOCAL';
  const isAdmin = isAdminRole(papel);
  const isLider = papel === 'LIDER_CELULA';
  const ledIds = getLedCelulaIds(auth?.celulasLideradas, auth?.contextoAtivo?.celula_id);
  const celulasLideradasList = auth?.celulasLideradas ?? [];
  const defaultCelulaId =
    auth?.contextoAtivo?.celula_id ?? celulasLideradasList[0]?.id ?? '';
  const canCreate = isAdmin || isLider;

  const [createOpen, setCreateOpen] = useState(false);
  const [titulo, setTitulo] = useState('');
  const [celulaId, setCelulaId] = useState(defaultCelulaId);
  const [viewItem, setViewItem] = useState<AcompanhamentoItem | null>(null);
  const [editing, setEditing] = useState<{
    id: string;
    titulo: string;
    progresso_percentual: number;
    status: AcompanhamentoItem['status'];
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AcompanhamentoItem | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['ensino', 'acompanhamentos'],
    queryFn: listAcompanhamentos,
  });

  const createMut = useMutation({
    mutationFn: () =>
      createAcompanhamento({
        titulo,
        progresso_percentual: 0,
        status: 'EM_ANDAMENTO',
        ...(isLider && (celulaId || defaultCelulaId)
          ? { celula_id: celulaId || defaultCelulaId }
          : {}),
      }),
    onSuccess: () => {
      setActionError(null);
      setCreateOpen(false);
      setTitulo('');
      void qc.invalidateQueries({ queryKey: ['ensino', 'acompanhamentos'] });
    },
    onError: (err: Error) => setActionError(err.message || 'Erro ao criar acompanhamento.'),
  });

  const updateMut = useMutation({
    mutationFn: () =>
      updateAcompanhamento(editing!.id, {
        titulo: editing!.titulo,
        progresso_percentual: editing!.progresso_percentual,
        status: editing!.status,
      }),
    onSuccess: () => {
      setActionError(null);
      setEditing(null);
      void qc.invalidateQueries({ queryKey: ['ensino', 'acompanhamentos'] });
    },
    onError: (err: Error) => setActionError(err.message || 'Erro ao atualizar acompanhamento.'),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteAcompanhamento(id),
    onSuccess: () => {
      setActionError(null);
      setDeleteTarget(null);
      void qc.invalidateQueries({ queryKey: ['ensino', 'acompanhamentos'] });
    },
    onError: (err: Error) => {
      setDeleteTarget(null);
      setActionError(err.message || 'Erro ao excluir acompanhamento.');
    },
  });

  function handleCreateSubmit(e: FormEvent) {
    e.preventDefault();
    createMut.mutate();
  }

  function handleEditSubmit(e: FormEvent) {
    e.preventDefault();
    if (editing) updateMut.mutate();
  }

  function canEditItem(item: AcompanhamentoItem): boolean {
    if (isAdmin) return true;
    if (!isLider) return false;
    if (!item.celula_id) return false;
    return ledIds.size === 0 ? false : ledIds.has(item.celula_id);
  }

  return (
    <div className="space-y-3">
      {canCreate && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => {
              setCelulaId(defaultCelulaId);
              setCreateOpen(true);
            }}
            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-medium text-white"
          >
            <Plus className="h-4 w-4" /> Novo Acompanhamento
          </button>
        </div>
      )}

      {actionError && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {actionError}
        </div>
      )}

      {isLoading ? (
        <LoadingState label="Carregando acompanhamentos..." />
      ) : isError ? (
        <ErrorState
          title="Não foi possível carregar os acompanhamentos."
          error={error}
          onRetry={() => void refetch()}
        />
      ) : (data?.data ?? []).length === 0 ? (
        <EmptyState
          title="Nenhum acompanhamento encontrado."
          description="Os acompanhamentos de discipulado e progresso aparecerão aqui."
        />
      ) : (
        (data?.data ?? []).map((a) => {
          const allowEdit = canEditItem(a);
          return (
          <div key={a.id} className="rounded-2xl bg-white p-4 border border-slate-200 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-semibold text-slate-900">{a.titulo}</h3>
                <p className="text-xs text-slate-500">
                  {a.celula_nome ?? 'Geral'} • Progresso: {a.progresso_percentual}% • {a.status}
                </p>
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setViewItem(a)}
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-slate-700"
                  aria-label={`Visualizar ${a.titulo}`}
                >
                  <Eye className="h-4 w-4" />
                </button>
                {allowEdit && (
                  <button
                    type="button"
                    onClick={() =>
                      setEditing({
                        id: a.id,
                        titulo: a.titulo,
                        progresso_percentual: Number(a.progresso_percentual ?? 0),
                        status: a.status,
                      })
                    }
                    className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-slate-700"
                    aria-label={`Editar ${a.titulo}`}
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                )}
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(a)}
                    className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-red-200 text-red-700"
                    aria-label={`Excluir ${a.titulo}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
            <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
              <div
                className="bg-primary h-full"
                style={{ width: `${Math.min(100, Number(a.progresso_percentual))}%` }}
              />
            </div>
          </div>
          );
        })
      )}

      {createOpen && canCreate && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleCreateSubmit} className="w-full max-w-md rounded-2xl bg-white p-5 space-y-3">
            <h3 className="font-semibold text-slate-900">Novo Acompanhamento</h3>
            <input
              required
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              placeholder="Título do acompanhamento"
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
            {isLider && celulasLideradasList.length > 0 && (
              <select
                aria-label="Grupo do acompanhamento"
                value={celulaId}
                onChange={(e) => setCelulaId(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm bg-white"
              >
                {celulasLideradasList.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nome}
                  </option>
                ))}
              </select>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCreateOpen(false)} className="min-h-[44px] px-4 rounded-xl border border-slate-300 text-sm">
                Cancelar
              </button>
              <button type="submit" disabled={createMut.isPending} className="min-h-[44px] px-4 rounded-xl bg-primary text-white text-sm font-medium">
                Criar
              </button>
            </div>
          </form>
        </div>
      )}

      {viewItem && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4" onClick={() => setViewItem(null)}>
          <div className="w-full max-w-md rounded-2xl bg-white p-5 space-y-2 text-sm" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-semibold text-slate-900 text-base">{viewItem.titulo}</h3>
            <p><strong>Grupo:</strong> {viewItem.celula_nome ?? 'Geral'}</p>
            <p><strong>Progresso:</strong> {viewItem.progresso_percentual}%</p>
            <p><strong>Status:</strong> {viewItem.status}</p>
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
            <h3 className="font-semibold text-slate-900">Editar Acompanhamento</h3>
            <input
              required
              value={editing.titulo}
              onChange={(e) => setEditing({ ...editing, titulo: e.target.value })}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
            <input
              type="number"
              min={0}
              max={100}
              value={editing.progresso_percentual}
              onChange={(e) =>
                setEditing({ ...editing, progresso_percentual: Number(e.target.value) })
              }
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
            <select
              value={editing.status}
              onChange={(e) =>
                setEditing({ ...editing, status: e.target.value as AcompanhamentoItem['status'] })
              }
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            >
              <option value="EM_ANDAMENTO">EM_ANDAMENTO</option>
              <option value="CONCLUIDO">CONCLUIDO</option>
              <option value="ATRASADO">ATRASADO</option>
            </select>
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
        title="Excluir acompanhamento"
        description={`Deseja excluir "${deleteTarget?.titulo ?? ''}"?`}
        isLoading={deleteMut.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMut.mutate(deleteTarget.id)}
      />
    </div>
  );
}
