import { useEffect, useState } from 'react';
import { RefreshCw, WifiOff } from 'lucide-react';
import {
  getOfflineQueueCounts,
  OFFLINE_QUEUE_CHANGED_EVENT,
  setupOfflineAutoSync,
  syncAllOfflineQueues,
} from '../../lib/offline-db';

function formatPendingSummary(chamadas: number, checkins: number): string {
  if (chamadas > 0 && checkins > 0) {
    return `${chamadas} chamada(s) e ${checkins} check-in(s)`;
  }
  if (chamadas > 0) {
    return `${chamadas} chamada(s)`;
  }
  return `${checkins} check-in(s)`;
}

export function OfflineSyncBanner() {
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [counts, setCounts] = useState({ chamadas: 0, checkins: 0, total: 0 });
  const [syncing, setSyncing] = useState(false);

  const refreshCount = async () => {
    try {
      const next = await getOfflineQueueCounts();
      setCounts(next);
    } catch {
      setCounts({ chamadas: 0, checkins: 0, total: 0 });
    }
  };

  useEffect(() => {
    void refreshCount();
    const cleanupAuto = setupOfflineAutoSync();
    const onOnline = () => {
      setIsOnline(true);
      void refreshCount();
    };
    const onOffline = () => setIsOnline(false);
    const onQueueChanged = () => void refreshCount();

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener(OFFLINE_QUEUE_CHANGED_EVENT, onQueueChanged);
    return () => {
      cleanupAuto();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener(OFFLINE_QUEUE_CHANGED_EVENT, onQueueChanged);
    };
  }, []);

  if (isOnline && counts.total === 0) return null;

  const summary = formatPendingSummary(counts.chamadas, counts.checkins);

  return (
    <div
      role="status"
      className="bg-amber-500 text-slate-950 px-4 py-2 text-xs sm:text-sm font-medium flex flex-wrap items-center justify-center gap-3"
    >
      {!isOnline && <WifiOff className="h-4 w-4 shrink-0" />}
      <span>
        {!isOnline
          ? `Modo offline ativo${counts.total > 0 ? ` — ${summary} aguardando conexão` : ' — chamadas e check-ins serão sincronizados ao reconectar.'}`
          : `${summary} pendente(s) de sincronização.`}
      </span>
      {isOnline && counts.total > 0 && (
        <button
          type="button"
          disabled={syncing}
          onClick={async () => {
            setSyncing(true);
            try {
              await syncAllOfflineQueues();
              await refreshCount();
            } finally {
              setSyncing(false);
            }
          }}
          className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-3 text-xs font-semibold text-white"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
          Sincronizar Agora
        </button>
      )}
    </div>
  );
}
