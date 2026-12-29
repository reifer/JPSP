import { clientsClaim } from 'workbox-core';
import { precacheAndRoute, cleanupOutdatedCaches, createHandlerBoundToURL, PrecacheEntry } from 'workbox-precaching';
import { registerRoute, NavigationRoute } from 'workbox-routing';
import { NetworkOnly } from 'workbox-strategies';

declare const self: {
  __WB_MANIFEST: Array<PrecacheEntry | string>;
  location: { origin: string };
  registration: ServiceWorkerRegistration;
  clients: {
    matchAll: (options?: { type?: 'window'; includeUncontrolled?: boolean }) => Promise<Array<{ focus?: () => Promise<unknown>; navigate?: (url: string) => Promise<unknown> }>>;
    openWindow: (url: string) => Promise<unknown>;
  };
  skipWaiting: () => Promise<void>;
  addEventListener: (type: string, listener: (event: any) => void) => void;
};

export interface ParsedPushPayload {
  title: string;
  body: string;
  url: string;
  icon?: string;
  tag?: string;
}

export function resolveSameOriginUrl(rawUrl: unknown, origin: string): string {
  if (typeof rawUrl !== 'string') return '/';
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('//')) return '/';

  try {
    const parsed = new URL(trimmed, origin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '/';
    }
    if (parsed.origin !== origin) {
      return '/';
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}` || '/';
  } catch {
    return '/';
  }
}

export function parsePushEventData(
  data?: { json?: () => unknown; text?: () => string } | null
): ParsedPushPayload | null {
  if (!data) return null;

  try {
    const raw = typeof data.json === 'function' ? data.json() : null;
    if (raw && typeof raw === 'object') {
      const obj = raw as Record<string, unknown>;
      return {
        title: typeof obj.title === 'string' && obj.title.trim() ? obj.title : 'Lighthouse',
        body: typeof obj.body === 'string' ? obj.body : '',
        url: typeof obj.url === 'string' ? obj.url : '/',
        icon: typeof obj.icon === 'string' ? obj.icon : undefined,
        tag: typeof obj.tag === 'string' ? obj.tag : undefined,
      };
    }
  } catch {
    // Payload não é JSON válido — faz fallback seguro para texto puro abaixo
  }

  try {
    const text = typeof data.text === 'function' ? data.text() : '';
    if (typeof text === 'string' && text.trim()) {
      return {
        title: 'Lighthouse',
        body: text.trim(),
        url: '/',
      };
    }
  } catch {
    return null;
  }

  return null;
}

const LEGACY_API_CACHES = [
  'jpsp-celulas-cache',
  'jpsp-agenda-cache',
  'jpsp-analytics-agenda-cache',
];

clientsClaim();
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);

self.addEventListener('activate', (event: { waitUntil: (p: Promise<unknown>) => void }) => {
  if (typeof caches === 'undefined') return;
  event.waitUntil(Promise.all(LEGACY_API_CACHES.map((name) => caches.delete(name))));
});

self.addEventListener('message', (event: { data?: { type?: string } }) => {
  if (event.data?.type === 'SKIP_WAITING') {
    void self.skipWaiting();
  }
});

if (import.meta.env.PROD) {
  registerRoute(
    new NavigationRoute(createHandlerBoundToURL('/index.html'), {
      denylist: [/^\/api\//, /^\/uploads\//],
    })
  );
}

// Nunca cachear rotas /api/v1/* no Service Worker para impedir vazamento cross-tenant/cross-user
registerRoute(
  ({ url }) => url.pathname.startsWith('/api/v1/'),
  new NetworkOnly()
);

self.addEventListener(
  'push',
  (event: {
    data?: { json?: () => unknown; text?: () => string };
    waitUntil: (p: Promise<unknown>) => void;
  }) => {
    const payload = parsePushEventData(event.data);
    if (!payload) return;

    const safeUrl = resolveSameOriginUrl(payload.url, self.location.origin);

    event.waitUntil(
      self.registration.showNotification(payload.title, {
        body: payload.body,
        icon: payload.icon ?? '/icons/icon-192x192.png',
        badge: '/icons/icon-192x192.png',
        tag: payload.tag,
        data: { url: safeUrl },
      })
    );
  }
);

self.addEventListener(
  'notificationclick',
  (event: {
    notification: { close: () => void; data?: { url?: unknown } };
    waitUntil: (p: Promise<unknown>) => void;
  }) => {
    event.notification.close();
    const targetUrl = resolveSameOriginUrl(event.notification.data?.url, self.location.origin);

    event.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientsArr) => {
        for (const client of clientsArr) {
          if (client.focus) {
            void client.focus();
            if (client.navigate) {
              return client.navigate(targetUrl);
            }
            return client;
          }
        }
        return self.clients.openWindow(targetUrl);
      })
    );
  }
);
