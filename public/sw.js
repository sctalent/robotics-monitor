// Opens the events page when a browser alert is clicked.
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const target = new URL('./#events', self.registration.scope);
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const match = windows.find(client => {
      const url = new URL(client.url);
      return url.origin === target.origin && url.pathname === target.pathname;
    });
    if (match) {
      await match.navigate(target.href);
      return match.focus();
    }
    return self.clients.openWindow(target.href);
  })());
});
