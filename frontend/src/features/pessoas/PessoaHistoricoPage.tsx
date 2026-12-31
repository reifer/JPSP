import { useQuery } from '@tanstack/react-query';
import { formatAuditAcao } from '../../lib/enum-labels';
import { listHistoricoPessoas } from './pessoasApi';

export function PessoaHistoricoPage() {
  const { data } = useQuery({
    queryKey: ['pessoas', 'historico'],
    queryFn: listHistoricoPessoas,
  });

  return (
    <div className="rounded-2xl bg-white border border-slate-200 divide-y divide-slate-100">
      {(data?.data ?? []).length === 0 ? (
        <p className="p-6 text-center text-sm text-slate-500">Nenhum evento de auditoria registrado.</p>
      ) : (
        (data?.data ?? []).map((h) => (
          <div key={h.id} className="p-4 flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-slate-900">
                {formatAuditAcao(h.acao)}
              </p>
              <p className="text-xs text-slate-500">{h.email_login ?? 'Sistema (Cron Job)'}</p>
            </div>
            <span className="text-xs text-slate-500">
              {new Date(h.created_at).toLocaleString('pt-BR')}
            </span>
          </div>
        ))
      )}
    </div>
  );
}
