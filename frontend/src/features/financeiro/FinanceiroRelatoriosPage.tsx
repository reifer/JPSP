import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { financeiroApi } from './financeiroApi';

const GRUPOS = [
  {
    titulo: 'Fluxo de Caixa',
    itens: [
      { id: 'fluxo-caixa-mensal', label: 'Fluxo de Caixa Mensal' },
      { id: 'fluxo-caixa-diario', label: 'Fluxo de Caixa Diário' },
      { id: 'saldos-por-conta', label: 'Saldos por Conta' },
      { id: 'transferencias', label: 'Transferências' },
      { id: 'inadimplencia-atrasos', label: 'Inadimplência e Atrasos' },
    ],
  },
  {
    titulo: 'Receitas',
    itens: [
      { id: 'receitas-por-categoria', label: 'Receitas por Categoria' },
      { id: 'receitas-por-centro-custo', label: 'Receitas por Centro de Custo' },
      { id: 'receitas-por-conta', label: 'Receitas por Conta' },
      { id: 'receitas-por-pessoa', label: 'Receitas por Pessoa' },
      { id: 'receitas-pendentes', label: 'Receitas Pendentes' },
    ],
  },
  {
    titulo: 'Despesas',
    itens: [
      { id: 'despesas-por-categoria', label: 'Despesas por Categoria' },
      { id: 'despesas-por-centro-custo', label: 'Despesas por Centro de Custo' },
      { id: 'despesas-por-conta', label: 'Despesas por Conta' },
      { id: 'despesas-por-contato', label: 'Despesas por Contato' },
      { id: 'despesas-pendentes', label: 'Despesas Pendentes' },
    ],
  },
];

export function FinanceiroRelatoriosPage() {
  const [tipo, setTipo] = useState('fluxo-caixa-mensal');
  const query = useQuery({
    queryKey: ['financeiro', 'relatorio', tipo],
    queryFn: () => financeiroApi.getRelatorio(tipo),
  });

  const report = query.data?.data;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
      <div className="rounded-2xl bg-white p-4 border border-slate-200 space-y-4 h-fit">
        {GRUPOS.map((g) => (
          <div key={g.titulo} className="space-y-1">
            <h3 className="text-xs font-semibold uppercase text-slate-500">{g.titulo}</h3>
            {g.itens.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTipo(item.id)}
                className={`w-full min-h-[44px] text-left rounded-xl px-3 text-sm ${
                  tipo === item.id ? 'bg-primary text-white font-medium' : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        ))}
      </div>

      <div className="lg:col-span-3 rounded-2xl bg-white p-4 sm:p-6 border border-slate-200 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-slate-900">{report?.titulo ?? 'Relatório'}</h2>
          <div className="flex gap-2">
            {(['csv', 'xlsx', 'pdf'] as const).map((fmt) => (
              <a
                key={fmt}
                href={`/api/v1/financeiro/relatorios/${tipo}?formato=${fmt}`}
                target="_blank"
                rel="noreferrer"
                className="min-h-[44px] inline-flex items-center rounded-xl border border-slate-200 px-3 text-xs font-medium uppercase text-slate-700"
              >
                {fmt}
              </a>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs uppercase text-slate-500">
                {(report?.colunas ?? []).map((c) => (
                  <th key={c} className="py-2 pr-3">{c}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(report?.linhas ?? []).map((row, idx) => (
                <tr key={idx}>
                  {(report?.colunas ?? []).map((c) => (
                    <td key={c} className="py-2 pr-3 text-slate-700">{String(row[c] ?? '')}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
