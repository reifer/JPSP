import { useQuery } from '@tanstack/react-query';
import { MessageCircle } from 'lucide-react';
import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/FeedbackStates';
import { useAuth } from '../../contexts/AuthContext';
import { formatEnumLabel, NIVEL_ALERTA_EVASAO_LABELS } from '../../lib/enum-labels';
import { formatWhatsAppHref } from '../../lib/phone';
import { formatBRL } from '../financeiro/formatBRL';
import { dashboardApi, PeriodoDashboard } from './dashboardApi';

export function DashboardIgrejaPage() {
  const { contextoAtivo } = useAuth();
  const [periodo, setPeriodo] = useState<PeriodoDashboard>('30d');

  const query = useQuery({
    queryKey: ['dashboard', 'igreja', contextoAtivo?.igreja_id, periodo],
    queryFn: () => dashboardApi.getIgreja(periodo),
  });

  const d = query.data?.data;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Dashboard — {contextoAtivo?.nome_juventude ?? 'Igreja Local'}
          </h2>
          <p className="text-xs text-slate-500">Engajamento, Radar de Evasão e Caixa Local</p>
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
        <LoadingState label="Carregando dashboard da igreja..." />
      ) : query.isError ? (
        <ErrorState
          title="Não foi possível carregar o dashboard da igreja."
          error={query.error}
          onRetry={() => void query.refetch()}
        />
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
            <div className="rounded-2xl bg-white p-4 border border-slate-200">
              <p className="text-xs text-slate-500">Jovens Ativos (Pendentes)</p>
              <p className="text-lg font-bold text-slate-900 mt-1">
                {d?.kpis.jovens_ativos ?? 0} ({d?.kpis.visitantes_pendentes_revisao ?? 0})
              </p>
            </div>
            <div className="rounded-2xl bg-white p-4 border border-slate-200">
              <p className="text-xs text-slate-500">Grupos Ativos / Inativos</p>
              <p className="text-lg font-bold text-slate-900 mt-1">
                {d?.kpis.celulas_ativas ?? 0} / {d?.kpis.celulas_inativas ?? 0}
              </p>
            </div>
            <div className="rounded-2xl bg-white p-4 border border-slate-200">
              <p className="text-xs text-slate-500">Assiduidade Geral</p>
              <p className="text-lg font-bold text-slate-900 mt-1">
                {d?.kpis.assiduidade_geral_pct !== null && d?.kpis.assiduidade_geral_pct !== undefined
                  ? `${d.kpis.assiduidade_geral_pct}%`
                  : 'Sem reuniões no período'}
              </p>
            </div>
            <div className="rounded-2xl bg-white p-4 border border-slate-200">
              <p className="text-xs text-slate-500">Jovens sem Grupo</p>
              <p className="text-lg font-bold text-slate-900 mt-1">{d?.kpis.pessoas_sem_celula ?? 0}</p>
            </div>
            <div className="rounded-2xl bg-white p-4 border border-slate-200">
              <p className="text-xs text-slate-500">Alunos em Ensino</p>
              <p className="text-lg font-bold text-slate-900 mt-1">{d?.kpis.alunos_ensino_ativos ?? 0}</p>
            </div>
            {(contextoAtivo?.papel_codigo === 'ADMIN_LOCAL' ||
              (contextoAtivo?.designacoes ?? []).includes('FINANCEIRO')) && (
              <div className="rounded-2xl bg-white p-4 border border-slate-200">
                <p className="text-xs text-slate-500">Saldo Atual Caixa Local</p>
                <p className="text-lg font-bold text-emerald-700 mt-1">{formatBRL(d?.kpis.saldo_atual)}</p>
              </div>
            )}
          </div>

          <div className="rounded-2xl bg-white p-4 border border-slate-200 shadow-sm">
            <h3 className="text-sm font-semibold text-slate-900 mb-3">Assiduidade por Grupo (%)</h3>
            {(d?.graficos.assiduidade_por_celula ?? []).length === 0 ? (
              <EmptyState
                compact
                title="Sem dados de assiduidade no período."
                description="Registre reuniões nos grupos para acompanhar o comparativo."
              />
            ) : (
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={d?.graficos.assiduidade_por_celula ?? []}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="nome" fontSize={11} />
                    <YAxis domain={[0, 100]} fontSize={11} />
                    <Tooltip />
                    <Bar dataKey="assiduidade_pct" name="Assiduidade %" fill="#059669" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-2xl bg-white p-4 border border-slate-200 space-y-2">
              <h3 className="text-sm font-semibold text-slate-900">Radar de Evasão (&ge; 3 faltas)</h3>
              <div className="divide-y divide-slate-100">
                {(d?.radar_evasao ?? []).map((r) => {
                  const whatsappHref = formatWhatsAppHref(r.telefone);
                  return (
                  <div key={`${r.celula_id}-${r.pessoa_id}`} className="py-2 flex items-center justify-between gap-2 text-sm">
                    <div>
                      <p className="font-medium text-slate-900">{r.nome_completo}</p>
                      <p className="text-xs text-slate-500">
                        {r.celula_nome} · {r.faltas_consecutivas} faltas ({formatEnumLabel(NIVEL_ALERTA_EVASAO_LABELS, r.nivel_alerta)})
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
                  <p className="text-xs text-slate-500">Nenhum jovem em alerta de evasão.</p>
                )}
              </div>
            </div>

            <div className="rounded-2xl bg-white p-4 border border-slate-200 space-y-2">
              <h3 className="text-sm font-semibold text-slate-900">Ranking Top 10 Mais Presentes</h3>
              <div className="divide-y divide-slate-100">
                {(d?.ranking_mais_presentes ?? []).map((item, idx) => (
                  <div key={item.pessoa_id} className="py-2 flex items-center justify-between text-sm">
                    <span className="font-medium text-slate-900">
                      #{idx + 1} {item.nome_completo}
                    </span>
                    <span className="text-xs font-semibold text-primary">
                      {item.total_presencas_geral} presenças ({item.assiduidade_geral_pct ?? 0}%)
                    </span>
                  </div>
                ))}
                {(d?.ranking_mais_presentes ?? []).length === 0 && (
                  <p className="text-xs text-slate-500">Nenhuma presença registrada no período.</p>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
