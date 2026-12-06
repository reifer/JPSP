import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, BellRing, CheckCheck, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { apiFetch } from '../../lib/api-client';
import { isPushSupported, subscribePushNotifications } from '../../lib/push-notifications';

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
  const navigate = useNavigate();
  const queryClient = useQueryClient();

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

  async function handleEnablePush() {
    const ok = await subscribePushNotifications();
    setPushStatus(ok ? 'active' : 'denied');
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
          <div className="fixed bottom-0 left-0 right-0 z-50 md:absolute md:bottom-auto md:left-auto md:right-0 md:top-12 md:w-96 rounded-t-2xl md:rounded-2xl bg-white border border-slate-200 shadow-xl flex flex-col max-h-[80vh]">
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

            {isPushSupported() && pushStatus !== 'active' && (
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-100">
                <button
                  type="button"
                  onClick={() => void handleEnablePush()}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-3 py-2 text-xs font-medium text-white"
                >
                  <BellRing className="h-4 w-4" />
                  Ativar Notificações no Celular
                </button>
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
