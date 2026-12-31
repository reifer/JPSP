import { useQuery } from '@tanstack/react-query';
import { MessageCircle } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/FeedbackStates';
import { useTenantTheme } from '../../contexts/TenantThemeContext';
import { apiFetch } from '../../lib/api-client';
import {
  formatEnumLabel,
  NIVEL_ALERTA_EVASAO_LABELS,
  STATUS_CELULA_LABELS,
} from '../../lib/enum-labels';
import { formatDateOnlyPtBr } from '../../lib/formatDate';
import { formatWhatsAppHref } from '../../lib/phone';
import { dashboardApi, PeriodoDashboard } from './dashboardApi';

export function DashboardCelulaPage() {
  const { corPrimaria } = useTenantTheme();
  const { id: paramCelulaId } = useParams<{ id: string }>();
  const [periodo, setPeriodo] = useState<PeriodoDashboard>('30d');
  const [selectedCelulaId, setSelectedCelulaId] = useState<string>(paramCelulaId ?? '');

  const celulasQuery = useQuery({
    queryKey: ['celulas', 'minhas'],
    queryFn: () => apiFetch<{ data: Array<{ id: string; nome: string }> }>('/celulas'),
    enabled: !paramCelulaId,
  });

  const activeCelulaId = paramCelulaId || selectedCelulaId || celulasQuery.data?.data[0]?.id || '';

  const dashQuery = useQuery({
    queryKey: ['dashboard', 'celula', activeCelulaId, periodo],
    queryFn: () => dashboardApi.getCelula(activeCelulaId, periodo),
    enabled: Boolean(activeCelulaId),
  });

  const d = dashQuery.data?.data;

  return (
    <div className="space-y-4 pb-20">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            {d?.celula?.nome ?? 'Dashboard do Grupo'}
          </h2>
          <p className="text-xs text-slate-500">
            Status: {formatEnumLabel(STATUS_CELULA_LABELS, d?.celula?.status)} ·{' '}
            {d?.celula?.dias_sem_reuniao !== null && d?.celula?.dias_sem_reuniao !== undefined
              ? `${d.celula.dias_sem_reuniao} dia(s) desde última reunião`
              : 'Sem reuniões registradas'}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {!paramCelulaId && (celulasQuery.data?.data.length ?? 0) > 1 && (
            <>
              <label htmlFor="dashboard-celula-select" className="sr-only">
                Selecionar grupo
              </label>
              <select
                id="dashboard-celula-select"
                value={activeCelulaId}
                onChange={(e) => setSelectedCelulaId(e.target.value)}
                className="min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
              >
                {(celulasQuery.data?.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>{c.nome}</option>
                ))}
              </select>
            </>
          )}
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

      {!paramCelulaId && celulasQuery.isLoading ? (
        <LoadingState label="Carregando grupos..." />
      ) : !paramCelulaId && celulasQuery.isError ? (
        <ErrorState
          title="Não foi possível carregar os grupos."
          error={celulasQuery.error}
          onRetry={() => void celulasQuery.refetch()}
        />
      ) : !activeCelulaId ? (
        <EmptyState
          title="Nenhum grupo disponível"
          description="Você ainda não está vinculado a nenhum grupo ativo."
        />
      ) : dashQuery.isLoading ? (
        <LoadingState label="Carregando dashboard do grupo..." />
      ) : dashQuery.isError ? (
        <ErrorState
          title="Não foi possível carregar o dashboard do grupo."
          error={dashQuery.error}
          onRetry={() => void dashQuery.refetch()}
        />
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-2xl bg-white p-4 border border-slate-200">
              <p className="text-xs text-slate-500">Assiduidade do Grupo</p>
              <p className="text-lg font-bold text-slate-900 mt-1">
                {d?.kpis.assiduidade_celula_pct !== null && d?.kpis.assiduidade_celula_pct !== undefined
                  ? `${d.kpis.assiduidade_celula_pct}%`
                  : 'Sem reuniões no período'}
              </p>
            </div>
            <div className="rounded-2xl bg-white p-4 border border-slate-200">
              <p className="text-xs text-slate-500">Membros Ativos</p>
              <p className="text-lg font-bold text-slate-900 mt-1">{d?.kpis.membros_ativos ?? 0}</p>
            </div>
            <div className="rounded-2xl bg-white p-4 border border-slate-200">
              <p className="text-xs text-slate-500">Visitantes no Período</p>
              <p className="text-lg font-bold text-slate-900 mt-1">{d?.kpis.visitantes_periodo ?? 0}</p>
            </div>
            <div className="rounded-2xl bg-white p-4 border border-slate-200">
              <p className="text-xs text-slate-500">Radar de Evasão</p>
              <p className="text-lg font-bold text-rose-700 mt-1">{d?.kpis.total_radar_evasao ?? 0}</p>
            </div>
          </div>

          <div className="rounded-2xl bg-white p-4 border border-slate-200 shadow-sm">
            <h3 className="text-sm font-semibold text-slate-900 mb-3">Histórico de Presença por Reunião</h3>
            {(d?.historico_reunioes ?? []).length === 0 ? (
              <EmptyState
                compact
                title="Sem reuniões registradas no período."
                description="Registre uma chamada para visualizar o gráfico de presença."
              />
            ) : (
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={d?.historico_reunioes ?? []}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="data_reuniao"
                      tickFormatter={(v) => formatDateOnlyPtBr(String(v))}
                      fontSize={11}
                    />
                    <YAxis fontSize={11} />
                    <Tooltip labelFormatter={(label) => formatDateOnlyPtBr(String(label))} />
                    <Bar dataKey="presentes" name="Presentes" stackId="a" fill={corPrimaria || '#1E3A8A'} />
                    <Bar dataKey="visitantes" name="Visitantes" stackId="a" fill="#10B981" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="rounded-2xl bg-white p-4 border border-slate-200 space-y-2">
            <h3 className="text-sm font-semibold text-slate-900">Radar de Evasão do Grupo</h3>
            {(d?.radar_evasao ?? []).map((r) => {
              const whatsappHref = formatWhatsAppHref(r.telefone);
              return (
              <div key={r.pessoa_id} className="py-2 border-b border-slate-100 flex items-center justify-between gap-2 text-sm">
                <div>
                  <p className="font-medium text-slate-900">{r.nome_completo}</p>
                  <p className="text-xs text-slate-500">
                    {r.faltas_consecutivas} faltas consecutivas ({formatEnumLabel(NIVEL_ALERTA_EVASAO_LABELS, r.nivel_alerta)})
                  </p>
                </div>
                {whatsappHref && (
                  <a
                    href={whatsappHref}
                    target="_blank"
                    rel="noreferrer"
                    className="min-h-[44px] inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 text-xs font-medium text-white"
                  >
                    <MessageCircle className="h-4 w-4" /> WhatsApp
                  </a>
                )}
              </div>
              );
            })}
            {(d?.radar_evasao ?? []).length === 0 && (
              <p className="text-xs text-slate-500">Nenhum membro com 3+ faltas consecutivas.</p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
