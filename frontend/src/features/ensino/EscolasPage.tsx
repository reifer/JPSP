import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Globe, Pencil, Plus, Trash2 } from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/FeedbackStates';
import { FormField } from '../../components/ui/FormField';
import { ModalDialog } from '../../components/ui/ModalDialog';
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
          <label htmlFor="nova-escola-nome" className="sr-only">
            Nova escola ou trilha
          </label>
          <input
            id="nova-escola-nome"
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            placeholder="Nova escola / trilha"
            className="flex-1 min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
          />
          <Button
            variant="primary"
            disabled={nome.length < 2 || createMut.isPending}
            onClick={() => createMut.mutate()}
          >
            <Plus className="h-4 w-4" aria-hidden="true" /> Criar
          </Button>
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
                  <Badge variant="primary" icon={<Globe className="h-3 w-3" />}>
                    Presbitério
                  </Badge>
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

      <ModalDialog
        open={Boolean(viewItem)}
        onClose={() => setViewItem(null)}
        title={viewItem?.nome ?? 'Detalhes da escola'}
      >
        {viewItem && (
          <div className="space-y-2 text-sm">
            <p><strong>Escopo:</strong> {viewItem.escopo}</p>
            <p><strong>Descrição:</strong> {viewItem.descricao ?? '—'}</p>
            <p><strong>Turmas:</strong> {viewItem.total_turmas}</p>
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
        title="Editar Escola"
        disableEscape={updateMut.isPending}
        closeOnBackdropClick={!updateMut.isPending}
      >
        {editing && (
          <form onSubmit={handleEditSubmit} className="space-y-3">
            <FormField id="escola-edit-nome" label="Nome da escola *">
              <input
                required
                value={editing.nome}
                onChange={(e) => setEditing({ ...editing, nome: e.target.value })}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
            </FormField>
            <FormField id="escola-edit-desc" label="Descrição">
              <textarea
                rows={2}
                value={editing.descricao}
                onChange={(e) => setEditing({ ...editing, descricao: e.target.value })}
                placeholder="Descrição"
                className="w-full rounded-xl border border-slate-300 p-3 text-sm"
              />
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
        title="Excluir escola"
        description={`Deseja excluir a escola "${deleteTarget?.nome ?? ''}"?`}
        isLoading={deleteMut.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMut.mutate(deleteTarget.id)}
      />
    </div>
  );
}
