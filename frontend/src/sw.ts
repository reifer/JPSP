import { clientsClaim } from 'workbox-core';
import { precacheAndRoute, cleanupOutdatedCaches, createHandlerBoundToURL, PrecacheEntry } from 'workbox-precaching';
import { registerRoute, NavigationRoute } from 'workbox-routing';
import { NetworkFirst, NetworkOnly, StaleWhileRevalidate } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';

declare const self: {
  __WB_MANIFEST: Array<PrecacheEntry | string>;
  registration: ServiceWorkerRegistration;
  clients: {
    matchAll: (options?: { type?: 'window'; includeUncontrolled?: boolean }) => Promise<Array<{ focus?: () => Promise<unknown>; navigate?: (url: string) => Promise<unknown> }>>;
    openWindow: (url: string) => Promise<unknown>;
  };
  skipWaiting: () => Promise<void>;
  addEventListener: (type: string, listener: (event: any) => void) => void;
};

clientsClaim();
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);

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

// Nunca cachear rotas sensíveis/autenticadas nem manifest dinâmico
registerRoute(
  ({ url }) =>
    /^\/api\/v1\/(auth|financeiro|pessoas|presbiterio|uploads|audit-logs|public\/manifest(\.webmanifest)?)(\/.*)?$/.test(
      url.pathname
    ),
  new NetworkOnly()
);

registerRoute(
  ({ url }) => /^\/api\/v1\/celulas(\/.*)?$/.test(url.pathname),
  new NetworkFirst({
    cacheName: 'jpsp-celulas-cache',
    networkTimeoutSeconds: 4,
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 60, maxAgeSeconds: 60 * 60 * 24 * 7 }),
    ],
  })
);

registerRoute(
  ({ url }) => /^\/api\/v1\/agenda(\/.*)?$/.test(url.pathname),
  new NetworkFirst({
    cacheName: 'jpsp-agenda-cache',
    networkTimeoutSeconds: 4,
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 40, maxAgeSeconds: 60 * 60 * 24 }),
    ],
  })
);

registerRoute(
  ({ url }) => /^\/api\/v1\/dashboard\/.*$/.test(url.pathname),
  new StaleWhileRevalidate({
    cacheName: 'jpsp-analytics-agenda-cache',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({ maxEntries: 40, maxAgeSeconds: 60 * 60 * 24 }),
    ],
  })
);

self.addEventListener('push', (event: { data?: { json: () => { title: string; body: string; url?: string; icon?: string; tag?: string } }; waitUntil: (p: Promise<unknown>) => void }) => {
  if (!event.data) return;
  const payload = event.data.json();

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: payload.icon ?? '/icons/icon-192x192.png',
      badge: '/icons/icon-192x192.png',
      tag: payload.tag,
      data: { url: payload.url ?? '/' },
    })
  );
});

self.addEventListener('notificationclick', (event: { notification: { close: () => void; data?: { url?: string } }; waitUntil: (p: Promise<unknown>) => void }) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || '/';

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
});
