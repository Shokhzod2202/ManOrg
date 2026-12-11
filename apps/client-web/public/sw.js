/* global self */
/*
 * Decided 2026-12-11 (owner): the client app's service worker. It keeps nothing: every request
 * goes to the network as before, so a deploy is never hidden behind an old copy. Its one job is a
 * page that says "no internet" when the installed app is opened offline, instead of the
 * browser's error page.
 */
const OFFLINE = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Haydar</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif;background:#f2f4f8;color:#101828;text-align:center;padding:24px}button{margin-top:16px;padding:12px 20px;border:0;border-radius:12px;background:#2456e6;color:#fff;font-size:1rem}</style></head>
<body><div><h1>No internet</h1><p>Check your connection and try again.</p><p>인터넷 연결 없음 · Internet yoʻq</p><button onclick="location.reload()">Try again</button></div></body></html>`;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(
    fetch(event.request).catch(
      () => new Response(OFFLINE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } }),
    ),
  );
});
