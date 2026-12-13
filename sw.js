/* Diário de Leitura 10' — service worker (permite abrir a app sem Internet).
 * Guarda apenas os ficheiros da própria app. Não guarda dados de alunos nem pedidos a outros sites.
 * Estratégia: rede primeiro (para receber logo as atualizações); sem rede, usa a cópia guardada. */
const VERSAO = 'd10-1.0.0';
const FICHEIROS = ['./', './index.html'];

self.addEventListener('install', ev => {
  ev.waitUntil(caches.open(VERSAO).then(c => c.addAll(FICHEIROS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', ev => {
  ev.waitUntil(caches.keys()
    .then(chaves => Promise.all(chaves.filter(k => k.startsWith('d10-') && k !== VERSAO).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', ev => {
  const pedido = ev.request;
  const url = new URL(pedido.url);
  if (pedido.method !== 'GET' || url.origin !== self.location.origin) return;   // servidor, catálogos e capas: sem cache
  ev.respondWith(
    fetch(pedido).then(resp => {
      if (resp.ok && (pedido.mode === 'navigate' || FICHEIROS.some(f => url.pathname.endsWith(f.replace('./', '/'))))) {
        const copia = resp.clone();
        caches.open(VERSAO).then(c => c.put(pedido.mode === 'navigate' ? './index.html' : pedido, copia));
      }
      return resp;
    }).catch(() => caches.match(pedido, { ignoreSearch: true }).then(r => r || caches.match('./index.html')))
  );
});
