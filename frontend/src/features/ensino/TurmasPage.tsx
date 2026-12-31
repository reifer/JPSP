import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Pencil, Plus, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '../../components/ui/Button';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/FeedbackStates';
import { FormField } from '../../components/ui/FormField';
import { ModalDialog } from '../../components/ui/ModalDialog';
import { useAuth } from '../../contexts/AuthContext';
import { formatEnumLabel, STATUS_TURMA_LABELS, TURNO_LABELS } from '../../lib/enum-labels';
import {
  createTurma,
  deleteTurma,
  listEscolas,
  listTurmas,
  TurmaItem,
  updateTurma,
} from './ensinoApi';

export function TurmasPage() {
  const qc = useQueryClient();
  const { contextoAtivo } = useAuth();
  const isGlobal = contextoAtivo?.papel_codigo === 'ADMIN_GLOBAL';
  const canManage = isGlobal || contextoAtivo?.papel_codigo === 'ADMIN_LOCAL';

  const [createOpen, setCreateOpen] = useState(false);
  const [escolaId, setEscolaId] = useState('');
  const [nome, setNome] = useState('');
  const [turno, setTurno] = useState('NOITE');
  const [editing, setEditing] = useState<{
    id: string;
    nome: string;
    turno: string;
    status: TurmaItem['status'];
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TurmaItem | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery({ queryKey: ['ensino', 'turmas'], queryFn: listTurmas });
  const { data: escolasData } = useQuery({
    queryKey: ['ensino', 'escolas'],
    queryFn: listEscolas,
    enabled: canManage,
  });

  const createMut = useMutation({
    mutationFn: () => createTurma({ escola_id: escolaId, nome, turno, status: 'EM_ANDAMENTO' }),
    onSuccess: () => {
      setActionError(null);
      setCreateOpen(false);
      setNome('');
      void qc.invalidateQueries({ queryKey: ['ensino', 'turmas'] });
    },
    onError: (err: Error) => setActionError(err.message || 'Erro ao criar turma.'),
  });

  const updateMut = useMutation({
    mutationFn: () =>
      updateTurma(editing!.id, {
        nome: editing!.nome,
        turno: editing!.turno,
        status: editing!.status,
      }),
    onSuccess: () => {
      setActionError(null);
      setEditing(null);
      void qc.invalidateQueries({ queryKey: ['ensino', 'turmas'] });
    },
    onError: (err: Error) => setActionError(err.message || 'Erro ao atualizar turma.'),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteTurma(id),
    onSuccess: () => {
      setActionError(null);
      setDeleteTarget(null);
      void qc.invalidateQueries({ queryKey: ['ensino', 'turmas'] });
    },
    onError: (err: Error) => {
      setDeleteTarget(null);
      setActionError(err.message || 'Erro ao excluir turma.');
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

  return (
    <div className="space-y-4">
      {canManage && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => {
              setEscolaId('');
              setNome('');
              setTurno('NOITE');
              setCreateOpen(true);
            }}
            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-medium text-white"
          >
            <Plus className="h-4 w-4" /> Nova Turma
          </button>
        </div>
      )}

      {actionError && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {actionError}
        </div>
      )}

      {isLoading ? (
        <LoadingState label="Carregando turmas..." />
      ) : isError ? (
        <ErrorState
          title="Não foi possível carregar as turmas."
          error={error}
          onRetry={() => void refetch()}
        />
      ) : (data?.data ?? []).length === 0 ? (
        <EmptyState
          title="Nenhuma turma cadastrada."
          description="Crie uma turma vinculada a uma escola para gerenciar matrículas."
        />
      ) : (
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {(data?.data ?? []).map((t) => {
          const canMutate = canManage && (isGlobal || t.escopo === 'LOCAL');
          return (
            <div key={t.id} className="rounded-2xl bg-white p-4 border border-slate-200 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold text-slate-900">{t.nome}</h3>
                  <p className="text-xs text-slate-500">
                    {t.escola_nome} • {formatEnumLabel(TURNO_LABELS, t.turno)}
                  </p>
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                  {formatEnumLabel(STATUS_TURMA_LABELS, t.status)}
                </span>
              </div>
              <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                <p className="text-xs text-primary font-medium">{t.total_matriculas} matriculados</p>
                <div className="flex gap-1.5">
                  <Link
                    to={`/ensino/turmas/${t.id}`}
                    className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-slate-700"
                    aria-label={`Visualizar ${t.nome}`}
                  >
                    <Eye className="h-4 w-4" />
                  </Link>
                  {canMutate && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setEditing({ id: t.id, nome: t.nome, turno: t.turno, status: t.status })
                        }
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-slate-700"
                        aria-label={`Editar ${t.nome}`}
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(t)}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-red-200 text-red-700"
                        aria-label={`Excluir ${t.nome}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      )}

      <ModalDialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Nova Turma"
        disableEscape={createMut.isPending}
        closeOnBackdropClick={!createMut.isPending}
      >
        <form onSubmit={handleCreateSubmit} className="space-y-3">
          <FormField id="turma-create-escola" label="Escola *">
            <select
              required
              value={escolaId}
              onChange={(e) => setEscolaId(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            >
              <option value="">Selecione a escola...</option>
              {(escolasData?.data ?? []).map((esc) => (
                <option key={esc.id} value={esc.id}>{esc.nome}</option>
              ))}
            </select>
          </FormField>
          <FormField id="turma-create-nome" label="Nome da turma *">
            <input
              required
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              placeholder="Nome da turma"
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
          </FormField>
          <FormField id="turma-create-turno" label="Turno">
            <select
              value={turno}
              onChange={(e) => setTurno(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            >
              <option value="MANHA">Manhã</option>
              <option value="TARDE">Tarde</option>
              <option value="NOITE">Noite</option>
            </select>
          </FormField>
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
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title="Editar Turma"
        disableEscape={updateMut.isPending}
        closeOnBackdropClick={!updateMut.isPending}
      >
        {editing && (
          <form onSubmit={handleEditSubmit} className="space-y-3">
            <FormField id="turma-edit-nome" label="Nome da turma *">
              <input
                required
                value={editing.nome}
                onChange={(e) => setEditing({ ...editing, nome: e.target.value })}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              />
            </FormField>
            <FormField id="turma-edit-turno" label="Turno da turma">
              <select
                aria-label="Turno da turma"
                value={editing.turno}
                onChange={(e) => setEditing({ ...editing, turno: e.target.value })}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              >
                <option value="MANHA">Manhã</option>
                <option value="TARDE">Tarde</option>
                <option value="NOITE">Noite</option>
              </select>
            </FormField>
            <FormField id="turma-edit-status" label="Status da turma">
              <select
                aria-label="Status da turma"
                value={editing.status}
                onChange={(e) => setEditing({ ...editing, status: e.target.value as TurmaItem['status'] })}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
              >
                <option value="PREPARANDO">Em preparação</option>
                <option value="EM_ANDAMENTO">Em andamento</option>
                <option value="PAUSADA">Pausada</option>
                <option value="FINALIZADA">Finalizada</option>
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
        title="Excluir turma"
        description={`Deseja excluir a turma "${deleteTarget?.nome ?? ''}"?`}
        isLoading={deleteMut.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMut.mutate(deleteTarget.id)}
      />
    </div>
  );
}
