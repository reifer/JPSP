import { useEffect, useRef, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { registerSW } from 'virtual:pwa-register';

export const UPDATE_CHECK_THROTTLE_MS = 60_000;
export const UPDATE_CHECK_INTERVAL_MS = 30 * 60_000;

export function PwaUpdatePrompt() {
  const [needRefresh, setNeedRefresh] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [hasStickyActionBar, setHasStickyActionBar] = useState(false);

  const updateSWRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const lastCheckRef = useRef<number>(0);
  const hadControllerRef = useRef<boolean>(
    typeof navigator !== 'undefined' && Boolean(navigator.serviceWorker?.controller)
  );
  const userRequestedUpdateRef = useRef<boolean>(false);
  const reloadingRef = useRef<boolean>(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }

    const checkForUpdates = (force = false) => {
      if (!registrationRef.current) return;
      const now = Date.now();
      if (!force && now - lastCheckRef.current < UPDATE_CHECK_THROTTLE_MS) {
        return;
      }
      lastCheckRef.current = now;
      void registrationRef.current.update().catch(() => undefined);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkForUpdates();
      }
    };

    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        checkForUpdates();
      }
    };

    const onControllerChange = () => {
      if (reloadingRef.current) return;
      if (!userRequestedUpdateRef.current && !hadControllerRef.current) {
        return;
      }
      reloadingRef.current = true;
      window.location.reload();
    };

    updateSWRef.current = registerSW({
      immediate: true,
      onNeedRefresh() {
        setNeedRefresh(true);
      },
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        registrationRef.current = registration;
        lastCheckRef.current = Date.now();
      },
    });

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pageshow', onPageShow);
    navigator.serviceWorker?.addEventListener('controllerchange', onControllerChange);
    const intervalId = window.setInterval(() => checkForUpdates(), UPDATE_CHECK_INTERVAL_MS);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pageshow', onPageShow);
      navigator.serviceWorker?.removeEventListener('controllerchange', onControllerChange);
      window.clearInterval(intervalId);
    };
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined' || !document.body) return;
    const syncStickyBar = () => {
      setHasStickyActionBar(Boolean(document.querySelector('[data-sticky-action-bar="true"]')));
    };
    syncStickyBar();
    const observer = new MutationObserver(syncStickyBar);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  if (!needRefresh) {
    return null;
  }

  async function handleUpdate() {
    userRequestedUpdateRef.current = true;
    setUpdating(true);
    try {
      await updateSWRef.current?.(true);
    } catch {
      setUpdating(false);
    }
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed ${
        hasStickyActionBar
          ? 'bottom-[calc(9rem+env(safe-area-inset-bottom))] md:bottom-20'
          : 'bottom-[calc(4.5rem+env(safe-area-inset-bottom))] md:bottom-4'
      } right-4 left-4 md:left-auto z-50 max-w-md rounded-2xl bg-slate-900 text-white shadow-xl border border-slate-700 px-4 py-3 flex items-center justify-between gap-3`}
    >
      <div className="text-sm font-medium">Nova versão disponível</div>
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => void handleUpdate()}
          disabled={updating}
          className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${updating ? 'animate-spin' : ''}`} />
          {updating ? 'Atualizando...' : 'Atualizar'}
        </button>
        <button
          type="button"
          onClick={() => setNeedRefresh(false)}
          aria-label="Fechar aviso de atualização"
          className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-slate-300 hover:bg-slate-800 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
