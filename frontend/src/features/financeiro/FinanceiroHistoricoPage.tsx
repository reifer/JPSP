import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/FeedbackStates';
import { formatAuditAcao, formatAuditEntidade } from '../../lib/enum-labels';
import { financeiroApi } from './financeiroApi';

export function FinanceiroHistoricoPage() {
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ['financeiro', 'historico', page],
    queryFn: () => financeiroApi.listHistorico(page),
  });

  const items = query.data?.data ?? [];
  const meta = query.data?.meta;

  return (
    <div className="rounded-2xl bg-white p-4 sm:p-6 border border-slate-200 shadow-sm space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-slate-900">Histórico de Ações (Auditoria Nativa)</h2>
        <p className="text-xs text-slate-500">
          Registro imutável de criações, edições, transferências e exclusões em R$.
        </p>
      </div>

      {query.isLoading ? (
        <LoadingState label="Carregando histórico financeiro..." />
      ) : query.isError ? (
        <ErrorState
          title="Não foi possível carregar o histórico financeiro."
          error={query.error}
          onRetry={() => void query.refetch()}
        />
      ) : items.length === 0 ? (
        <EmptyState
          compact
          title="Nenhum evento financeiro registrado."
          description="As movimentações e auditorias financeiras aparecerão aqui."
        />
      ) : (
        <div className="divide-y divide-slate-100">
          {items.map((item) => (
            <div key={item.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm">
              <div>
                <p className="font-medium text-slate-900">
                  {formatAuditAcao(item.acao)} · {formatAuditEntidade(item.entidade)}
                </p>
                <p className="text-xs text-slate-500">
                  Por {item.usuario_nome ?? item.usuario_email ?? 'Sistema'}
                </p>
              </div>
              <span className="text-xs text-slate-500">
                {new Date(item.created_at).toLocaleString('pt-BR')}
              </span>
            </div>
          ))}
        </div>
      )}

      {meta && meta.total_pages > 1 && (
        <div className="flex justify-end gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
            className="min-h-[44px] rounded-xl border border-slate-200 px-3 text-xs disabled:opacity-40"
          >
            Anterior
          </button>
          <button
            type="button"
            disabled={page >= meta.total_pages}
            onClick={() => setPage((p) => p + 1)}
            className="min-h-[44px] rounded-xl border border-slate-200 px-3 text-xs disabled:opacity-40"
          >
            Próxima
          </button>
        </div>
      )}
    </div>
  );
}
