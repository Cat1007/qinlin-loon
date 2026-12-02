// 亲邻开门 · Service Worker
// 只缓存"壳"（本机虚拟域名的页面、manifest、图标），绝不缓存 /api/，
// 这样 iOS 主屏幕网页 App 也能离线打开，但开门永远走 Loon 的实时签名。
var CACHE = 'qinlin-door-shell-v1';
var SHELL = ['/', '/manifest.webmanifest'];

self.addEventListener('install', function (ev) {
  self.skipWaiting();
  ev.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).catch(function () {}));
});

self.addEventListener('activate', function (ev) {
  ev.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (ev) {
  var req = ev.request;
  var url = new URL(req.url);
  if (url.pathname.indexOf('/api/') === 0) return;          // 业务请求直连 Loon
  if (req.mode !== 'navigate' && req.method !== 'GET') return;
  if (req.mode === 'navigate') {
    // 导航：网络优先（Loon 秒回），离线才回退壳
    ev.respondWith(
      fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put('/', copy); });
        }
        return res;
      }).catch(function () {
        return caches.match('/').then(function (hit) { return hit || Response.error(); });
      })
    );
    return;
  }
  if (url.origin !== location.origin) return;
  ev.respondWith(
    caches.match(req).then(function (hit) {
      return hit || fetch(req).then(function (res) {
        if (res && res.ok) {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); });
        }
        return res;
      });
    })
  );
});
