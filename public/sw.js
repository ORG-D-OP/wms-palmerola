// El que recibe el aviso cuando el WMS no esta abierto. Lo despierta el sistema, asi que
// aqui no hay nada de la aplicacion: ni sesion, ni datos, solo pintar lo que vino.
self.addEventListener('push', (evento) => {
  const aviso = evento.data ? evento.data.json() : {}
  evento.waitUntil(
    self.registration.showNotification(aviso.titulo ?? 'WMS Palmerola', {
      body: aviso.cuerpo ?? '',
      icon: '/logo-dinant.png',
      badge: '/logo-dinant.png',
      // Mismo `tag` reemplaza el aviso anterior en vez de apilar diez: lo que importa es
      // cuantas tareas hay ahora, no cada vez que cambio. `renotify` hace que el reemplazo
      // vuelva a sonar y vibrar, que si no pasa callado.
      tag: aviso.tag ?? 'wms',
      renotify: true,
      vibrate: [200, 100, 200],
      data: { url: aviso.url ?? '/' },
    }),
  )
})

// Tocar el aviso lleva a la pantalla que toca. Si el WMS ya esta abierto en alguna pestana
// se usa esa en vez de abrir otra: si no, al final del turno hay quince.
self.addEventListener('notificationclick', (evento) => {
  evento.notification.close()
  const url = evento.notification.data?.url ?? '/'
  evento.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((abiertas) => {
      for (const pestana of abiertas) {
        if (pestana.url.includes(url) && 'focus' in pestana) return pestana.focus()
      }
      return self.clients.openWindow(url)
    }),
  )
})
