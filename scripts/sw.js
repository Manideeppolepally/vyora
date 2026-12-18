// A new version waits for the last tab to close. Never replace a running session.
self.addEventListener('install', (e) =>
  e.waitUntil(
    (async () => {
      const c = await caches.open(name)
      const core = allowed.filter(
        (p) => !p.startsWith('/photos/') || p === '/photos/planner.webp',
      )
      await c.addAll(
        core.map(
          (p) => new Request(p, { cache: 'reload', credentials: 'omit' }),
        ),
      )
    })(),
  ),
)
self.addEventListener('activate', (e) =>
  e.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith('vyora-') && key !== name) await caches.delete(key)
      await self.clients.claim()
    })(),
  ),
)
self.addEventListener('fetch', (e) => {
  const req = e.request,
    u = new URL(req.url)
  if (
    req.method !== 'GET' ||
    u.origin !== self.location.origin ||
    u.pathname.startsWith('/api/') ||
    req.headers.has('Authorization')
  )
    return
  if (req.mode === 'navigate') {
    if (['/', '/index.html', '/gym-owner', '/gym-owner/'].includes(u.pathname))
      e.respondWith(
        fetch(req, { cache: 'no-cache' })
          .then((r) => {
            if (!r.ok) throw Error()
            return r
          })
          .catch(() => caches.match('/')),
      )
    return
  }
  if (!allowed.includes(u.pathname) || u.search) return
  e.respondWith(
    (async () => {
      const c = await caches.open(name),
        hit = await c.match(u.pathname)
      if (hit) return hit
      const r = await fetch(req, { credentials: 'omit' })
      if (
        r.ok &&
        !r.redirected &&
        !/no-store|private/i.test(r.headers.get('cache-control') || '')
      )
        await c.put(u.pathname, r.clone()).catch(() => {})
      return r
    })(),
  )
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  e.waitUntil(clients.openWindow('/#today'))
})
