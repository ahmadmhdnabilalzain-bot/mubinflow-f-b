/*
 * The guests' pages as an installed app: they open without a connection. Only the pages, their code and public pictures
 * are kept, never an answer of the system, so nothing old is shown as current and nothing looks sent that was not. The
 * menu a guest saw last is kept by the page itself, which says so when it shows it.
 */
const KEPT = 'mf-guest-v1'
/** Old builds' files are dropped once this many are kept. */
const MOST = 200

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

const keep = async (key, response) => {
  if (response.ok) await (await caches.open(KEPT)).put(key, response.clone())
  return response
}

const trim = async () => {
  const cache = await caches.open(KEPT)
  const keys = await cache.keys()
  await Promise.all(keys.slice(0, Math.max(0, keys.length - MOST)).map((key) => cache.delete(key)))
}

const fromKept = async (key, otherwise) => (await caches.match(key, { cacheName: KEPT })) ?? otherwise()

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== location.origin) return
  if (request.mode === 'navigate' && !url.pathname.startsWith('/api/')) {
    // The page as it is now; the kept one only when the server cannot be reached.
    event.respondWith(
      fetch(request)
        .then((response) => keep(url.pathname, response))
        .catch((error) =>
          fromKept(url.pathname, () => {
            throw error
          }),
        ),
    )
  } else if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/api/files/')) {
    // A file's name changes when it does. A private file is never a guest's picture: it says so and is not kept.
    event.respondWith(
      fromKept(request, async () => {
        const response = await fetch(request)
        const shared =
          url.pathname.startsWith('/assets/') || response.headers.get('cache-control')?.includes('public')
        return shared ? keep(request, response) : response
      }),
    )
  }
})

/* The first visit loads before this worker is there, so the page says what it loaded. */
self.addEventListener('message', (event) => {
  if (event.data?.type !== 'keep') return
  event.waitUntil(
    caches
      .open(KEPT)
      .then((cache) => Promise.allSettled(event.data.urls.map((url) => cache.add(url))))
      .then(trim),
  )
})

/* An offer the guest asked for. */
self.addEventListener('push', (event) => {
  let message = {}
  try {
    message = event.data?.json() ?? {}
  } catch {
    return
  }
  event.waitUntil(
    self.registration.showNotification(message.title ?? '', {
      body: message.body,
      data: { url: message.url ?? '/' },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil(self.clients.openWindow(new URL(event.notification.data?.url ?? '/', location.origin).href))
})
