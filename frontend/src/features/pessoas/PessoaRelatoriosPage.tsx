import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useTenantTheme } from '../../contexts/TenantThemeContext';
import { getRelatorio } from './pessoasApi';

const TIPOS = [
  { key: 'faixa_etaria', label: 'Faixa Etária' },
  { key: 'sexo', label: 'Gênero' },
  { key: 'estado_civil', label: 'Estado Civil' },
  { key: 'batismo', label: 'Batismo' },
  { key: 'cargos', label: 'Cargos' },
  { key: 'aniversarios', label: 'Aniversários' },
  { key: 'data_conversao', label: 'Conversão' },
  { key: 'bairro', label: 'Bairro' },
  { key: 'campos_adicionais', label: 'Campos Adicionais' },
  { key: 'permissoes', label: 'Permissões' },
];

export function PessoaRelatoriosPage() {
  const { corPrimaria } = useTenantTheme();
  const [tipo, setTipo] = useState('faixa_etaria');
  const { data } = useQuery({
    queryKey: ['pessoas', 'relatorio', tipo],
    queryFn: () => getRelatorio(tipo),
  });

  const rows = data?.data ?? [];

  return (
    <div className="space-y-4">
      <div className="flex gap-2 overflow-x-auto pb-1">
        {TIPOS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTipo(t.key)}
            className={`min-h-[44px] px-3 rounded-xl text-sm font-medium shrink-0 ${
              tipo === t.key ? 'bg-primary text-white' : 'bg-white border border-slate-200 text-slate-700'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="rounded-2xl bg-white p-5 border border-slate-200 h-72">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows}>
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
