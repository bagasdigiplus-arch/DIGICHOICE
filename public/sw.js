// Installable PWA with network-only navigation. Never cache private pages,
// API responses, authentication, stock, or pending transactions.
self.addEventListener("install",()=>self.skipWaiting());
self.addEventListener("activate",event=>event.waitUntil(self.clients.claim()));
self.addEventListener("fetch",event=>{
  const req=event.request;
  if(req.method!=="GET"||req.mode!=="navigate"||new URL(req.url).origin!==self.location.origin)return;
  event.respondWith(fetch(req).catch(()=>new Response(
    '<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>DigiChoice · Offline</title><style>body{font:16px system-ui;background:#f4f6fa;color:#172437;text-align:center;padding:48px 20px}a{display:inline-block;background:#2457d6;color:white;padding:12px 24px;border-radius:12px;text-decoration:none}</style><h1>DigiChoice</h1><p>Koneksi internet diperlukan untuk melihat stok, antrean, dan menyimpan transaksi.</p><p>Hubungkan internet, lalu buka kembali aplikasi.</p><a href="/">Coba lagi</a></html>',
    {status:503,headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"}}
  )));
});
