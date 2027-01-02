/*
 * Keeps the app openable on a till when the connection drops. The app's own files are kept, and the last answer to the
 * few questions a work screen needs to open. Nothing is ever sent from here: what was typed stays in the till until the
 * server takes it.
 */
const SHELL = 'mf-shell-v1'
const DATA = 'mf-data-v1'
/** What the till asks to draw the order screens. */
const KEPT =
  /^\/api\/(identity\/(me|device\/staff)|catalog\/[a-z-]+|ordering\/(board|orders\/[^/]+)|floor(\/[a-z-]+)*|people\/me\/(rota|leave|papers))$/

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL)
      .then((cache) => cache.add('/index.html'))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

const save = async (name, key, response) => {
  if (response.ok) await (await caches.open(name)).put(key, response.clone())
  return response
}

/** The server first; what was kept only when it cannot be reached. */
const networkFirst = async (request, name, key) => {
  try {
    const response = await fetch(request)
    // Signed out: nothing of the last person stays behind.
    if (response.status === 401) await caches.delete(DATA)
    return await save(name, key, response)
  } catch (error) {
    const kept = await caches.match(key, { cacheName: name })
    if (kept) return kept
    throw error
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (url.origin !== location.origin) return
  // Somebody else signs in or out: forget what was shown before.
  if (request.method !== 'GET') {
    if (/^\/api\/identity\/(log|device\/)/.test(url.pathname)) event.waitUntil(caches.delete(DATA))
    return
  }
  // Only pages of the app are kept as its start page, never a file or export opened from the server.
  if (request.mode === 'navigate' && !url.pathname.startsWith('/api/')) {
    event.respondWith(networkFirst(request, SHELL, '/index.html'))
  } else if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(request).then((kept) => kept ?? fetch(request).then((r) => save(SHELL, request, r))),
    )
  } else if (KEPT.test(url.pathname)) {
    // One answer for each branch.
    const key = new URL(url)
    key.searchParams.set('__branch', request.headers.get('x-branch-id') ?? '')
    event.respondWith(networkFirst(request, DATA, key.href))
  }
})

/* An alert sent while the app is closed. It carries only a short title: nothing private shows on a locked screen. */
self.addEventListener('push', (event) => {
  let message = {}
  try {
    message = event.data?.json() ?? {}
  } catch {
    // A message that cannot be read is still worth showing as a nudge to open the app.
  }
  event.waitUntil(
    self.registration.showNotification(message.title ?? 'MubinFlow', {
      body: message.body,
      icon: '/icon.svg',
      data: { url: message.url ?? '/' },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL(event.notification.data?.url ?? '/', location.origin).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => 'focus' in w)
      if (!open) return self.clients.openWindow(url)
      return open.navigate(url).then((w) => w?.focus())
    }),
  )
})
