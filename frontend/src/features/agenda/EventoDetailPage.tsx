import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { QrCode, RefreshCw, UserCheck } from 'lucide-react';
import { useParams } from 'react-router-dom';
import {
  clearSyncedCheckins,
  enqueueOfflineCheckin,
  listPendingCheckinsByEvento,
  OFFLINE_QUEUE_CHANGED_EVENT,
} from '../../lib/offline-db';
import {
  checkinOnline,
  getEvento,
  listInscricoesEvento,
  syncCheckinsOffline,
} from './agendaApi';

export function EventoDetailPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const [codigoInput, setCodigoInput] = useState('');
  const [pendingCount, setPendingCount] = useState(0);
  const [feedback, setFeedback] = useState<string | null>(null);

  const { data: eventoData } = useQuery({
    queryKey: ['agenda', 'evento', id],
    queryFn: () => getEvento(id!),
    enabled: Boolean(id),
  });

  const { data: inscricoesData } = useQuery({
    queryKey: ['agenda', 'inscricoes', id],
    queryFn: () => listInscricoesEvento(id!),
    enabled: Boolean(id),
  });

  async function refreshPending() {
    if (!id) return;
    try {
      const list = await listPendingCheckinsByEvento(id);
      setPendingCount(list.length);
    } catch {
      setPendingCount(0);
    }
  }

  useEffect(() => {
    void refreshPending();
    const onQueueChanged = () => {
      void refreshPending();
      if (id) {
        void qc.invalidateQueries({ queryKey: ['agenda', 'inscricoes', id] });
      }
    };
    window.addEventListener(OFFLINE_QUEUE_CHANGED_EVENT, onQueueChanged);
    return () => {
      window.removeEventListener(OFFLINE_QUEUE_CHANGED_EVENT, onQueueChanged);
    };
  }, [id, qc]);

  const syncMut = useMutation({
    mutationFn: async () => {
      const pending = await listPendingCheckinsByEvento(id!);
      if (pending.length === 0) return null;
      const res = await syncCheckinsOffline(
        id!,
        pending.map((p) => ({ codigo_checkin: p.codigo_checkin, checkin_em: p.checkin_em }))
      );
      await clearSyncedCheckins(pending.map((p) => p.local_id));
      return res;
    },
    onSuccess: (res) => {
      if (res) {
        setFeedback(`Sincronizado: ${res.data.processados} novos check-ins.`);
      }
      void refreshPending();
      void qc.invalidateQueries({ queryKey: ['agenda', 'inscricoes', id] });
    },
  });

  async function handleCheckin() {
    if (!codigoInput.trim() || !id) return;
    const codigo = codigoInput.trim();
    setFeedback(null);

    const saveOfflineCheckin = async () => {
      try {
        await enqueueOfflineCheckin({
          local_id: crypto.randomUUID(),
          evento_id: id,
          codigo_checkin: codigo,
          checkin_em: new Date().toISOString(),
        });
        setCodigoInput('');
        setFeedback('Sem internet: check-in salvo na fila offline (IndexedDB).');
        await refreshPending();
      } catch (err) {
        setFeedback(
          err instanceof Error ? err.message : 'Erro ao salvar check-in na fila offline.'
        );
      }
    };

    if (!navigator.onLine) {
      await saveOfflineCheckin();
      return;
    }

    try {
      await checkinOnline(id, codigo);
      setCodigoInput('');
      setFeedback('Check-in confirmado!');
      void qc.invalidateQueries({ queryKey: ['agenda', 'inscricoes', id] });
    } catch (err) {
      if (!navigator.onLine || err instanceof TypeError) {
        await saveOfflineCheckin();
        return;
      }
      setFeedback(err instanceof Error ? err.message : 'Erro no check-in');
    }
  }

  const ev = eventoData?.data;
  if (!ev) return <p className="text-sm text-slate-500 py-8 text-center">Carregando evento...</p>;

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-white p-5 border border-slate-200 space-y-1">
        <h2 className="text-lg font-semibold text-slate-900">{ev.titulo}</h2>
        <p className="text-xs text-slate-500">
          {new Date(ev.inicio_em).toLocaleString('pt-BR')} • {ev.vagas_ocupadas} inscritos • {ev.total_checkins} check-ins
        </p>
      </div>

      <div className="rounded-2xl bg-white p-5 border border-slate-200 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-slate-900 inline-flex items-center gap-2">
            <QrCode className="h-5 w-5 text-primary" /> Credenciamento / Check-in Offline-First
          </h3>
          {pendingCount > 0 && (
            <button
              type="button"
              onClick={() => syncMut.mutate()}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3 text-xs font-semibold text-slate-950"
            >
              <RefreshCw className="h-4 w-4" /> Sincronizar ({pendingCount})
            </button>
          )}
        </div>

        {feedback && <p className="text-sm text-primary font-medium">{feedback}</p>}

        <div className="flex gap-2">
          <input
            value={codigoInput}
            onChange={(e) => setCodigoInput(e.target.value)}
            placeholder="Digite ou leia o código QR..."
            className="flex-1 min-h-[44px] rounded-xl border border-slate-300 px-3 text-sm"
          />
          <button
            type="button"
            onClick={() => void handleCheckin()}
            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-medium text-white"
          >
            <UserCheck className="h-4 w-4" /> Validar
          </button>
        </div>
      </div>

      <div className="rounded-2xl bg-white border border-slate-200 divide-y divide-slate-100">
        {(inscricoesData?.data ?? []).map((i) => (
          <div key={i.id} className="p-4 flex items-center justify-between text-sm">
            <div>
              <p className="font-medium text-slate-900">{i.nome_completo ?? i.visitante_nome}</p>
              <p className="text-xs text-slate-500">
                {i.igreja_nome} • Código: <span className="font-mono">{i.codigo_checkin}</span>
              </p>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                i.checkin_em ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'
              }`}
            >
              {i.checkin_em ? 'Presente' : i.status_inscricao}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
