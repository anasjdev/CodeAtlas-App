const CACHE = 'codeatlas-app-v3'
const CORE = ['/CodeAtlas-App/', '/CodeAtlas-App/index.html', '/CodeAtlas-App/favicon.svg', '/CodeAtlas-App/manifest.webmanifest']

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(CORE)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim()))
})

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request).then(response => {
      if (response.ok) {
        const copy = response.clone()
        caches.open(CACHE).then(cache => cache.put('/CodeAtlas-App/index.html', copy))
      }
      return response
    }).catch(() => caches.match('/CodeAtlas-App/index.html')))
    return
  }
  event.respondWith(caches.match(event.request).then(cached => cached || fetch(event.request).then(response => {
    if (response.ok && event.request.url.startsWith(self.location.origin)) {
      const copy = response.clone()
      caches.open(CACHE).then(cache => cache.put(event.request, copy))
    }
    return response
  }).catch(() => caches.match('/CodeAtlas-App/index.html'))))
})
