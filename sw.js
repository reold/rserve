/* Reold Services service worker: offline shell, Web Push, deep-link clicks. */
const CACHE = 'rserve-v22';

// Read the runtime API base (same file serves the page and the worker).
let API_BASE = '';
try {
  importScripts('./config.js');
  API_BASE = String((self.REOLD_CONFIG && self.REOLD_CONFIG.apiBase) || '').replace(/\/+$/, '');
} catch {
  API_BASE = '';
}

function apiUrl(path) {
  return `${API_BASE}${path}`;
}

function appUrl(path = '') {
  return new URL(String(path).replace(/^\/+/, ''), self.registration.scope).href;
}

function isAppUrl(url) {
  const scope = new URL(self.registration.scope);
  return url.origin === scope.origin && url.pathname.startsWith(scope.pathname);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const core = [appUrl(''), appUrl('manifest.webmanifest'), appUrl('icons/icon-192.png'), appUrl('icons/icon-512.png')];
      await Promise.allSettled(core.map((url) => cache.add(url)));
      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)));
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (!isAppUrl(url)) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/AGENTS.md') return;

  // Page loads: fresh HTML when online, cached shell when offline.
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          const fresh = await fetch(request);
          if (fresh.ok) {
            const cache = await caches.open(CACHE);
            cache.put(appUrl(''), fresh.clone());
          }
          return fresh;
        } catch {
          try {
            const cache = await caches.open(CACHE);
            return (await cache.match(appUrl(''))) || Response.error();
          } catch {
            return Response.error();
          }
        }
      })()
    );
    return;
  }

  // Vite's hashed assets never change: cache first.
  if (url.pathname.includes('/assets/')) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        let hit = null;
        try { hit = await cache.match(request); } catch { hit = null; }
        if (hit) return hit;
        const fresh = await fetch(request);
        if (fresh.ok) cache.put(request, fresh.clone());
        return fresh;
      })()
    );
  }
});

function readPayload(event) {
  if (!event.data) return {};
  try {
    return event.data.json();
  } catch {
    try {
      return { body: event.data.text() };
    } catch {
      return {};
    }
  }
}

function absoluteUrl(value) {
  if (typeof value !== 'string' || !value) return null;
  try {
    return new URL(value, self.registration.scope).href;
  } catch {
    return null;
  }
}

function notificationUrl(value) {
  if (typeof value !== 'string' || !value) return '/';
  if (value.startsWith('/')) return value.slice(1);
  try {
    const url = new URL(value);
    const scope = new URL(self.registration.scope);
    if (url.origin === scope.origin) return url.pathname.slice(scope.pathname.length - 1) + url.search;
  } catch {
    /* keep the fallback */
  }
  return value;
}

self.addEventListener('push', (event) => {
  const data = readPayload(event);
  const title = typeof data.title === 'string' && data.title ? data.title : 'Reold Services';
  const fallbackBody = 'Open the app for the update.';
  const targetUrl = notificationUrl(data.url);
  const options = {
    body: typeof data.body === 'string' && data.body ? data.body : fallbackBody,
    icon: absoluteUrl(data.icon) || appUrl('icons/icon-192.png'),
    badge: appUrl('icons/badge-96.png'),
    image: absoluteUrl(data.image) || appUrl('icons/notify-640.png'),
    tag: typeof data.tag === 'string' && data.tag ? data.tag : undefined,
    renotify: false,
    requireInteraction: true,
    silent: false,
    timestamp: typeof data.sent_at === 'number' ? data.sent_at : Date.now(),
    actions: [
      { action: 'open', title: 'Open' },
      { action: 'dismiss', title: 'Dismiss' }
    ],
    data: {
      url: targetUrl,
      task_id: data.task_id || null,
      file_id: data.file_id || null
    }
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.action === 'dismiss') return;
  const data = event.notification.data || {};
  const target = new URL(
    typeof data.url === 'string' ? data.url.replace(/^\/+/, '') : '',
    self.registration.scope
  ).href;

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const client = windows.find((c) => {
        try {
          return isAppUrl(new URL(c.url));
        } catch {
          return false;
        }
      });
      if (client) {
        await client.focus();
        client.postMessage({ type: 'REOLD_OPEN', url: target });
      } else {
        await self.clients.openWindow(target);
      }
    })()
  );
});

function urlBase64ToUint8Array(input) {
  const padded = input + '='.repeat((4 - (input.length % 4)) % 4);
  const base64 = padded.replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

// If the browser rotates the subscription, register the new one silently.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const res = await fetch(apiUrl('/api/health'));
        if (!res.ok) return;
        const health = await res.json();
        if (!health.push_enabled || !health.vapid_public_key) return;
        const sub = await self.registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(health.vapid_public_key)
        });
        await fetch(apiUrl('/api/push/subscribe'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...sub.toJSON(), app: 'rserve' })
        });
      } catch {
        /* try again on next app open */
      }
    })()
  );
});
