'use client'

import { useActionState } from 'react'
import { Aviso, Logro } from '@/components/ui/feedback'
import { BOTON, CAMPO, ETIQUETA } from '@/components/ui/campos'
import { lanzarConteo } from './actions'
import { plural } from '@/lib/plural'

export type Opcion = { valor: string; nombre: string }

/**
 * El jefe escoge qué se cuenta y el sistema lo reparte.
 *
 * Los criterios son cuatro y se combinan: el producto, la zona, el área y el nivel. Falta
 * escoger por A, B o C —«a los de A hay que darles conteos mucho más seguidos»—, y falta
 * porque el ABC todavía no se calcula.
 *
 * El producto va en un campo con lista y no en un desplegable: con cientos de productos con
 * existencia, una lista desplegable en un teléfono no se puede ni recorrer. Se escribe el
 * código o el nombre, la lista ayuda mientras se escribe, y quien manda el conteo no tiene que
 * saberse el código de memoria.
 */
export function Lanzar({ zonas, areas, niveles, productos }: {
  zonas: Opcion[]
  areas: Opcion[]
  niveles: number[]
  productos: Opcion[]
}) {
  const [estado, lanzar, pending] = useActionState(lanzarConteo, null)

  return (
    <form action={lanzar} className="flex flex-col gap-4 rounded-2xl border border-borde p-4">
      <label className="flex flex-col gap-1.5">
        <span className={ETIQUETA}>Producto</span>
        <input
          name="producto"
          list="con-existencia"
          maxLength={120}
          placeholder="Todos. O el código o el nombre de uno"
          className={CAMPO}
        />
        <datalist id="con-existencia">
          {productos.map((p) => (
            <option key={p.valor} value={p.valor}>
              {p.nombre}
            </option>
          ))}
        </datalist>
      </label>

      <div className="grid gap-3 sm:grid-cols-3">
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
        <label className="flex flex-col gap-1.5">
          <span className={ETIQUETA}>Área</span>
          <select name="area" className={CAMPO} defaultValue="">
            <option value="">Todas</option>
            {areas.map((a) => (
              <option key={a.valor} value={a.valor}>
                {a.nombre}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className={ETIQUETA}>Nivel</span>
          <select name="nivel" className={CAMPO} defaultValue="">
            <option value="">Todos</option>
            {niveles.map((n) => (
              <option key={n} value={n}>
                {n === 0 ? 'Piso' : `Nivel ${n}`}
              </option>
            ))}
          </select>
        </label>
      </div>

      <button type="submit" disabled={pending} className={BOTON}>
        {pending ? 'Lanzando...' : 'Lanzar el conteo'}
      </button>

      {estado?.ok ? (
        <Logro>
          {plural(estado.lanzado.tareas, 'posición que contar', 'posiciones que contar')}.{' '}
          {estado.lanzado.personas > 0
            ? `Repartidas entre ${plural(estado.lanzado.personas, 'persona', 'personas')}, un tramo seguido cada quien.`
            : 'Nadie está trabajando ahora mismo, así que quedan en la cola para el que entre.'}
          {estado.lanzado.enCola > 0 && estado.lanzado.personas > 0
            ? ` ${plural(estado.lanzado.enCola, 'posición quedó', 'posiciones quedaron')} en la cola: nadie de los que están trabajando llega a esa altura.`
            : ''}
        </Logro>
      ) : null}
      {estado && !estado.ok ? <Aviso>{estado.error}</Aviso> : null}
    </form>
  )
}
