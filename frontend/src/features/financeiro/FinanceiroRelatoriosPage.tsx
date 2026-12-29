import { useQuery } from '@tanstack/react-query';
import { AlertCircle, Download, Loader2, X } from 'lucide-react';
import { useState } from 'react';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/FeedbackStates';
import { triggerBlobDownload } from '../../lib/api-client';
import { financeiroApi, FormatoExportacaoRelatorio } from './financeiroApi';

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
  const [dataInicio, setDataInicio] = useState('');
  const [dataFim, setDataFim] = useState('');
  const [exportingFormato, setExportingFormato] = useState<FormatoExportacaoRelatorio | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ['financeiro', 'relatorio', tipo, dataInicio, dataFim],
    queryFn: () =>
      financeiroApi.getRelatorio(tipo, dataInicio || undefined, dataFim || undefined),
  });

  const report = query.data?.data;

  async function handleExport(fmt: FormatoExportacaoRelatorio) {
    if (exportingFormato) return;
    setExportError(null);
    setExportingFormato(fmt);
    try {
      const { blob, filename } = await financeiroApi.exportRelatorio(
        tipo,
        fmt,
        dataInicio || undefined,
        dataFim || undefined
      );
      triggerBlobDownload(blob, filename);
    } catch (err) {
      setExportError(
        err instanceof Error && err.message.trim()
          ? err.message
          : 'Não foi possível exportar o relatório financeiro. Tente novamente.'
      );
    } finally {
      setExportingFormato(null);
    }
  }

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
                onClick={() => {
                  setTipo(item.id);
                  setExportError(null);
                }}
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
          <div className="flex flex-wrap items-center gap-2">
            {(['csv', 'xlsx', 'pdf'] as const).map((fmt) => {
              const isLoading = exportingFormato === fmt;
              return (
                <button
                  key={fmt}
                  type="button"
                  disabled={exportingFormato !== null}
                  aria-busy={isLoading}
                  onClick={() => void handleExport(fmt)}
                  className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-medium uppercase text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                >
                  {isLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{fmt}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-3 pt-1">
          <div>
            <label htmlFor="relatorio-data-inicio" className="block text-xs font-medium text-slate-600 mb-1">
              Data inicial
            </label>
            <input
              id="relatorio-data-inicio"
              type="date"
              value={dataInicio}
              onChange={(e) => {
                setDataInicio(e.target.value);
                setExportError(null);
              }}
              className="min-h-[44px] rounded-xl border border-slate-200 px-3 text-xs text-slate-700"
            />
          </div>
          <div>
            <label htmlFor="relatorio-data-fim" className="block text-xs font-medium text-slate-600 mb-1">
              Data final
            </label>
            <input
              id="relatorio-data-fim"
              type="date"
              value={dataFim}
              onChange={(e) => {
                setDataFim(e.target.value);
                setExportError(null);
              }}
              className="min-h-[44px] rounded-xl border border-slate-200 px-3 text-xs text-slate-700"
            />
          </div>
          {(dataInicio || dataFim) && (
            <button
              type="button"
              onClick={() => {
                setDataInicio('');
                setDataFim('');
                setExportError(null);
              }}
              className="min-h-[44px] rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              Limpar período
            </button>
          )}
        </div>

        {exportError && (
          <div
            role="alert"
            className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700 flex items-center justify-between gap-2"
          >
            <span className="inline-flex items-center gap-1.5">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{exportError}</span>
            </span>
            <button
              type="button"
              onClick={() => setExportError(null)}
              aria-label="Fechar aviso de erro"
              className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg hover:bg-red-100"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {query.isLoading ? (
          <LoadingState label="Carregando relatório..." />
        ) : query.isError ? (
          <ErrorState
            title="Não foi possível carregar o relatório financeiro."
            error={query.error}
            onRetry={() => void query.refetch()}
          />
        ) : (report?.linhas ?? []).length === 0 ? (
          <EmptyState
            compact
            title="Nenhum registro encontrado para o período selecionado."
            description="Ajuste as datas ou escolha outro relatório no menu ao lado."
          />
        ) : (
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
        )}
      </div>
    </div>
  );
}
