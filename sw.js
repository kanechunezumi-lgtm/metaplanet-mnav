// 通知を出すためだけの Service Worker。fetch は横取りせず、キャッシュもしない。
// Android Chrome と iOS のホーム画面アプリは、ページからの new Notification を
// 受け付けず、registration.showNotification 経由でしか通知を出せない。
self.addEventListener('install', function () { self.skipWaiting(); });
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (ws) {
    for (var i = 0; i < ws.length; i++) { if ('focus' in ws[i]) return ws[i].focus(); }
    return self.clients.openWindow('./');
  }));
});
