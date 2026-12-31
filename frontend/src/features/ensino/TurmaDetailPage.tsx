import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/FeedbackStates';
import {
  formatEnumLabel,
  PAPEL_TURMA_LABELS,
  STATUS_MATRICULA_LABELS,
  STATUS_TURMA_LABELS,
  TURNO_LABELS,
} from '../../lib/enum-labels';
import { isAdminRole, useOptionalAuth } from '../../lib/rbac';
import { listPessoas } from '../pessoas/pessoasApi';
import {
  createMatricula,
  deleteMatricula,
  getTurma,
  listMatriculas,
  MatriculaItem,
  updateMatricula,
} from './ensinoApi';

export function TurmaDetailPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const auth = useOptionalAuth();
  const papelUsuario = auth ? (auth.contextoAtivo?.papel_codigo ?? 'MEMBRO') : 'ADMIN_LOCAL';
  const canManageMatriculas = isAdminRole(papelUsuario);
  const [pessoaId, setPessoaId] = useState('');
  const [papel, setPapel] = useState<'ALUNO' | 'PROFESSOR'>('ALUNO');
  const [deleteTarget, setDeleteTarget] = useState<MatriculaItem | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const turmaQuery = useQuery({
    queryKey: ['ensino', 'turma', id],
    queryFn: () => getTurma(id!),
    enabled: Boolean(id),
  });
  const matQuery = useQuery({
    queryKey: ['ensino', 'matriculas', id],
    queryFn: () => listMatriculas(id!),
    enabled: Boolean(id),
  });
  const { data: pessoasData } = useQuery({
    queryKey: ['pessoas', 'ensino-select'],
    queryFn: () => listPessoas({ status: 'ATIVO', perPage: 50 }),
    enabled: canManageMatriculas && Boolean(id),
  });

  const addMut = useMutation({
    mutationFn: () => createMatricula(id!, { pessoa_id: pessoaId, papel }),
    onSuccess: () => {
      setActionError(null);
      setPessoaId('');
      void qc.invalidateQueries({ queryKey: ['ensino', 'matriculas', id] });
    },
    onError: (err: Error) => setActionError(err.message || 'Erro ao matricular participante.'),
  });

  const updateMut = useMutation({
    mutationFn: ({ pessoa_id, status_matricula }: { pessoa_id: string; status_matricula: string }) =>
      updateMatricula(id!, pessoa_id, { status_matricula }),
    onSuccess: () => {
      setActionError(null);
      void qc.invalidateQueries({ queryKey: ['ensino', 'matriculas', id] });
    },
    onError: (err: Error) => setActionError(err.message || 'Erro ao atualizar matrícula.'),
  });

  const deleteMut = useMutation({
    mutationFn: (pessoa_id: string) => deleteMatricula(id!, pessoa_id),
    onSuccess: () => {
      setActionError(null);
      setDeleteTarget(null);
      void qc.invalidateQueries({ queryKey: ['ensino', 'matriculas', id] });
    },
    onError: (err: Error) => {
      setDeleteTarget(null);
      setActionError(err.message || 'Erro ao remover matrícula.');
    },
  });

  if (turmaQuery.isLoading) return <LoadingState label="Carregando turma..." />;
  if (turmaQuery.isError) {
    return (
      <ErrorState
        title="Não foi possível carregar a turma."
        error={turmaQuery.error}
        onRetry={() => void turmaQuery.refetch()}
      />
    );
  }
  const turma = turmaQuery.data?.data;
  if (!turma) return <EmptyState title="Turma não encontrada." />;
  const matData = matQuery.data;

  return (
    <div className="space-y-4">
      <nav aria-label="Breadcrumb" className="text-xs text-slate-500 flex items-center gap-1.5">
        <Link to="/ensino" className="hover:text-primary font-medium">
          Ensino
        </Link>
        <span>/</span>
        <Link to="/ensino/turmas" className="hover:text-primary font-medium">
          Turmas
        </Link>
        <span>/</span>
        <span className="text-slate-700 font-medium">Detalhes</span>
      </nav>
      <div className="rounded-2xl bg-white p-5 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{turma.nome}</h2>
          <p className="text-xs text-slate-500">
            {turma.escola_nome} • {formatEnumLabel(TURNO_LABELS, turma.turno)} •{' '}
            {formatEnumLabel(STATUS_TURMA_LABELS, turma.status)}
          </p>
        </div>
        <Link
          to="/ensino/turmas"
          className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 text-sm font-medium text-slate-700"
        >
          <ArrowLeft className="h-4 w-4" /> Voltar
        </Link>
      </div>

      {canManageMatriculas && turma.status !== 'FINALIZADA' && (
        <div className="rounded-2xl bg-white p-4 border border-slate-200 flex flex-wrap gap-2">
          <select
            aria-label="Selecionar pessoa para matricular"
            value={pessoaId}
            onChange={(e) => setPessoaId(e.target.value)}
            className="flex-1 min-w-[200px] min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          >
            <option value="">Selecionar pessoa para matricular...</option>
            {(pessoasData?.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>{p.nome_completo}</option>
            ))}
          </select>
          <select
            aria-label="Papel na turma"
            value={papel}
            onChange={(e) => setPapel(e.target.value as 'ALUNO' | 'PROFESSOR')}
            className="min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          >
            <option value="ALUNO">Aluno(a)</option>
            <option value="PROFESSOR">Professor(a)</option>
          </select>
          <button
            type="button"
            disabled={!pessoaId || addMut.isPending}
            onClick={() => addMut.mutate()}
            className="min-h-[44px] inline-flex items-center gap-1 rounded-xl bg-primary px-4 text-sm font-medium text-white disabled:opacity-50"
          >
            <Plus className="h-4 w-4" /> Matricular
          </button>
        </div>
      )}

      {actionError && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {actionError}
        </div>
      )}

      {matQuery.isLoading ? (
        <LoadingState label="Carregando matrículas..." compact />
      ) : matQuery.isError ? (
        <ErrorState
          compact
          title="Não foi possível carregar as matrículas."
          error={matQuery.error}
          onRetry={() => void matQuery.refetch()}
        />
      ) : (matData?.data ?? []).length === 0 ? (
        <EmptyState compact title="Nenhum participante matriculado nesta turma." />
      ) : (
      <div className="rounded-2xl bg-white border border-slate-200 divide-y divide-slate-100">
        {(matData?.data ?? []).map((m) => (
          <div key={m.pessoa_id} className="p-4 flex flex-wrap items-center justify-between gap-2 text-sm">
            <div>
              <p className="font-medium text-slate-900">{m.nome_completo}</p>
              <p className="text-xs text-slate-500">
                {m.igreja_nome} • {formatEnumLabel(PAPEL_TURMA_LABELS, m.papel)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {canManageMatriculas ? (
                <>
                  <select
                    aria-label={`Status da matrícula de ${m.nome_completo}`}
                    value={m.status_matricula}
                    onChange={(e) =>
                      updateMut.mutate({ pessoa_id: m.pessoa_id, status_matricula: e.target.value })
                    }
                    className="min-h-[44px] rounded-xl border border-slate-300 px-2.5 text-xs"
                  >
                    <option value="ATIVO">Ativo</option>
                    <option value="CONCLUIDO">Concluído</option>
                    <option value="EVADIDO">Evadido</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(m)}
                    className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-red-200 text-red-700"
                    aria-label={`Remover matrícula de ${m.nome_completo}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </>
              ) : (
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                  {formatEnumLabel(STATUS_MATRICULA_LABELS, m.status_matricula)}
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
      )}

      <ConfirmDeleteModal
        open={Boolean(deleteTarget)}
        title="Remover matrícula"
        description={`Remover "${deleteTarget?.nome_completo ?? ''}" desta turma?`}
        confirmLabel="Remover"
        isLoading={deleteMut.isPending}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && deleteMut.mutate(deleteTarget.pessoa_id)}
      />
    </div>
  );
}
