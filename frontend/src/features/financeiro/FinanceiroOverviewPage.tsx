import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/FeedbackStates';
import { Tabs } from '../../components/ui/Tabs';
import { useAuth } from '../../contexts/AuthContext';
import { financeiroApi } from './financeiroApi';
import { formatBRL } from './formatBRL';

const JANELAS = [
  { id: 'hoje', label: 'Hoje' },
  { id: '7d', label: '+7 Dias' },
  { id: '1m', label: '+1 Mês' },
  { id: '3m', label: '+3 Meses' },
  { id: 'mes_atual', label: 'Mês Atual' },
  { id: 'todo', label: 'Todo o Período' },
];

const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];

export function FinanceiroOverviewPage() {
  const { contextoAtivo } = useAuth();
  const [janela, setJanela] = useState('mes_atual');
  const [abaPresbiterio, setAbaPresbiterio] = useState<'caixa' | 'consolidado'>('caixa');

  const isGlobalPresbiterio =
    contextoAtivo?.modo === 'PRESBITERIO' &&
    contextoAtivo.papel_codigo === 'ADMIN_GLOBAL';

  const visaoQuery = useQuery({
    queryKey: ['financeiro', 'visao-geral', janela, contextoAtivo?.igreja_id, contextoAtivo?.modo],
    queryFn: () => financeiroApi.getVisaoGeral(janela),
  });

  const consolidadoQuery = useQuery({
    queryKey: ['financeiro', 'consolidado-presbiterio'],
    queryFn: () => financeiroApi.getConsolidadoPresbiterio(),
    enabled: isGlobalPresbiterio && abaPresbiterio === 'consolidado',
  });

  const consolidadoIgrejasCount = consolidadoQuery.data?.data.igrejas.length ?? 0;
  const consolidadoLabel =
    consolidadoIgrejasCount > 0
      ? `Consolidado (${consolidadoIgrejasCount} ${consolidadoIgrejasCount === 1 ? 'Igreja' : 'Igrejas'})`
      : 'Consolidado das Igrejas';
  const janelaLabel = JANELAS.find((j) => j.id === janela)?.label ?? 'Período';

  const visao = visaoQuery.data?.data;

  const chartData = MESES.map((nome, idx) => {
    const found = visao?.resumo_anual.find((r) => r.mes === idx + 1);
    return {
      mes: nome,
      receitas: Number(found?.receitas ?? 0),
      despesas: Number(found?.despesas ?? 0),
    };
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Visão Geral Financeira</h2>
          <p className="text-xs text-slate-500">
            Valores expressos em Reais (R$) · Caixa {visao?.escopo === 'PRESBITERIO' ? 'do Presbitério' : 'Local'}
          </p>
        </div>

        {isGlobalPresbiterio && (
          <Tabs
            variant="tablist"
            idPrefix="fin-overview-presb"
            ariaLabel="Visão financeira do presbitério"
            activeKey={abaPresbiterio}
            onChange={(key) => setAbaPresbiterio(key as 'caixa' | 'consolidado')}
            items={[
              { key: 'caixa', label: 'Caixa do Presbitério' },
              { key: 'consolidado', label: consolidadoLabel },
            ]}
            className="pb-0"
          />
        )}
      </div>

      {isGlobalPresbiterio && abaPresbiterio === 'consolidado' ? (
        <div className="rounded-2xl bg-white p-4 sm:p-6 border border-slate-200 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold text-slate-900">
              Painel Consolidado — Ano {consolidadoQuery.data?.data.ano_fiscal ?? new Date().getFullYear()}
            </h3>
            <span className="text-xs font-medium text-slate-500">
              Caixa Próprio Presbitério:{' '}
              <strong className="text-slate-900">
                {formatBRL(consolidadoQuery.data?.data.caixa_presbiterio.saldo_atual)}
              </strong>
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs uppercase text-slate-500">
                  <th className="py-2 pr-3">Igreja</th>
                  <th className="py-2 pr-3 text-right">Saldo Atual</th>
                  <th className="py-2 pr-3 text-right">Receitas Pagas</th>
                  <th className="py-2 pr-3 text-right">Despesas Pagas</th>
                  <th className="py-2 text-right">Orçamento Planejado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(consolidadoQuery.data?.data.igrejas ?? []).map((ig) => (
                  <tr key={ig.igreja_id}>
                    <td className="py-2.5 pr-3 font-medium text-slate-900">{ig.igreja_nome}</td>
                    <td className="py-2.5 pr-3 text-right font-semibold text-slate-900">
                      {formatBRL(ig.saldo_atual)}
                    </td>
                    <td className="py-2.5 pr-3 text-right text-emerald-700">
                      {formatBRL(ig.receitas_pagas)}
                    </td>
                    <td className="py-2.5 pr-3 text-right text-rose-700">
                      {formatBRL(ig.despesas_pagas)}
                    </td>
                    <td className="py-2.5 text-right text-slate-700">
                      {formatBRL(ig.orcamento_planejado)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <>
          {/* Atalhos de janela temporal */}
          <Tabs
            variant="filter"
            ariaLabel="Janela temporal financeira"
            activeKey={janela}
            onChange={setJanela}
            items={JANELAS.map((j) => ({ key: j.id, label: j.label }))}
          />

          {/* 6 KPIs */}
          {visaoQuery.isLoading ? (
            <LoadingState label="Carregando visão geral financeira..." />
          ) : visaoQuery.isError ? (
            <ErrorState
              title="Não foi possível carregar a visão geral financeira."
              error={visaoQuery.error}
              onRetry={() => void visaoQuery.refetch()}
            />
          ) : (
            <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <KpiCard
              label={`Receitas previstas (${janelaLabel})`}
              value={formatBRL(visao?.kpis.janela_receitas)}
              tone="emerald"
            />
            <KpiCard
              label={`Despesas previstas (${janelaLabel})`}
              value={formatBRL(visao?.kpis.janela_despesas)}
              tone="rose"
            />
            <KpiCard label="Recebido hoje (no dia)" value={formatBRL(visao?.kpis.recebido_hoje)} tone="emerald" />
            <KpiCard label="Pago hoje (no dia)" value={formatBRL(visao?.kpis.pago_hoje)} tone="rose" />
            <KpiCard label="A receber hoje" value={formatBRL(visao?.kpis.a_receber_hoje)} tone="slate" />
            <KpiCard label="A pagar hoje" value={formatBRL(visao?.kpis.a_pagar_hoje)} tone="slate" />
            <KpiCard
              label="Recebimentos em atraso"
              value={formatBRL(visao?.kpis.recebimentos_atraso)}
              tone="amber"
            />
            <KpiCard
              label="Pagamentos em atraso"
              value={formatBRL(visao?.kpis.pagamentos_atraso)}
              tone="rose"
            />
          </div>

          {/* Saldo por conta + Resumo Anual */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="rounded-2xl bg-white p-4 border border-slate-200 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">Saldo Atual por Conta</h3>
                <span className="text-sm font-bold text-primary">{formatBRL(visao?.saldo_total)}</span>
              </div>
              <div className="divide-y divide-slate-100">
                {(visao?.contas ?? []).map((c) => (
                  <div key={c.id} className="py-2 flex items-center justify-between text-sm">
                    <span className="text-slate-700">{c.nome}</span>
                    <span className="font-semibold text-slate-900">{formatBRL(c.saldo_atual)}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-2 rounded-2xl bg-white p-4 border border-slate-200 shadow-sm">
              <h3 className="text-sm font-semibold text-slate-900 mb-3">Resumo Anual (Receitas x Despesas)</h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="mes" fontSize={12} />
                    <YAxis fontSize={12} />
                    <Tooltip formatter={(val: number) => formatBRL(val)} />
                    <Bar dataKey="receitas" name="Receitas" fill="#059669" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="despesas" name="Despesas" fill="#e11d48" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Resumo Mensal por Categoria */}
          <div className="rounded-2xl bg-white p-4 border border-slate-200 shadow-sm">
            <h3 className="text-sm font-semibold text-slate-900 mb-3">Resumo Mensal por Categoria</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {(visao?.resumo_mensal ?? []).map((item, idx) => (
                <div
                  key={`${item.categoria}-${idx}`}
                  className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 flex items-center justify-between text-sm"
                >
                  <span className="truncate text-slate-700">{item.categoria}</span>
                  <span
                    className={`font-semibold ${
                      item.tipo === 'RECEITA' ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {formatBRL(item.total)}
                  </span>
                </div>
              ))}
              {(visao?.resumo_mensal ?? []).length === 0 && (
                <div className="col-span-full">
                  <EmptyState compact title="Sem movimentações pagas no mês atual." />
                </div>
              )}
            </div>
          </div>
            </>
          )}
        </>
      )}
    </div>
  );
}

function KpiCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: 'emerald' | 'rose' | 'amber' | 'slate';
}) {
  const color =
    tone === 'emerald'
      ? 'text-emerald-700'
      : tone === 'rose'
      ? 'text-rose-700'
      : tone === 'amber'
      ? 'text-amber-700'
      : 'text-slate-900';

  return (
    <div className="rounded-2xl bg-white p-4 border border-slate-200 shadow-sm">
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`text-xl font-bold mt-1 ${color}`}>{value}</p>
    </div>
  );
}
