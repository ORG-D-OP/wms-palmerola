'use client'

import { useCallback, useEffect, useState } from 'react'
import { BOTON, BOTON_SUAVE } from '@/components/ui/campos'
import { Aviso } from '@/components/ui/feedback'
import { guardarAparato, probarAviso } from '@/app/(app)/avisos'

type Estado = 'mirando' | 'no_puede' | 'apagados' | 'negados' | 'encendidos'

/** La llave pública va en el paquete del navegador a propósito: con ella sólo se puede pedir. */
function llave(publica: string): BufferSource {
  const base64 = (publica + '='.repeat((4 - (publica.length % 4)) % 4))
    .replace(/-/g, '+')
    .replace(/_/g, '/')
  const crudo = atob(base64)
  const bytes = new Uint8Array(new ArrayBuffer(crudo.length))
  for (let i = 0; i < crudo.length; i++) bytes[i] = crudo.charCodeAt(i)
  return bytes
}

/**
 * Enciende los avisos del celular.
 *
 * El permiso se pide con un toque y no al entrar: Chrome sólo lo pregunta una vez por
 * aparato, y al que le salta solo nada más abrir le da a «No» sin leerlo. Después de ese
 * «No» ya no hay forma de volver a preguntar desde aquí.
 */
export function Avisos({ publica }: { publica: string }) {
  const [estado, setEstado] = useState<Estado>('mirando')
  const [error, setError] = useState<string | null>(null)

  const apuntar = useCallback(async () => {
    const sw = await navigator.serviceWorker.register('/sw.js')
    await navigator.serviceWorker.ready
    const suscripcion =
      (await sw.pushManager.getSubscription()) ??
      (await sw.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: llave(publica),
      }))

    const { endpoint, keys } = suscripcion.toJSON() as {
      endpoint: string
      keys: { p256dh: string; auth: string }
    }
    return guardarAparato({ ...keys, endpoint, aparato: navigator.userAgent.slice(0, 300) })
  }, [publica])

  useEffect(() => {
    let vivo = true

    async function mirar(): Promise<Estado> {
      if (!('Notification' in window) || !('serviceWorker' in navigator)) return 'no_puede'
      if (Notification.permission === 'denied') return 'negados'
      if (Notification.permission !== 'granted') return 'apagados'
      // Ya dio el permiso en este aparato: sólo hay que asegurarse de que sigue apuntado,
      // porque el navegador rota la suscripción sin avisar.
      const r = await apuntar()
      return r.ok ? 'encendidos' : 'apagados'
    }

    mirar().then((e) => {
      if (vivo) setEstado(e)
    })
    return () => {
      vivo = false
    }
  }, [apuntar])

  async function encender() {
    setError(null)
    const permiso = await Notification.requestPermission()
    if (permiso !== 'granted') {
      setEstado(permiso === 'denied' ? 'negados' : 'apagados')
      return
    }
    const r = await apuntar()
    if (r.ok) setEstado('encendidos')
    else setError(r.error)
  }

  async function probar() {
    setError(null)
    const r = await probarAviso()
    if (!r.ok) setError(r.error)
  }

  if (estado === 'mirando' || estado === 'no_puede') return null

  if (estado === 'negados') {
    return (
      <div className="rounded-2xl bg-azul-08 p-4 text-sm">
        Le dijiste que no a los avisos en este aparato. Para encenderlos hay que entrar a los
        ajustes del sitio en el navegador y permitir las notificaciones.
      </div>
    )
  }

  if (estado === 'encendidos') {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-azul-08 p-4 text-sm">
        <span className="flex-1">Los avisos están encendidos en este aparato.</span>
        <button type="button" onClick={probar} className={BOTON_SUAVE}>
          Probar
        </button>
        {error ? <Aviso>{error}</Aviso> : null}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3 rounded-2xl bg-azul-08 p-4">
      <p>Enciende los avisos y el celular te suena cuando haya trabajo, aunque esté guardado.</p>
      <button type="button" onClick={encender} className={BOTON}>
        Encender los avisos
      </button>
      {error ? <Aviso>{error}</Aviso> : null}
    </div>
  )
}
