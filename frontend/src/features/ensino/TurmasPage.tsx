import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Eye, Pencil, Plus, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/FeedbackStates';
import { useAuth } from '../../contexts/AuthContext';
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
                  <p className="text-xs text-slate-500">{t.escola_nome} • {t.turno}</p>
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                  {t.status}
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

      {createOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleCreateSubmit} className="w-full max-w-md rounded-2xl bg-white p-5 space-y-3">
            <h3 className="font-semibold text-slate-900">Nova Turma</h3>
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
            <input
              required
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              placeholder="Nome da turma"
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
            <select
              value={turno}
              onChange={(e) => setTurno(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            >
              <option value="MANHA">Manhã</option>
              <option value="TARDE">Tarde</option>
              <option value="NOITE">Noite</option>
            </select>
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

      {editing && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <form onSubmit={handleEditSubmit} className="w-full max-w-md rounded-2xl bg-white p-5 space-y-3">
            <h3 className="font-semibold text-slate-900">Editar Turma</h3>
            <input
              required
              value={editing.nome}
              onChange={(e) => setEditing({ ...editing, nome: e.target.value })}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            />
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
            <select
              aria-label="Status da turma"
              value={editing.status}
              onChange={(e) => setEditing({ ...editing, status: e.target.value as TurmaItem['status'] })}
              className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
            >
              <option value="PREPARANDO">PREPARANDO</option>
              <option value="EM_ANDAMENTO">EM_ANDAMENTO</option>
              <option value="PAUSADA">PAUSADA</option>
              <option value="FINALIZADA">FINALIZADA</option>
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
        title="Excluir turma"
        description={`Deseja excluir a turma "${deleteTarget?.nome ?? ''}"?`}
        isLoading={deleteMut.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMut.mutate(deleteTarget.id)}
      />
    </div>
  );
}
