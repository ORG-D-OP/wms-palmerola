'use client'

import { useActionState } from 'react'
import { Aviso, Logro } from '@/components/ui/feedback'
import { BOTON_SUAVE, CAMPO_SIN_ANCHO, ETIQUETA } from '@/components/ui/campos'
import { ajustarAviso, ajustarConsolidacion } from './actions'

/**
 * Los dos listones, que son dos cosas distintas y por eso son dos números:
 *
 * - **Avisar** es «esta cara se está quedando corta». Sale en la lista y nada más.
 * - **Mandar** es «ya cabe el pallet nuevo», porque lo que queda se le sube encima. Más
 *   arriba de eso no hay tarea que mandar: hay que esperar a que la cara baje.
 *
 * Son datos del área y no números escondidos en el código porque la bodega todavía no sabe a
 * qué altura le sirven: se empieza donde él dijo y el jefe los mueve según cómo le vaya.
 */
export function Umbral({
  area,
  pct,
  cual,
}: {
  area: string
  pct: number
  cual: 'aviso' | 'consolidacion'
}) {
  const esAviso = cual === 'aviso'
  const [estado, guardar, pending] = useActionState(
    esAviso ? ajustarAviso : ajustarConsolidacion,
    null,
  )

  return (
    <form action={guardar} className="flex flex-col gap-3 rounded-2xl border border-borde p-4">
      <input type="hidden" name="area" value={area} />
      <div className="flex items-end gap-3">
        <label className="flex flex-col gap-1.5">
          <span className={ETIQUETA}>
            {esAviso ? 'Avisar por debajo de' : 'Mandar pallet por debajo de'}
          </span>
          <div className="flex items-center gap-2">
            <input
              name="pct"
              type="number"
              inputMode="numeric"
              min={1}
              max={100}
              required
              defaultValue={pct}
              className={`${CAMPO_SIN_ANCHO} w-24`}
            />
            <span className="text-azul/60">% de lo que cabe</span>
          </div>
        </label>
        <button type="submit" disabled={pending} className={BOTON_SUAVE}>
          {pending ? 'Guardando...' : 'Cambiar'}
        </button>
      </div>
      <p className="text-sm text-azul/60">
        {esAviso
          ? 'Por debajo de aquí la cara sale en la lista.'
          : 'Por debajo de aquí lo que le queda cabe encima del pallet nuevo, así que ya se puede mandar la tarea.'}
      </p>
      {estado?.ok ? <Logro>Queda en {estado.pct}%.</Logro> : null}
      {estado && !estado.ok ? <Aviso>{estado.error}</Aviso> : null}
    </form>
  )
}
