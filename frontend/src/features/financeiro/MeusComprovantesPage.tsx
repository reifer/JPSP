import { useQuery } from '@tanstack/react-query';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/FeedbackStates';
import { formatEnumLabel, STATUS_TRANSACAO_LABELS } from '../../lib/enum-labels';
import { formatDateOnlyPtBr } from '../../lib/formatDate';
import { financeiroApi } from './financeiroApi';
import { formatBRL } from './formatBRL';

export function MeusComprovantesPage() {
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['financeiro', 'meus-comprovantes'],
    queryFn: () => financeiroApi.listMeusComprovantes(),
  });

  const items = data?.data ?? [];

  return (
    <div className="rounded-2xl bg-white p-4 sm:p-6 border border-slate-200 shadow-sm space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-slate-900">Meus Comprovantes</h2>
        <p className="text-xs text-slate-500">
          Dízimos, ofertas e inscrições em eventos vinculados ao seu cadastro.
        </p>
      </div>

      {isLoading ? (
        <LoadingState label="Carregando comprovantes..." />
      ) : isError ? (
        <ErrorState
          title="Não foi possível carregar seus comprovantes."
          error={error}
          onRetry={() => void refetch()}
        />
      ) : items.length === 0 ? (
        <EmptyState
          compact
          title="Nenhum comprovante encontrado."
          description="Seus dízimos, ofertas e inscrições em eventos aparecerão aqui."
        />
      ) : (
        <div className="space-y-2">
          {items.map((item) => (
            <div
              key={item.id}
              className="rounded-xl border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2"
            >
              <div>
                <p className="text-sm font-semibold text-slate-900">{item.descricao}</p>
                <p className="text-xs text-slate-500">
                  {item.categoria_nome ?? 'Geral'} · Vencimento: {formatDateOnlyPtBr(item.data_vencimento)}
                  {item.evento_titulo ? ` · Evento: ${item.evento_titulo}` : ''}
                </p>
              </div>
              <div className="text-right">
                <p className="text-sm font-bold text-emerald-700">{formatBRL(item.valor)}</p>
                <span className="inline-block rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                  {formatEnumLabel(STATUS_TRANSACAO_LABELS, item.status)}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
