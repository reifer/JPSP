import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageCircle, Plus } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { apiFetch } from '../../lib/api-client';
import { formatDateOnlyPtBr } from '../../lib/formatDate';
import { enqueueChamadaOffline } from '../../lib/offline-celula-db';
import { dashboardApi, PeriodoDashboard } from './dashboardApi';

export function DashboardCelulaPage() {
  const { id: paramCelulaId } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const [periodo, setPeriodo] = useState<PeriodoDashboard>('30d');
  const [selectedCelulaId, setSelectedCelulaId] = useState<string>(paramCelulaId ?? '');
  const [chamadaOpen, setChamadaOpen] = useState(false);
  const [tema, setTema] = useState('');
  const [visitantes, setVisitantes] = useState('0');
  const [presencasMap, setPresencasMap] = useState<Record<string, boolean>>({});
  const [feedback, setFeedback] = useState<string | null>(null);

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

  const membrosQuery = useQuery({
    queryKey: ['celulas', activeCelulaId, 'membros'],
    queryFn: () =>
      apiFetch<{ data: Array<{ pessoa_id: string; nome_completo: string }> }>(
        `/celulas/${activeCelulaId}/membros`
      ),
    enabled: Boolean(activeCelulaId) && chamadaOpen,
  });

  const d = dashQuery.data?.data;

  const handleSalvarChamada = async () => {
    if (!activeCelulaId) return;
    const membros = membrosQuery.data?.data ?? [];
    const payload = {
      local_id: crypto.randomUUID(),
      celula_id: activeCelulaId,
      data_reuniao: new Date().toISOString().slice(0, 10),
      tema: tema.trim() || null,
      qtd_visitantes: Number(visitantes || 0),
      presencas: membros.map((m) => ({
        pessoa_id: m.pessoa_id,
        presente: presencasMap[m.pessoa_id] ?? true,
      })),
      criado_em: new Date().toISOString(),
    };

    if (!navigator.onLine) {
      await enqueueChamadaOffline(payload);
      setChamadaOpen(false);
      setFeedback('Chamada salva no dispositivo (modo offline) — será sincronizada ao reconectar.');
      return;
    }

    try {
      await apiFetch(`/celulas/${activeCelulaId}/reunioes/sync`, {
        method: 'POST',
        body: JSON.stringify({ reunioes: [payload] }),
      });
      setChamadaOpen(false);
      setFeedback('Frequência registrada com sucesso!');
      void qc.invalidateQueries({ queryKey: ['dashboard', 'celula', activeCelulaId] });
    } catch {
      await enqueueChamadaOffline(payload);
      setChamadaOpen(false);
      setFeedback('Sem conexão estável — chamada salva offline para sincronização automática.');
    }
  };

  return (
    <div className="space-y-4 pb-20">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            {d?.celula?.nome ?? 'Dashboard da Célula'}
          </h2>
          <p className="text-xs text-slate-500">
            Status: {d?.celula?.status ?? '-'} ·{' '}
            {d?.celula?.dias_sem_reuniao !== null && d?.celula?.dias_sem_reuniao !== undefined
              ? `${d.celula.dias_sem_reuniao} dia(s) desde última reunião`
              : 'Sem reuniões registradas'}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {!paramCelulaId && (celulasQuery.data?.data.length ?? 0) > 1 && (
            <select
              value={activeCelulaId}
              onChange={(e) => setSelectedCelulaId(e.target.value)}
              className="min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
            >
              {(celulasQuery.data?.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>{c.nome}</option>
              ))}
            </select>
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

      {feedback && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs sm:text-sm text-emerald-800">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-white p-4 border border-slate-200">
          <p className="text-xs text-slate-500">Assiduidade da Célula</p>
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
              <Bar dataKey="presentes" name="Presentes" stackId="a" fill="#1E3A8A" />
              <Bar dataKey="visitantes" name="Visitantes" stackId="a" fill="#10B981" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="rounded-2xl bg-white p-4 border border-slate-200 space-y-2">
        <h3 className="text-sm font-semibold text-slate-900">Radar de Evasão da Célula</h3>
        {(d?.radar_evasao ?? []).map((r) => (
          <div key={r.pessoa_id} className="py-2 border-b border-slate-100 flex items-center justify-between gap-2 text-sm">
            <div>
              <p className="font-medium text-slate-900">{r.nome_completo}</p>
              <p className="text-xs text-slate-500">
                {r.faltas_consecutivas} faltas consecutivas ({r.nivel_alerta})
              </p>
            </div>
            {r.telefone && (
              <a
                href={`https://wa.me/${r.telefone.replace(/\D/g, '')}`}
                target="_blank"
                rel="noreferrer"
                className="min-h-[44px] inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 text-xs font-medium text-white"
              >
                <MessageCircle className="h-4 w-4" /> WhatsApp
              </a>
            )}
          </div>
        ))}
        {(d?.radar_evasao ?? []).length === 0 && (
          <p className="text-xs text-slate-500">Nenhum membro com 3+ faltas consecutivas.</p>
        )}
      </div>

      {/* CTA fixo mobile-first */}
      {activeCelulaId && (
        <div className="fixed bottom-20 md:bottom-6 right-4 z-30">
          <button
            type="button"
            onClick={() => setChamadaOpen(true)}
            className="min-h-[48px] inline-flex items-center gap-2 rounded-2xl bg-primary px-5 text-sm font-semibold text-white shadow-lg"
          >
            <Plus className="h-5 w-5" /> Lançar Frequência Hoje
          </button>
        </div>
      )}

      {chamadaOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 space-y-3 max-h-[85vh] overflow-y-auto">
            <h3 className="text-base font-semibold">Lançar Frequência Hoje</h3>
            <input
              type="text"
              placeholder="Tema do encontro (opcional)"
              value={tema}
              onChange={(e) => setTema(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
            />
            <input
              type="number"
              min="0"
              placeholder="Qtd. visitantes"
              value={visitantes}
              onChange={(e) => setVisitantes(e.target.value)}
              className="w-full min-h-[44px] rounded-xl border border-slate-200 px-3 text-sm"
            />
            <div className="space-y-1.5">
              {(membrosQuery.data?.data ?? []).map((m) => {
                const checked = presencasMap[m.pessoa_id] ?? true;
                return (
                  <label
                    key={m.pessoa_id}
                    className="min-h-[44px] flex items-center justify-between rounded-xl border border-slate-200 px-3 text-sm"
                  >
                    <span>{m.nome_completo}</span>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) =>
                        setPresencasMap((prev) => ({ ...prev, [m.pessoa_id]: e.target.checked }))
                      }
                      className="h-5 w-5"
                    />
                  </label>
                );
              })}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setChamadaOpen(false)}
                className="min-h-[44px] rounded-xl border border-slate-200 px-4 text-sm"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleSalvarChamada()}
                className="min-h-[44px] rounded-xl bg-primary px-4 text-sm font-medium text-white"
              >
                Salvar Chamada
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
