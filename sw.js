/* Service worker do NavegaGestão AM (gerado no build — não editar em dist/).
   Guarda TODOS os arquivos do app na primeira visita, para abrir sem sinal
   no rio. Dados do banco (Supabase) não passam por aqui: o app guarda a
   viagem no aparelho e sincroniza quando o sinal volta. */
const VERSAO = '47fe9caf82';
const CACHE = 'navegagestao-' + VERSAO;
const ARQUIVOS = ["./","./index.html","./assets/index-4iueOQoW.js","./assets/index-aYNzaHXB.css","./favicon.svg","./icon-192.png","./icon-512.png","./icons.svg","./manifest.webmanifest","./modelo3d.html","./vendor/OrbitControls.js","./vendor/three.module.min.js"];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k.startsWith('navegagestao-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // banco e outros sites: direto na rede

  // Páginas: tenta a rede (versão nova), cai no cache sem sinal.
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => { const cp = res.clone(); caches.open(CACHE).then((c) => c.put('./index.html', cp)); return res; })
        .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('./index.html'))),
    );
    return;
  }
  // Arquivos com hash no nome nunca mudam: cache primeiro.
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const cp = res.clone(); caches.open(CACHE).then((c) => c.put(req, cp)); }
      return res;
    })),
  );
});
