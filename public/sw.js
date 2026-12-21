// Service worker de COCO : affiche les notifications push et ouvre le bon écran.
// Il ne met RIEN en cache : l'app reste toujours à jour.

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))

self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch {
    data = { body: event.data ? event.data.text() : '' }
  }

  event.waitUntil(
    self.registration.showNotification(data.title || 'COCO', {
      body: data.body || '',
      icon: '/icons/icon-192.png',
      tag: data.tag || undefined,
      data: { url: data.url || '/' }
    })
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  let target = new URL(event.notification.data?.url || '/', self.location.origin).href
  // Jamais de redirection hors de COCO
  if (new URL(target).origin !== self.location.origin) target = self.location.origin + '/'

  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const client of windows) {
      if (new URL(client.url).origin === self.location.origin) {
        await client.focus()
        if ('navigate' in client) {
          try {
            await client.navigate(target)
          } catch {
            await self.clients.openWindow(target)
          }
        }
        return
      }
    }
    await self.clients.openWindow(target)
  })())
})
