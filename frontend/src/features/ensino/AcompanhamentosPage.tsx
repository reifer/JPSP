import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Pencil, Plus, Trash2 } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/FeedbackStates';
import { FormField } from '../../components/ui/FormField';
import { ModalDialog } from '../../components/ui/ModalDialog';
import { formatEnumLabel, STATUS_ACOMPANHAMENTO_LABELS } from '../../lib/enum-labels';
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
                  {a.celula_nome ?? 'Geral'} • Progresso: {a.progresso_percentual}% •{' '}
                  {formatEnumLabel(STATUS_ACOMPANHAMENTO_LABELS, a.status)}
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

      <ModalDialog
        open={createOpen && canCreate}
        onClose={() => setCreateOpen(false)}
        title="Novo Acompanhamento"
        disableEscape={createMut.isPending}
        closeOnBackdropClick={!createMut.isPending}
      >
        <form onSubmit={handleCreateSubmit} className="space-y-3">
          <FormField id="acomp-create-titulo" label="Título do acompanhamento *">
            <input
              required
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              placeholder="Título do acompanhamento"
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
          </FormField>
          {isLider && celulasLideradasList.length > 0 && (
            <FormField id="acomp-create-grupo" label="Grupo do acompanhamento">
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
            </FormField>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={createMut.isPending}>
              Criar
            </Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(viewItem)}
        onClose={() => setViewItem(null)}
        title={viewItem?.titulo ?? 'Detalhes do acompanhamento'}
      >
        {viewItem && (
          <div className="space-y-2 text-sm">
            <p><strong>Grupo:</strong> {viewItem.celula_nome ?? 'Geral'}</p>
            <p><strong>Progresso:</strong> {viewItem.progresso_percentual}%</p>
            <p><strong>Status:</strong> {formatEnumLabel(STATUS_ACOMPANHAMENTO_LABELS, viewItem.status)}</p>
            <div className="flex justify-end pt-2">
              <Button variant="secondary" onClick={() => setViewItem(null)}>
                Fechar
              </Button>
            </div>
          </div>
        )}
      </ModalDialog>

      <ModalDialog
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title="Editar Acompanhamento"
        disableEscape={updateMut.isPending}
        closeOnBackdropClick={!updateMut.isPending}
      >
        {editing && (
          <form onSubmit={handleEditSubmit} className="space-y-3">
            <FormField id="acomp-edit-titulo" label="Título *">
              <input
                required
                value={editing.titulo}
                onChange={(e) => setEditing({ ...editing, titulo: e.target.value })}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
            </FormField>
            <FormField id="acomp-edit-progresso" label="Progresso (%)">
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
            </FormField>
            <FormField id="acomp-edit-status" label="Status">
              <select
                value={editing.status}
                onChange={(e) =>
                  setEditing({ ...editing, status: e.target.value as AcompanhamentoItem['status'] })
                }
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              >
                <option value="EM_ANDAMENTO">Em andamento</option>
                <option value="CONCLUIDO">Concluído</option>
                <option value="ATRASADO">Atrasado</option>
              </select>
            </FormField>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setEditing(null)}>
                Cancelar
              </Button>
              <Button type="submit" variant="primary" disabled={updateMut.isPending}>
                {updateMut.isPending ? 'Salvando...' : 'Salvar'}
              </Button>
            </div>
          </form>
        )}
      </ModalDialog>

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
