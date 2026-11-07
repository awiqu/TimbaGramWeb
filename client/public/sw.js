/* TimbaGram service worker: shows push notifications and opens the chat on click. */

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: 'TimbaGram', body: event.data ? event.data.text() : '' };
  }
  event.waitUntil(
    (async () => {
      // the server skips users with a visible tab, but a tab may have become visible meanwhile
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const visible = windows.find((w) => w.visibilityState === 'visible' && w.focused);
      if (visible && !data.alwaysShow) {
        const url = new URL(visible.url);
        if (url.pathname === data.url) return;
      }
      await self.registration.showNotification(data.title || 'TimbaGram', {
        body: data.body || '',
        tag: data.tag,
        renotify: !data.silent,
        silent: !!data.silent,
        icon: '/api/icon/192',
        badge: '/api/icon/72',
        data: { url: data.url || '/' },
      });
    })(),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const win = windows[0];
      if (win) {
        await win.focus();
        win.postMessage({ type: 'navigate', url });
        return;
      }
      await self.clients.openWindow(url);
    })(),
  );
});

// the browser rotated the subscription: re-register it with the server
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      const res = await fetch('/api/push/key', { credentials: 'include' });
      if (!res.ok) return;
      const { publicKey } = await res.json();
      const padding = '='.repeat((4 - (publicKey.length % 4)) % 4);
      const raw = atob((publicKey + padding).replace(/-/g, '+').replace(/_/g, '/'));
      const key = Uint8Array.from(raw, (c) => c.charCodeAt(0));
      const sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      await fetch('/api/push/subscribe', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sub.toJSON()),
      });
    })(),
  );
});
