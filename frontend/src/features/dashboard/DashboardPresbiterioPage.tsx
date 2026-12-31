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
import { useAuth } from '../../contexts/AuthContext';
import { useTenantTheme } from '../../contexts/TenantThemeContext';
import { formatIgrejaSelectLabel } from '../../lib/enum-labels';
import { dashboardApi, PeriodoDashboard } from './dashboardApi';

export function DashboardPresbiterioPage() {
  const { switchContext } = useAuth();
  const { corPrimaria } = useTenantTheme();
  const [periodo, setPeriodo] = useState<PeriodoDashboard>('30d');

  const query = useQuery({
    queryKey: ['dashboard', 'presbiterio', periodo],
    queryFn: () => dashboardApi.getPresbiterio(periodo),
  });

  const d = query.data?.data;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Dashboard do Presbitério</h2>
          <p className="text-xs text-slate-500">Visão executiva consolidada</p>
        </div>
        <div className="flex gap-1.5">
          {(['30d', '60d', '90d'] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriodo(p)}
              className={`min-h-[44px] rounded-xl px-3 text-xs font-medium border ${
                periodo === p ? 'bg-primary text-white border-primary' : 'bg-white text-slate-700 border-slate-200'
              }`}
            >
              {p}
            </button>
          ))}
        </div>
      </div>

      {query.isLoading ? (
        <LoadingState label="Carregando dashboard do presbitério..." />
      ) : query.isError ? (
        <ErrorState
          title="Não foi possível carregar o dashboard do presbitério."
          error={query.error}
          onRetry={() => void query.refetch()}
        />
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
            <Kpi label="Jovens Ativos" value={String(d?.kpis.jovens_ativos ?? 0)} />
            <Kpi
              label="Grupos Ativos / Inativos"
              value={`${d?.kpis.celulas_ativas ?? 0} / ${d?.kpis.celulas_inativas ?? 0}`}
            />
            <Kpi
              label="Assiduidade Média"
              value={d?.kpis.assiduidade_media_pct !== null && d?.kpis.assiduidade_media_pct !== undefined
                ? `${d.kpis.assiduidade_media_pct}%`
                : 'Sem reuniões no período'}
            />
            <Kpi label="Jovens sem Grupo" value={String(d?.kpis.pessoas_sem_celula ?? 0)} />
            <Kpi label="Inscritos Eventos Globais" value={String(d?.kpis.inscritos_eventos_globais ?? 0)} />
          </div>

          <div className="rounded-2xl bg-white p-4 border border-slate-200 shadow-sm">
            <h3 className="text-sm font-semibold text-slate-900 mb-3">Assiduidade por Igreja (%)</h3>
            {(d?.comparativo_igrejas ?? []).length === 0 ? (
              <EmptyState
                compact
                title="Sem dados comparativos no período."
                description="Quando houver igrejas com reuniões registradas, o gráfico será exibido aqui."
              />
            ) : (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={d?.comparativo_igrejas ?? []}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="nome_igreja" fontSize={11} />
                    <YAxis domain={[0, 100]} fontSize={11} />
                    <Tooltip />
                    <Bar dataKey="assiduidade_pct" name="Assiduidade %" fill={corPrimaria || '#1E3A8A'} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-2xl bg-white p-4 border border-slate-200 space-y-2">
              <h3 className="text-sm font-semibold text-slate-900">
                {(d?.comparativo_igrejas ?? []).length > 0
                  ? `Saúde das ${(d?.comparativo_igrejas ?? []).length} ${(d?.comparativo_igrejas ?? []).length === 1 ? 'Igreja' : 'Igrejas'} (Drill-down)`
                  : 'Saúde das Igrejas (Drill-down)'}
              </h3>
              <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                {(d?.comparativo_igrejas ?? []).map((ig) => (
                  <div key={ig.igreja_id} className="py-2 flex items-center justify-between gap-2 text-sm">
                    <div>
                      <p className="font-medium text-slate-900">{formatIgrejaSelectLabel(ig)}</p>
                      <p className="text-xs text-slate-500">
                        {ig.jovens_ativos} jovens · {ig.celulas_ativas} grupos ·{' '}
                        {ig.assiduidade_pct !== null ? `${ig.assiduidade_pct}%` : 'Sem reuniões'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void switchContext({ modo: 'LOCAL', igreja_id: ig.igreja_id })}
                      className="min-h-[44px] rounded-xl border border-slate-200 px-3 text-xs font-medium text-primary hover:bg-slate-50"
                    >
                      Acessar Igreja
                    </button>
                  </div>
                ))}
                {(d?.comparativo_igrejas ?? []).length === 0 && (
                  <p className="text-xs text-slate-500">Nenhuma igreja ativa encontrada.</p>
                )}
              </div>
            </div>

            <div className="rounded-2xl bg-white p-4 border border-slate-200 space-y-2">
              <h3 className="text-sm font-semibold text-slate-900">Grupos em Risco (21+ dias sem reunião)</h3>
              <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                {(d?.celulas_em_risco ?? []).map((c) => (
                  <div key={c.id} className="py-2 flex items-center justify-between text-sm">
                    <div>
                      <p className="font-medium text-slate-900">{c.nome}</p>
                      <p className="text-xs text-slate-500">{c.nome_igreja}</p>
                    </div>
                    <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-700">
                      {c.dias_sem_reuniao >= 999 ? 'Sem reuniões' : `${c.dias_sem_reuniao}d`}
                    </span>
                  </div>
                ))}
                {(d?.celulas_em_risco ?? []).length === 0 && (
                  <p className="text-xs text-slate-500">Nenhum grupo em risco.</p>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Kpi({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-white p-4 border border-slate-200 shadow-sm">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="text-lg font-bold text-slate-900 mt-1">{value}</p>
    </div>
  );
}
