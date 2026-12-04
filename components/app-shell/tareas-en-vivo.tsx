'use client'

import { useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { misTareas } from '@/app/(app)/actions'

/**
 * Cada cuánto pregunta, en milisegundos.
 *
 * Bajarlo lo hace más inmediato y cuesta una consulta más por persona: con treinta personas
 * en bodega son tres conteos por segundo a diez mil, diez por segundo a tres mil.
 */
const CADA_MS = 10_000

/**
 * Las tareas aparecen solas, sin recargar.
 *
 * Pregunta cuántas trae en mano y sólo manda repintar cuando el número cambió, que es lo que
 * destapa las pantallas de viaje en la barra. Con la pestaña escondida no pregunta —el
 * teléfono pasa el turno en el bolsillo— y al volver a mirarla pregunta de una.
 */
export function TareasEnVivo({ enMano }: { enMano: number }) {
  const router = useRouter()
  const ultimo = useRef(enMano)

  useEffect(() => {
    let vivo = true

    async function mirar() {
      if (document.hidden) return
      const n = await misTareas()
      if (!vivo || n === ultimo.current) return
      ultimo.current = n
      router.refresh()
    }

    const reloj = setInterval(mirar, CADA_MS)
    document.addEventListener('visibilitychange', mirar)
    return () => {
      vivo = false
      clearInterval(reloj)
      document.removeEventListener('visibilitychange', mirar)
    }
  }, [router])

  return null
}
