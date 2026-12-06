import { useEffect, useState } from 'react';
import { RefreshCw, WifiOff } from 'lucide-react';
import {
  listChamadasPendentes,
  setupOfflineCelulaAutoSync,
  syncChamadasPendentes,
} from '../../lib/offline-celula-db';

export function OfflineSyncBanner() {
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  const [pendingCount, setPendingCount] = useState(0);
  const [syncing, setSyncing] = useState(false);

  const refreshCount = async () => {
    try {
      const list = await listChamadasPendentes();
      setPendingCount(list.length);
    } catch {
      setPendingCount(0);
    }
  };

  useEffect(() => {
    void refreshCount();
    const cleanupAuto = setupOfflineCelulaAutoSync();
    const onOnline = () => {
      setIsOnline(true);
      void refreshCount();
    };
    const onOffline = () => setIsOnline(false);
    const onQueueChanged = () => void refreshCount();

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('jpsp:offline-queue-changed', onQueueChanged);
    return () => {
      cleanupAuto();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('jpsp:offline-queue-changed', onQueueChanged);
    };
  }, []);

  if (isOnline && pendingCount === 0) return null;

  return (
    <div
      role="status"
      className="bg-amber-500 text-slate-950 px-4 py-2 text-xs sm:text-sm font-medium flex flex-wrap items-center justify-center gap-3"
    >
      {!isOnline && <WifiOff className="h-4 w-4 shrink-0" />}
      <span>
        {!isOnline
          ? `Modo offline ativo${pendingCount > 0 ? ` — ${pendingCount} chamada(s) aguardando conexão` : ' — chamadas e check-ins serão sincronizados ao reconectar.'}`
          : `${pendingCount} chamada(s) pendente(s) de sincronização.`}
      </span>
      {isOnline && pendingCount > 0 && (
        <button
          type="button"
          disabled={syncing}
          onClick={async () => {
            setSyncing(true);
            await syncChamadasPendentes();
            await refreshCount();
            setSyncing(false);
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
