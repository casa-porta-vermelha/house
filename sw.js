// Abre o cofre sem internet. Com internet, sempre usa a versão nova. Guarda só os arquivos da página, nunca dados.
const NOME = "casa-3bb6495e39", ARQUIVOS = ["./", "biblioteca.js?v=3bb6495e39", "casa.js?v=3bb6495e39", "cofre.js?v=3bb6495e39", "icone-192.png", "manifest.webmanifest"];
self.addEventListener("install", e => e.waitUntil(caches.open(NOME).then(c => c.addAll(ARQUIVOS.map(a => new Request(a, { cache: "reload" })))).then(() => self.skipWaiting())));
self.addEventListener("activate", e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== NOME).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => r.ok ? r : Promise.reject(r)).catch(async () => (await (await caches.open(NOME)).match(e.request, { ignoreSearch: e.request.mode === "navigate" })) || Response.error()));
});
