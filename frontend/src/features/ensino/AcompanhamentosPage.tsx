import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { listAcompanhamentos, updateAcompanhamento } from './ensinoApi';

export function AcompanhamentosPage() {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ['ensino', 'acompanhamentos'],
    queryFn: listAcompanhamentos,
  });

  const progMut = useMutation({
    mutationFn: ({ id, progresso }: { id: string; progresso: number }) =>
      updateAcompanhamento(id, { progresso_percentual: progresso }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['ensino', 'acompanhamentos'] }),
  });

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      {(data?.data ?? []).map((a) => {
        const pct = Number(a.progresso_percentual);
        return (
          <div key={a.id} className="rounded-2xl bg-white p-4 border border-slate-200 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-semibold text-slate-900">{a.titulo}</h3>
                {a.celula_nome && <p className="text-xs text-slate-500">Célula: {a.celula_nome}</p>}
              </div>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                {a.status}
              </span>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-xs text-slate-600">
                <span>Progresso</span>
                <span>{pct}%</span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                <div className="h-full bg-primary transition-all" style={{ width: `${pct}%` }} />
              </div>
            </div>

            {pct < 100 && (
              <button
                type="button"
                onClick={() => progMut.mutate({ id: a.id, progresso: Math.min(100, pct + 25) })}
                className="w-full min-h-[44px] rounded-xl border border-slate-300 text-xs font-medium text-slate-700"
              >
                Avançar +25%
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
