import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { listAniversariantes } from './pessoasApi';

const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

export function AniversariantesPage() {
  const [mes, setMes] = useState(() => new Date().getMonth() + 1);
  const { data } = useQuery({
    queryKey: ['pessoas', 'aniversariantes', mes],
    queryFn: () => listAniversariantes(mes),
  });

  const counters = new Map((data?.contadores_mensais ?? []).map((c) => [c.mes, c.total]));

  return (
    <div className="space-y-4">
      <div className="flex gap-2 overflow-x-auto pb-1">
        {MESES.map((m, idx) => {
          const num = idx + 1;
          return (
            <button
              key={m}
              type="button"
              onClick={() => setMes(num)}
              className={`min-h-[44px] px-3 rounded-xl text-sm font-medium shrink-0 ${
                mes === num ? 'bg-primary text-white' : 'bg-white border border-slate-200 text-slate-700'
              }`}
            >
              {m} ({counters.get(num) ?? 0})
            </button>
          );
        })}
      </div>

      <div className="rounded-2xl bg-white border border-slate-200 divide-y divide-slate-100">
        {(data?.data ?? []).length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">Nenhum aniversariante neste mês.</p>
        ) : (
          (data?.data ?? []).map((a) => (
            <div key={a.id} className="p-4 flex items-center justify-between">
              <div>
                <p className="font-medium text-slate-900">{a.nome_completo}</p>
                <p className="text-xs text-slate-500">{a.igreja_nome}</p>
              </div>
              <span className="rounded-full bg-blue-50 text-primary px-3 py-1 text-xs font-semibold">
                Dia {a.dia}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
