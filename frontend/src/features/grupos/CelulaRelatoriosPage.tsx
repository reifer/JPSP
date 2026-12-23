import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useTenantTheme } from '../../contexts/TenantThemeContext';
import { getCelulaRelatorio } from './celulasApi';

const RELATORIOS = [
  { key: 'reunioes', label: 'Reuniões' },
  { key: 'pessoas_vs_visitantes', label: 'Pessoas x Visitantes' },
  { key: 'pessoas_ausentes', label: 'Ausentes' },
  { key: 'pessoas_presentes', label: 'Presentes' },
  { key: 'pessoas_sem_grupos', label: 'Sem Grupos' },
  { key: 'categorias', label: 'Categorias' },
  { key: 'novos_grupos', label: 'Novos Grupos' },
  { key: 'grupos_ativos', label: 'Ativos' },
  { key: 'grupos_inativos', label: 'Inativos' },
  { key: 'lideres', label: 'Líderes' },
  { key: 'co_lideres', label: 'Co-Líderes' },
  { key: 'anfitrioes', label: 'Anfitriões' },
  { key: 'mapa_grupos', label: 'Mapa' },
  { key: 'dias_horarios', label: 'Dias/Horários' },
];

export function CelulaRelatoriosPage() {
  const { corPrimaria } = useTenantTheme();
  const [tipo, setTipo] = useState('reunioes');
  const { data } = useQuery({
    queryKey: ['celulas', 'relatorio', tipo],
    queryFn: () => getCelulaRelatorio(tipo),
  });

  return (
    <div className="space-y-4">
      <div className="flex gap-2 overflow-x-auto pb-1">
        {RELATORIOS.map((r) => (
          <button
            key={r.key}
            type="button"
            onClick={() => setTipo(r.key)}
            className={`min-h-[44px] px-3 rounded-xl text-sm font-medium shrink-0 ${
              tipo === r.key ? 'bg-primary text-white' : 'bg-white border border-slate-200 text-slate-700'
            }`}
          >
            {r.label}
          </button>
        ))}
      </div>

      <div className="rounded-2xl bg-white p-5 border border-slate-200 h-72">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data?.data ?? []}>
            <XAxis dataKey="label" tick={{ fontSize: 12 }} />
            <YAxis allowDecimals={false} />
            <Tooltip />
            <Bar dataKey="total" fill={corPrimaria || '#1E3A8A'} radius={[6, 6, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
