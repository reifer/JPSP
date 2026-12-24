import { apiFetch } from './api-client';

const PUSH_OPT_OUT_KEY = 'jpsp_push_opt_out';
const PUSH_AUTO_PROMPTED_KEY = 'jpsp_push_auto_prompted';

function isPwaStandaloneOrMobile(): boolean {
  if (typeof window === 'undefined') return false;
  const standaloneMedia = window.matchMedia?.('(display-mode: standalone)')?.matches;
  const iosStandalone = (navigator as { standalone?: boolean }).standalone === true;
  const mobileUa = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  return Boolean(standaloneMedia || iosStandalone || mobileUa);
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

async function getReadyServiceWorkerRegistration(
  timeoutMs = 8000
): Promise<ServiceWorkerRegistration> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(
            new Error(
              'Serviço de notificações indisponível no momento. Recarregue a página e tente novamente.'
            )
          );
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

export async function getCurrentPushSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  try {
    const registration = await getReadyServiceWorkerRegistration(3000);
    return await registration.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function subscribePushNotifications(): Promise<boolean> {
  if (!isPushSupported()) {
    throw new Error('Este navegador não suporta notificações push.');
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return false;

  const { public_key } = await apiFetch<{ public_key: string }>('/notificacoes/vapid-public-key');
  if (!public_key) {
    throw new Error('Chave pública VAPID não configurada no servidor.');
  }

  const registration = await getReadyServiceWorkerRegistration(8000);
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    const applicationServerKey = urlBase64ToUint8Array(public_key);
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: applicationServerKey.buffer as ArrayBuffer,
    });
  }

  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
    throw new Error('Assinatura push incompleta retornada pelo navegador.');
  }

  await apiFetch('/notificacoes/push/subscribe', {
    method: 'POST',
    body: JSON.stringify({
      endpoint: json.endpoint,
      keys: {
        p256dh: json.keys.p256dh,
        auth: json.keys.auth,
      },
      dispositivo_nome: navigator.platform || 'WebApp PWA',
    }),
  });

  try {
    localStorage.removeItem(PUSH_OPT_OUT_KEY);
  } catch {
    // ignore storage errors
  }

  return true;
}

export async function unsubscribePushNotifications(options?: {
  persistOptOut?: boolean;
  notifyBackend?: boolean;
}): Promise<boolean> {
  const persistOptOut = options?.persistOptOut ?? true;
  const notifyBackend = options?.notifyBackend ?? true;

  if (persistOptOut) {
    try {
      localStorage.setItem(PUSH_OPT_OUT_KEY, 'true');
    } catch {
      // ignore storage errors
    }
  } else {
    try {
      sessionStorage.removeItem(PUSH_AUTO_PROMPTED_KEY);
    } catch {
      // ignore storage errors
    }
  }

  const subscription = await getCurrentPushSubscription();
  if (subscription) {
    if (notifyBackend) {
      try {
        await apiFetch(
          '/notificacoes/push/unsubscribe',
          {
            method: 'POST',
            body: JSON.stringify({ endpoint: subscription.endpoint }),
          },
          false
        );
      } catch {
        // ignore backend error so local unsubscribe still completes
      }
    }
    await subscription.unsubscribe();
  }

  return true;
}

export async function initPushNotificationState(options?: {
  forceAutoPrompt?: boolean;
}): Promise<'active' | 'idle' | 'denied'> {
  if (!isPushSupported()) return 'idle';
  if (Notification.permission === 'denied') return 'denied';

  let optedOut = false;
  try {
    optedOut = localStorage.getItem(PUSH_OPT_OUT_KEY) === 'true';
  } catch {
    optedOut = false;
  }

  try {
    const existing = await getCurrentPushSubscription();

    if (Notification.permission === 'granted') {
      if (existing) return 'active';
      if (!optedOut) {
        const ok = await subscribePushNotifications();
        return ok ? 'active' : 'idle';
      }
      return 'idle';
    }

    if (Notification.permission === 'default' && !optedOut) {
      let alreadyPrompted = false;
      try {
        alreadyPrompted = sessionStorage.getItem(PUSH_AUTO_PROMPTED_KEY) === 'true';
      } catch {
        alreadyPrompted = false;
      }

      if (options?.forceAutoPrompt === true || (isPwaStandaloneOrMobile() && !alreadyPrompted)) {
        try {
          sessionStorage.setItem(PUSH_AUTO_PROMPTED_KEY, 'true');
        } catch {
          // ignore storage errors
        }
        const ok = await subscribePushNotifications();
        if (ok) return 'active';
        return (Notification.permission as NotificationPermission) === 'denied' ? 'denied' : 'idle';
      }
    }
  } catch {
    return (Notification.permission as NotificationPermission) === 'denied' ? 'denied' : 'idle';
  }

  return 'idle';
}
