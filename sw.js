// Service worker: แคชตัวแอป (หน้า/สคริปต์/ไอคอน) ให้เปิดได้ทันทีและใช้ออฟไลน์ได้
// ข้อมูลจริงจาก Apps Script (POST) ไม่ถูกแคชที่นี่ เพื่อให้ตารางและ GPS สดเสมอ
// เมื่อแก้ไฟล์ในแอป ให้เปลี่ยนเลขเวอร์ชันด้านล่าง เครื่องที่ติดตั้งแล้วจะอัปเดตเอง
var CACHE = "bus464-shell-v1";
var SHELL = [
  "./",
  "index.html",
  "config.js",
  "gas-shim.js",
  "manifest.json",
  "icons/icon-192.png",
  "icons/icon-512.png"
];

self.addEventListener("install", function (e) {
  e.waitUntil(
    caches.open(CACHE)
      .then(function (c) { return c.addAll(SHELL); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (e) {
  e.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

// stale-while-revalidate: ตอบจากแคชทันที แล้วอัปเดตแคชเบื้องหลัง
self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;

  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // คำขอไป Apps Script / ภายนอก ปล่อยผ่านตามปกติ

  e.respondWith(
    caches.open(CACHE).then(function (cache) {
      return cache.match(req, { ignoreSearch: true }).then(function (cached) {
        var network = fetch(req)
          .then(function (res) {
            if (res && res.ok) cache.put(req, res.clone());
            return res;
          })
          .catch(function () { return cached; });
        return cached || network;
      });
    })
  );
});
