'use client'

import { useRouter } from 'next/navigation'
import { useTransition } from 'react'
import { BOTON_SUAVE, CAMPO_SIN_ANCHO, ETIQUETA } from '@/components/ui/campos'

/**
 * Hasta dónde mira la lista.
 *
 * Arranca en el horizonte del sitio —45 días— y se mueve sin tocarlo: el que corre lo baja a
 * 7 para ver lo que hay que sacar esta semana y el que planea lo sube a 120. Va en la
 * dirección y no en el estado para que la pantalla se pueda recargar y mandar por mensaje,
 * igual que lo buscado en Buscar.
 */
export function Horizonte({ dias }: { dias: number }) {
  const router = useRouter()
  const [pending, empezar] = useTransition()

  return (
    <form
      action={(datos) =>
        empezar(() => router.push(`/por-vencer?dias=${encodeURIComponent(String(datos.get('dias')))}`))
      }
      className="flex items-end gap-3"
    >
      <label className="flex flex-col gap-1.5">
        <span className={ETIQUETA}>Vence dentro de</span>
        <div className="flex items-center gap-2">
          <input
            name="dias"
            type="number"
            inputMode="numeric"
            min={1}
            max={365}
            required
            defaultValue={dias}
            className={`${CAMPO_SIN_ANCHO} w-24`}
          />
          <span className="text-azul/60">días o menos</span>
        </div>
      </label>
      <button type="submit" disabled={pending} className={`${BOTON_SUAVE} w-auto px-5`}>
        {pending ? 'Buscando...' : 'Ver'}
      </button>
    </form>
  )
}
