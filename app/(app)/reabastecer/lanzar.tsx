'use client'

import { useActionState } from 'react'
import { Aviso, Logro } from '@/components/ui/feedback'
import { BOTON, CAMPO, ETIQUETA } from '@/components/ui/campos'
import { plural } from '@/lib/plural'
import { lanzar } from './actions'

export type Zona = { valor: string; nombre: string }

/**
 * El botón del jefe.
 *
 * Él escoge nada más la zona —o toda la bodega—, porque el resto lo sabe el sistema: qué cara
 * está baja, de qué pallet se repone y quién puede con esa altura. Lo que contesta es lo que
 * él necesita para saber si tiene que mandar a alguien más: cuántas salieron, entre cuántos
 * se repartieron y cuántas quedaron esperando a que alguien entre con la máquina.
 */
export function Lanzar({ zonas }: { zonas: Zona[] }) {
  const [estado, mandar, pending] = useActionState(lanzar, null)

  return (
    <form action={mandar} className="flex flex-col gap-4 rounded-2xl border border-borde p-4">
      <label className="flex flex-col gap-1.5">
        <span className={ETIQUETA}>Zona</span>
        <select name="zona" className={CAMPO} defaultValue="">
          <option value="">Toda la bodega</option>
          {zonas.map((z) => (
            <option key={z.valor} value={z.valor}>
              {z.nombre}
            </option>
          ))}
        </select>
      </label>

      <button type="submit" disabled={pending} className={BOTON}>
        {pending ? 'Repartiendo...' : 'Lanzar el reabastecimiento'}
      </button>

      {estado?.ok ? (
        <Logro>
          {plural(estado.lanzado.tareas, 'pallet que llevar', 'pallets que llevar')}.{' '}
          {estado.lanzado.personas > 0
            ? `Repartidos entre ${plural(estado.lanzado.personas, 'persona', 'personas')}, un tramo seguido cada quien.`
            : 'Nadie está trabajando con la máquina que hace falta.'}
          {estado.lanzado.enCola > 0 && estado.lanzado.personas > 0
            ? ` ${plural(estado.lanzado.enCola, 'quedó en la cola', 'quedaron en la cola')}: hacen falta más manos, o un montacargas de rack.`
            : ''}
          {estado.lanzado.enCola > 0 && estado.lanzado.personas === 0
            ? ' Quedan en la cola para el que entre.'
            : ''}
        </Logro>
      ) : null}
      {estado && !estado.ok ? <Aviso>{estado.error}</Aviso> : null}
    </form>
  )
}
