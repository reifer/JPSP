import { FormEvent, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck, Trash2 } from 'lucide-react';
import { ConfirmDeleteModal } from '../../components/ui/ConfirmDeleteModal';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/FeedbackStates';
import { useAuth } from '../../contexts/AuthContext';
import { apiFetch } from '../../lib/api-client';
import { DesignacaoTipo } from '../../types/auth';
import { listPessoas } from '../pessoas/pessoasApi';

interface DesignacaoRow {
  id: string;
  igreja_id: string;
  pessoa_id: string;
  tipo_designacao: DesignacaoTipo;
  ativo: boolean;
  atribuido_em: string;
  nome_completo: string;
  email: string | null;
}

export function DesignacoesPanel({
  igrejaId,
  canManage,
}: {
  igrejaId: string;
  canManage: boolean;
}) {
  const qc = useQueryClient();
  const { refreshSession } = useAuth();
  const [pessoaId, setPessoaId] = useState('');
  const [tipo, setTipo] = useState<DesignacaoTipo>('FINANCEIRO');
  const [error, setError] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<DesignacaoRow | null>(null);

  const designacoesQuery = useQuery({
    queryKey: ['core', 'designacoes', igrejaId],
    queryFn: () => apiFetch<{ data: DesignacaoRow[] }>(`/igrejas/${igrejaId}/designacoes`),
    enabled: Boolean(igrejaId),
  });

  const pessoasQuery = useQuery({
    queryKey: ['pessoas', 'designacoes-select', igrejaId],
    queryFn: () => listPessoas({ status: 'ATIVO', perPage: 500 }),
    enabled: canManage && Boolean(igrejaId),
  });

  const addMut = useMutation({
    mutationFn: () =>
      apiFetch(`/igrejas/${igrejaId}/designacoes`, {
        method: 'POST',
        body: JSON.stringify({ pessoa_id: pessoaId, tipo_designacao: tipo }),
      }),
    onSuccess: () => {
      setPessoaId('');
      setError(null);
      void qc.invalidateQueries({ queryKey: ['core', 'designacoes', igrejaId] });
      void refreshSession();
    },
    onError: (err) => {
      setError(err instanceof Error ? err.message : 'Erro ao atribuir designação.');
    },
  });

  const revokeMut = useMutation({
    mutationFn: (designacaoId: string) =>
      apiFetch(`/igrejas/${igrejaId}/designacoes/${designacaoId}`, { method: 'DELETE' }),
    onSuccess: () => {
      setError(null);
      setRevokeTarget(null);
      void qc.invalidateQueries({ queryKey: ['core', 'designacoes', igrejaId] });
      void refreshSession();
    },
    onError: (err) => {
      setRevokeTarget(null);
      setError(err instanceof Error ? err.message : 'Erro ao revogar designação.');
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!pessoaId) return;
    addMut.mutate();
  }

  const designacoes = designacoesQuery.data?.data ?? [];
  const membros = pessoasQuery.data?.data ?? [];

  return (
    <div className="space-y-4">
      {canManage && (
        <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <select
            aria-label="Membro"
            value={pessoaId}
            onChange={(e) => setPessoaId(e.target.value)}
            required
            className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
          >
            <option value="">Selecione um membro ativo...</option>
            {membros.map((m) => (
              <option key={m.id} value={m.id}>
                {m.nome_completo}
              </option>
            ))}
          </select>

          <select
            aria-label="Designação"
            value={tipo}
            onChange={(e) => setTipo(e.target.value as DesignacaoTipo)}
            className="min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
          >
            <option value="FINANCEIRO">Responsável Financeiro</option>
            <option value="ESTUDOS">Responsável por Estudos</option>
          </select>

          <button
            type="submit"
            disabled={!pessoaId || addMut.isPending}
            className="min-h-[44px] rounded-xl bg-primary px-4 text-sm font-medium text-white disabled:opacity-50"
          >
            {addMut.isPending ? 'Salvando...' : 'Designar'}
          </button>
        </form>
      )}

      {error && (
        <div role="alert" className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-700">
          {error}
        </div>
      )}

      {designacoesQuery.isLoading ? (
        <LoadingState label="Carregando designações..." compact />
      ) : designacoesQuery.isError ? (
        <ErrorState
          compact
          title="Não foi possível carregar as designações."
          error={designacoesQuery.error}
          onRetry={() => void designacoesQuery.refetch()}
        />
      ) : designacoes.length === 0 ? (
        <EmptyState compact title="Nenhuma designação ativa nesta igreja." />
      ) : (
        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
          {designacoes.map((d) => (
            <div key={d.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <ShieldCheck className="h-4 w-4 text-primary shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 truncate">{d.nome_completo}</p>
                  <p className="text-xs text-slate-500">
                    {d.tipo_designacao === 'FINANCEIRO'
                      ? 'Responsável Financeiro'
                      : 'Responsável por Estudos'}
                    {d.email ? ` • ${d.email}` : ''}
                  </p>
                </div>
              </div>
              {canManage && (
                <button
                  type="button"
                  onClick={() => setRevokeTarget(d)}
                  disabled={revokeMut.isPending}
                  aria-label={`Revogar ${d.tipo_designacao} de ${d.nome_completo}`}
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-red-200 text-red-700"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <ConfirmDeleteModal
        open={Boolean(revokeTarget)}
        title="Revogar designação"
        description={`Deseja revogar a designação de ${
          revokeTarget?.tipo_designacao === 'FINANCEIRO'
            ? 'Responsável Financeiro'
            : 'Responsável por Estudos'
        } de "${revokeTarget?.nome_completo ?? ''}"?`}
        confirmLabel="Revogar"
        isLoading={revokeMut.isPending}
        onCancel={() => setRevokeTarget(null)}
        onConfirm={() => revokeTarget && revokeMut.mutate(revokeTarget.id)}
      />
    </div>
  );
}
