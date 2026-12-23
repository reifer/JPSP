import { clientsClaim } from 'workbox-core';
import { precacheAndRoute, cleanupOutdatedCaches, createHandlerBoundToURL, PrecacheEntry } from 'workbox-precaching';
import { registerRoute, NavigationRoute } from 'workbox-routing';
import { NetworkOnly } from 'workbox-strategies';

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
