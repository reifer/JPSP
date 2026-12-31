import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, BellOff, BellRing, CheckCheck, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { apiFetch } from '../../lib/api-client';
import {
  initPushNotificationState,
  isPushSupported,
  subscribePushNotifications,
  unsubscribePushNotifications,
} from '../../lib/push-notifications';

interface NotificacaoItem {
  id: string;
  tipo: string;
  titulo: string;
  mensagem: string;
  url_destino: string | null;
  lida: boolean;
  created_at: string;
}

interface NotificacoesResponse {
  data: NotificacaoItem[];
  total: number;
  total_nao_lidas: number;
}

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [pushStatus, setPushStatus] = useState<'idle' | 'active' | 'denied'>('idle');
  const [pushLoading, setPushLoading] = useState(false);
  const [pushFeedback, setPushFeedback] = useState<{
    type: 'success' | 'error' | 'warning';
    text: string;
  } | null>(null);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  useEffect(() => {
    let mounted = true;
    void initPushNotificationState().then((status) => {
      if (mounted) setPushStatus(status);
    });

    const onAppInstalled = () => {
      void initPushNotificationState({ forceAutoPrompt: true }).then((status) => {
        if (mounted) setPushStatus(status);
      });
    };

    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      mounted = false;
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  const { data } = useQuery({
    queryKey: ['notificacoes', 'list'],
    queryFn: () => apiFetch<NotificacoesResponse>('/notificacoes?per_page=15'),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/notificacoes/${id}/lida`, { method: 'PATCH' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notificacoes'] });
    },
  });

  const markAllMutation = useMutation({
    mutationFn: () =>
      apiFetch('/notificacoes/marcar-todas-lidas', { method: 'PATCH' }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notificacoes'] });
    },
  });

  async function handleTogglePush() {
    setPushLoading(true);
    setPushFeedback(null);
    const wasActive = pushStatus === 'active';
    try {
      if (wasActive) {
        await unsubscribePushNotifications();
        setPushStatus('idle');
        setPushFeedback({
          type: 'success',
          text: 'Notificações desabilitadas neste dispositivo.',
        });
      } else {
        const ok = await subscribePushNotifications();
        if (ok) {
          setPushStatus('active');
          setPushFeedback({
            type: 'success',
            text: 'Notificações habilitadas com sucesso neste dispositivo.',
          });
        } else {
          const denied =
            typeof Notification !== 'undefined' && Notification.permission === 'denied';
          setPushStatus(denied ? 'denied' : 'idle');
          setPushFeedback({
            type: 'warning',
            text: denied
              ? 'Permissão de notificação bloqueada no navegador. Libere nas configurações do site para habilitar.'
              : 'Permissão de notificação não concedida. Clique novamente e permita no navegador.',
          });
        }
      }
    } catch (err) {
      setPushStatus(wasActive ? 'active' : 'idle');
      setPushFeedback({
        type: 'error',
        text:
          err instanceof Error && err.message
            ? err.message
            : 'Não foi possível atualizar a configuração de notificações.',
      });
    } finally {
      setPushLoading(false);
    }
  }

  const totalNaoLidas = data?.total_nao_lidas ?? 0;
  const items = data?.data ?? [];

  return (
    <div className="relative">
      <button
        type="button"
        aria-label="Notificações"
        onClick={() => setOpen((prev) => !prev)}
        className="relative min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100"
      >
        <Bell className="h-5 w-5" />
        {totalNaoLidas > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1 rounded-full bg-red-600 text-white text-[11px] font-bold flex items-center justify-center">
            {totalNaoLidas > 99 ? '99+' : totalNaoLidas}
          </span>
        )}
      </button>

      {open && (
        <>
          <div
            className="fixed inset-0 z-40 bg-slate-900/30 md:bg-transparent"
            onClick={() => setOpen(false)}
          />
          <div className="fixed bottom-0 left-0 right-0 z-50 md:absolute md:bottom-auto md:left-auto md:right-0 md:top-12 md:w-96 rounded-t-2xl md:rounded-2xl bg-white border border-slate-200 shadow-xl flex flex-col max-h-[80vh] pb-[env(safe-area-inset-bottom)] md:pb-0">
            <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100">
              <span className="text-sm font-semibold text-slate-900">
                Notificações ({totalNaoLidas})
              </span>
              <div className="flex items-center gap-1">
                {totalNaoLidas > 0 && (
                  <button
                    type="button"
                    onClick={() => markAllMutation.mutate()}
                    className="min-h-[44px] px-2 text-xs font-medium text-primary inline-flex items-center gap-1"
                  >
                    <CheckCheck className="h-4 w-4" />
                    Ler todas
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Fechar notificações"
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-slate-500"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {isPushSupported() && (
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-100 space-y-1.5">
                <button
                  type="button"
                  disabled={pushLoading}
                  onClick={() => void handleTogglePush()}
                  className={`w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-medium transition disabled:opacity-60 ${
                    pushStatus === 'active'
                      ? 'bg-slate-200 text-slate-800 hover:bg-slate-300'
                      : 'bg-primary text-white hover:opacity-95'
                  }`}
                >
                  {pushLoading ? (
                    pushStatus === 'active' ? (
                      'Desabilitando...'
                    ) : (
                      'Habilitando...'
                    )
                  ) : pushStatus === 'active' ? (
                    <>
                      <BellOff className="h-4 w-4" />
                      Desabilitar Notificação
                    </>
                  ) : (
                    <>
                      <BellRing className="h-4 w-4" />
                      Habilitar Notificação
                    </>
                  )}
                </button>
                {pushFeedback && (
                  <p
                    role={pushFeedback.type === 'error' ? 'alert' : 'status'}
                    className={`text-[11px] text-center ${
                      pushFeedback.type === 'success'
                        ? 'text-emerald-700'
                        : pushFeedback.type === 'error'
                          ? 'text-red-700'
                          : 'text-amber-700'
                    }`}
                  >
                    {pushFeedback.text}
                  </p>
                )}
                {!pushFeedback && pushStatus === 'denied' && (
                  <p className="text-[11px] text-amber-700 text-center">
                    Permissão de notificação bloqueada no navegador. Libere nas configurações do site para habilitar.
                  </p>
                )}
              </div>
            )}

            <div className="overflow-y-auto divide-y divide-slate-100">
              {items.length === 0 ? (
                <p className="p-6 text-center text-sm text-slate-500">
                  Nenhuma notificação por enquanto.
                </p>
              ) : (
                items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (!item.lida) {
                        markReadMutation.mutate(item.id);
                      }
                      setOpen(false);
                      if (item.url_destino) {
                        navigate(item.url_destino);
                      }
                    }}
                    className={`w-full text-left px-4 py-3 min-h-[44px] hover:bg-slate-50 transition ${
                      item.lida ? 'bg-white' : 'bg-blue-50/50'
                    }`}
                  >
                    <p className="text-sm font-medium text-slate-900">{item.titulo}</p>
                    <p className="text-xs text-slate-600 mt-0.5 line-clamp-2">{item.mensagem}</p>
                  </button>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
