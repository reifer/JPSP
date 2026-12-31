import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, QrCode, RefreshCw, Ticket, UserCheck, XCircle } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/FeedbackStates';
import { formatEnumLabel, STATUS_INSCRICAO_LABELS } from '../../lib/enum-labels';
import {
  clearSyncedCheckins,
  enqueueOfflineCheckin,
  listPendingCheckinsByEvento,
  OFFLINE_QUEUE_CHANGED_EVENT,
} from '../../lib/offline-db';
import { isAdminRole, useOptionalAuth } from '../../lib/rbac';
import {
  cancelarInscricaoEvento,
  checkinOnline,
  createInscricaoLote,
  getEvento,
  InscricaoItem,
  listInscricoesEvento,
  syncCheckinsOffline,
} from './agendaApi';

export function EventoDetailPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const auth = useOptionalAuth();
  const [codigoInput, setCodigoInput] = useState('');
  const [pendingCount, setPendingCount] = useState(0);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  const [inscricaoFeedback, setInscricaoFeedback] = useState<string | null>(null);
  const [inscricaoError, setInscricaoError] = useState<string | null>(null);
  const [localMinhaInscricao, setLocalMinhaInscricao] = useState<InscricaoItem | null | undefined>(
    undefined
  );

  const papel = auth ? (auth.contextoAtivo?.papel_codigo ?? 'MEMBRO') : 'ADMIN_LOCAL';
  const designacoes = auth?.contextoAtivo?.designacoes ?? [];
  const isAdmin = isAdminRole(papel);
  const canCheckin = auth === null ? true : isAdmin || papel === 'LIDER_CELULA';
  const isFullInscricoesReader =
    auth === null ? true : isAdmin || designacoes.includes('FINANCEIRO');

  const eventoQuery = useQuery({
    queryKey: ['agenda', 'evento', id],
    queryFn: () => getEvento(id!),
    enabled: Boolean(id),
  });
  const eventoData = eventoQuery.data;

  const ev = eventoData?.data;
  const canListInscricoes =
    isFullInscricoesReader ||
    (papel === 'LIDER_CELULA' && (!ev || ev.status === 'PUBLICADO'));

  const { data: inscricoesData } = useQuery({
    queryKey: ['agenda', 'inscricoes', id],
    queryFn: () => listInscricoesEvento(id!),
    enabled: Boolean(id) && canListInscricoes,
  });

  async function refreshPending() {
    if (!id || !canCheckin) return;
    try {
      const list = await listPendingCheckinsByEvento(id);
      setPendingCount(list.length);
    } catch {
      setPendingCount(0);
    }
  }

  useEffect(() => {
    setLocalMinhaInscricao(undefined);
  }, [id]);

  useEffect(() => {
    void refreshPending();
    const onQueueChanged = () => {
      void refreshPending();
      if (id && canListInscricoes) {
        void qc.invalidateQueries({ queryKey: ['agenda', 'inscricoes', id] });
      }
    };
    window.addEventListener(OFFLINE_QUEUE_CHANGED_EVENT, onQueueChanged);
    return () => {
      window.removeEventListener(OFFLINE_QUEUE_CHANGED_EVENT, onQueueChanged);
    };
  }, [id, qc, canCheckin, canListInscricoes]);

  const inscreverMut = useMutation({
    mutationFn: () => createInscricaoLote(id!, [auth!.usuario!.pessoa_id]),
    onSuccess: (res) => {
      setInscricaoError(null);
      const created = res?.data?.[0] ?? null;
      if (created) {
        setLocalMinhaInscricao(created);
      }
      setInscricaoFeedback('Inscrição realizada com sucesso!');
      void qc.invalidateQueries({ queryKey: ['agenda', 'evento', id] });
      if (canListInscricoes) {
        void qc.invalidateQueries({ queryKey: ['agenda', 'inscricoes', id] });
      }
    },
    onError: (err: Error) => {
      setInscricaoFeedback(null);
      setInscricaoError(err.message || 'Não foi possível realizar a inscrição.');
    },
  });

  const cancelarMut = useMutation({
    mutationFn: (inscricaoId: string) => cancelarInscricaoEvento(id!, inscricaoId),
    onSuccess: (_res, canceledId) => {
      setInscricaoError(null);
      if (minhaInscricao?.id === canceledId) {
        setLocalMinhaInscricao(null);
        setInscricaoFeedback('Inscrição cancelada.');
      }
      void qc.invalidateQueries({ queryKey: ['agenda', 'evento', id] });
      if (canListInscricoes) {
        void qc.invalidateQueries({ queryKey: ['agenda', 'inscricoes', id] });
      }
    },
    onError: (err: Error) => {
      setInscricaoFeedback(null);
      setInscricaoError(err.message || 'Não foi possível cancelar a inscrição.');
    },
  });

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
        setFeedback({
          type: 'success',
          text: `Sincronizado: ${res.data.processados} novos check-ins.`,
        });
      }
      void refreshPending();
      if (canListInscricoes) {
        void qc.invalidateQueries({ queryKey: ['agenda', 'inscricoes', id] });
      }
    },
    onError: (err: Error) => {
      setFeedback({
        type: 'error',
        text: err.message || 'Erro ao sincronizar check-ins offline.',
      });
    },
  });

  async function handleCheckin() {
    if (!codigoInput.trim() || !id || !canCheckin) return;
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
        setFeedback({
          type: 'info',
          text: 'Sem internet: check-in salvo na fila offline (IndexedDB).',
        });
        await refreshPending();
      } catch (err) {
        setFeedback({
          type: 'error',
          text: err instanceof Error ? err.message : 'Erro ao salvar check-in na fila offline.',
        });
      }
    };

    if (!navigator.onLine) {
      await saveOfflineCheckin();
      return;
    }

    try {
      await checkinOnline(id, codigo);
      setCodigoInput('');
      setFeedback({ type: 'success', text: 'Check-in confirmado!' });
      if (canListInscricoes) {
        void qc.invalidateQueries({ queryKey: ['agenda', 'inscricoes', id] });
      }
    } catch (err) {
      if (!navigator.onLine || err instanceof TypeError) {
        await saveOfflineCheckin();
        return;
      }
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro no check-in',
      });
    }
  }

  if (eventoQuery.isLoading) return <LoadingState label="Carregando evento..." />;
  if (eventoQuery.isError) {
    return (
      <ErrorState
        title="Não foi possível carregar o evento."
        error={eventoQuery.error}
        onRetry={() => void eventoQuery.refetch()}
      />
    );
  }
  if (!ev) return <EmptyState title="Evento não encontrado." />;

  const pessoaIdUsuario = auth?.usuario?.pessoa_id ?? null;
  const minhaInscricaoFromList = pessoaIdUsuario
    ? (inscricoesData?.data ?? []).find(
        (i) => i.pessoa_id === pessoaIdUsuario && i.status_inscricao !== 'CANCELADA'
      ) ?? null
    : null;
  const minhaInscricao =
    localMinhaInscricao !== undefined
      ? localMinhaInscricao
      : ev.minha_inscricao && ev.minha_inscricao.status_inscricao !== 'CANCELADA'
      ? ev.minha_inscricao
      : minhaInscricaoFromList;

  const canSelfRegister =
    Boolean(pessoaIdUsuario) &&
    Boolean(auth?.contextoAtivo?.igreja_id) &&
    ev.status === 'PUBLICADO';

  return (
    <div className="space-y-4">
      <nav aria-label="Breadcrumb" className="text-xs text-slate-500 flex items-center gap-1.5">
        <Link to="/agenda" className="hover:text-primary font-medium">
          Agenda
        </Link>
        <span>/</span>
        <Link to="/agenda/eventos" className="hover:text-primary font-medium">
          Eventos
        </Link>
        <span>/</span>
        <span className="text-slate-700 font-medium">Detalhes</span>
      </nav>
      <div className="rounded-2xl bg-white p-5 border border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-slate-900">{ev.titulo}</h2>
          <p className="text-xs text-slate-500">
            {new Date(ev.inicio_em).toLocaleString('pt-BR')} • {ev.vagas_ocupadas} inscritos • {ev.total_checkins} check-ins
          </p>
        </div>
        <Link
          to="/agenda/eventos"
          className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 text-sm font-medium text-slate-700"
        >
          <ArrowLeft className="h-4 w-4" /> Voltar
        </Link>
      </div>

      {auth !== null && (ev.status === 'PUBLICADO' || Boolean(minhaInscricao)) && (
        <div className="rounded-2xl bg-white p-5 border border-slate-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-semibold text-slate-900 inline-flex items-center gap-2">
              <Ticket className="h-5 w-5 text-primary" /> Minha Inscrição
            </h3>
            {minhaInscricao ? (
              <span
                className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                  minhaInscricao.checkin_em
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-primary/10 text-primary'
                }`}
              >
                {minhaInscricao.checkin_em
                  ? 'Presente'
                  : formatEnumLabel(STATUS_INSCRICAO_LABELS, minhaInscricao.status_inscricao)}
              </span>
            ) : (
              <span className="text-xs text-slate-500">
                {ev.pago ? `Valor: R$ ${Number(ev.valor_inscricao || 0).toFixed(2).replace('.', ',')}` : 'Gratuito'}
              </span>
            )}
          </div>

          {inscricaoFeedback && (
            <p role="status" className="text-sm text-emerald-700 font-medium">
              {inscricaoFeedback}
            </p>
          )}
          {inscricaoError && (
            <p role="alert" className="text-sm text-red-700 font-medium">
              {inscricaoError}
            </p>
          )}

          {minhaInscricao ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 border border-slate-200 p-3.5">
              <div>
                <p className="text-xs text-slate-500">Código de check-in</p>
                <p
                  data-testid="meu-codigo-checkin"
                  className="text-base font-mono font-bold tracking-wider text-slate-900"
                >
                  {minhaInscricao.codigo_checkin}
                </p>
              </div>
              {!minhaInscricao.checkin_em && (
                <button
                  type="button"
                  disabled={cancelarMut.isPending}
                  onClick={() => cancelarMut.mutate(minhaInscricao.id)}
                  className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-white px-4 text-sm font-medium text-red-700 disabled:opacity-50"
                >
                  <XCircle className="h-4 w-4" />
                  {cancelarMut.isPending ? 'Cancelando...' : 'Cancelar inscrição'}
                </button>
              )}
            </div>
          ) : canSelfRegister ? (
            <button
              type="button"
              disabled={inscreverMut.isPending}
              onClick={() => inscreverMut.mutate()}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-white disabled:opacity-50"
            >
              <Ticket className="h-4 w-4" />
              {inscreverMut.isPending ? 'Inscrevendo...' : 'Inscrever-se'}
            </button>
          ) : papel === 'ADMIN_GLOBAL' && !auth.contextoAtivo?.igreja_id ? (
            <p className="text-xs text-slate-500">
              Selecione uma igreja local no topo para realizar inscrição.
            </p>
          ) : null}
        </div>
      )}

      {canCheckin && (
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

          {feedback && (
            <p
              role={feedback.type === 'error' ? 'alert' : 'status'}
              className={`rounded-xl border px-3 py-2 text-sm font-medium ${
                feedback.type === 'error'
                  ? 'bg-red-50 border-red-200 text-red-700'
                  : feedback.type === 'info'
                  ? 'bg-amber-50 border-amber-200 text-amber-800'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}
            >
              {feedback.text}
            </p>
          )}

          <div className="flex gap-2">
            <label htmlFor="evento-checkin-codigo" className="sr-only">
              Código QR de check-in
            </label>
            <input
              id="evento-checkin-codigo"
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
              <UserCheck className="h-4 w-4" aria-hidden="true" /> Validar
            </button>
          </div>
        </div>
      )}

      {canListInscricoes && (
        <div className="rounded-2xl bg-white border border-slate-200 divide-y divide-slate-100">
          {(inscricoesData?.data ?? []).map((i) => (
            <div key={i.id} className="p-4 flex flex-wrap items-center justify-between gap-2 text-sm">
              <div>
                <p className="font-medium text-slate-900">{i.nome_completo ?? i.visitante_nome}</p>
                <p className="text-xs text-slate-500">
                  {i.igreja_nome} • Código: <span className="font-mono">{i.codigo_checkin}</span>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                    i.checkin_em ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  {i.checkin_em
                    ? 'Presente'
                    : formatEnumLabel(STATUS_INSCRICAO_LABELS, i.status_inscricao)}
                </span>
                {isAdmin && i.status_inscricao !== 'CANCELADA' && !i.checkin_em && (
                  <button
                    type="button"
                    disabled={cancelarMut.isPending}
                    onClick={() => cancelarMut.mutate(i.id)}
                    className="min-h-[44px] px-3 rounded-xl border border-red-200 text-xs font-medium text-red-700"
                    aria-label={`Cancelar inscrição de ${i.nome_completo ?? i.visitante_nome ?? 'participante'}`}
                  >
                    Cancelar
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
