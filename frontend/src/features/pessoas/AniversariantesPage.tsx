import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Badge } from '../../components/ui/Badge';
import { Tabs } from '../../components/ui/Tabs';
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
      <Tabs
        variant="filter"
        ariaLabel="Filtrar aniversariantes por mês"
        activeKey={String(mes)}
        onChange={(nextMes) => setMes(Number(nextMes))}
        items={MESES.map((m, idx) => {
          const num = idx + 1;
          return {
            key: String(num),
            label: `${m} (${counters.get(num) ?? 0})`,
          };
        })}
      />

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
              <Badge variant="primary" className="px-3 py-1 font-semibold">
                Dia {a.dia}
              </Badge>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
