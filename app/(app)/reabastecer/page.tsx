import Link from 'next/link'
import { requirePermission } from '@/lib/auth/session'
import { can } from '@/lib/auth/roles'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { textoCajas } from '@/lib/cajas'
import { plural } from '@/lib/plural'
import { Icon } from '@/components/ui/icon'
import { Umbral } from './umbral'
import { Lanzar } from './lanzar'
import { MisTareas, type Pendiente } from './mis-tareas'
import { fecha } from '@/lib/fechas'
import { nombrePosicion } from '@/lib/posiciones'

export const metadata = { title: 'Reabastecer · WMS Palmerola' }

/** Con una posición por producto son unos cientos; más que eso no se lee, se barre. */
const TOPE = 200

/**
 * Y de un golpe se enseñan las peores. Medido a clic: 113 filas de una sola vez, que para
 * «mirá qué hay que surtir» no se lee, se barre. La lista ya viene de la peor a la mejor, así
 * que las primeras son las que importan; el resto está a un toque.
 */
const DE_UN_GOLPE = 25

/**
 * El reabastecimiento, que son dos oficios en una pantalla.
 *
 * **El jefe** mira qué caras de picking se están quedando cortas y lanza la orden: el sistema
 * arma las tareas y las reparte entre quien está trabajando, por tramos seguidos y según la
 * máquina con la que entró cada quien. No hay olas —no se sabe de antemano qué pedidos van a
 * caer mañana—, así que cuándo se reabastece lo sigue decidiendo él.
 *
 * **El que camina la bodega** ve lo que le tocó, en el orden del recorrido, y lo cierra con
 * los dos escaneos. Hasta la 0133 esta pantalla era sólo el aviso, y el movimiento había que
 * irlo a hacer a mano en Reordenar, uno por uno.
 */
export default async function ReabastecerPage({
  searchParams,
}: {
  searchParams: Promise<{ todas?: string }>
}) {
  const user = await requirePermission('reabastecimiento:ejecutar')
  // El rango dice a qué tiene derecho; el rol del turno, a qué le toca hoy. Lanzar y mover los
  // listones es del que está de jefe: el que entra a trabajar de auxiliar o de montacarguista
  // ve sólo su parte, la de tomar tareas, aunque su rango sea el de arriba.
  const puedeLanzar =
    can(user.roles, 'reabastecimiento:lanzar') && can(user.workingRole, 'reabastecimiento:lanzar')
  const { todas } = await searchParams
  const supabase = await createSupabaseServerClient()

  const [{ data: mias }, { count: cola }, { data: bajas }, { data: area }, { data: zonas }] =
    await Promise.all([
      supabase
        .from('reabastecimientos_pendientes')
        .select(
          'task_id, origen, destino, matricula, sku, producto, qty_base, por_caja, status, vueltas, pick_sequence, hay_en_destino',
        )
        .eq('assigned_to', user.id)
        .order('pick_sequence', { nullsFirst: false }),
      supabase
        .from('reabastecimientos_pendientes')
        .select('task_id', { count: 'exact', head: true })
        .is('assigned_to', null),
      puedeLanzar ? supabase.from('picking_bajo').select('*').limit(TOPE) : { data: null },
      puedeLanzar
        ? supabase
            .from('area')
            .select('code, replenish_pct, consolida_pct')
            .eq('code', 'PICKING')
            .maybeSingle()
        : { data: null },
      puedeLanzar
        ? supabase
            .from('zone')
            .select('code, name, kind')
            .in('kind', ['floor', 'rack'])
            .order('code')
        : { data: null },
    ])

  // Lo empezado va primero: quien sale de la pantalla a medio viaje vuelve y lo encuentra
  // arriba, no lo busca en la lista.
  const pendientes: Pendiente[] = (mias ?? [])
    .map((m) => ({
      tarea: m.task_id ?? '',
      origen: m.origen ?? '',
      destino: m.destino ?? '',
      matricula: m.matricula,
      sku: m.sku ?? '',
      producto: m.producto ?? '',
      unidades: Number(m.qty_base ?? 0),
      porCaja: Number(m.por_caja || 1),
      empezado: m.status === 'IN_PROGRESS',
      vueltas: Number(m.vueltas ?? 0),
      hayEnDestino: Number(m.hay_en_destino ?? 0),
    }))
    .sort((a, b) => Number(b.empezado) - Number(a.empezado))

  const todo = bajas ?? []
  const filas = todas ? todo : todo.slice(0, DE_UN_GOLPE)
  const ocultas = todo.length - filas.length
  const pct = area?.replenish_pct ?? 50

  return (
    <main className="flex flex-1 flex-col gap-6 p-4 pb-8 md:p-8">
      <h1 className="text-xl">Reabastecer picking</h1>

      <MisTareas pendientes={pendientes} cola={cola ?? 0} />

      {puedeLanzar ? (
        <>
          <Lanzar
            zonas={(zonas ?? []).map((z) => ({
              valor: z.code ?? '',
              nombre: z.name ?? z.code ?? '',
            }))}
          />

          <div className="grid gap-4 md:grid-cols-2">
            <Umbral area={area?.code ?? 'PICKING'} pct={pct} cual="aviso" />
            <Umbral
              area={area?.code ?? 'PICKING'}
              pct={area?.consolida_pct ?? 15}
              cual="consolidacion"
            />
          </div>

          {filas.length === 0 ? (
            <p className="text-azul/60">
              Ninguna posición de picking está por debajo del {pct}%. No hay nada que
              reabastecer.
            </p>
          ) : (
            <section className="flex flex-col gap-2">
              <h2 className="text-lg">
                {plural(todo.length, 'posición', 'posiciones')} por debajo del {pct}%
              </h2>
              <p className="text-sm text-azul/70">
                De arriba hacia abajo, la que peor está primero. Las que ya tienen poco encima
                salen al lanzar; las demás esperan a que bajen, porque el pallet nuevo todavía
                no cabe.
              </p>

              <ul className="flex flex-col divide-y divide-borde">
                {filas.map((f) => (
                  <li key={`${f.posicion}-${f.sku}`} className="flex flex-col gap-1.5 py-3">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 truncate">
                        <span className="tabular-nums">{nombrePosicion(f.posicion)}</span>
                        <span className="text-azul/60"> · {f.sku}</span>
                      </span>
                      <span className="shrink-0 tabular-nums">{f.pct}%</span>
                    </div>

                    <span className="truncate text-sm text-azul/60">{f.producto}</span>

                    <div
                      className="h-1.5 overflow-hidden rounded-full bg-azul-08"
                      role="img"
                      aria-label={`${f.pct}% de lo que cabe`}
                    >
                      <div className="h-full bg-azul" style={{ width: `${f.pct}%` }} />
                    </div>

                    {/*
                      Las tres cosas que puede estar pasando, cada una dicha una sola vez. Decía
                      «Sin producto» y debajo «La posición la tiene Manteca AhorroMax»: leído
                      rápido se contradice, y son la misma cosa —la posición está vacía de
                      **este** producto porque la ocupa otro—.
                    */}
                    {Number(f.disponible ?? 0) > 0 ? (
                      <span className="text-sm text-azul/70">
                        Le quedan{' '}
                        {textoCajas(Number(f.disponible ?? 0), Number(f.por_caja ?? 1))} de{' '}
                        {textoCajas(Number(f.tope ?? 0), Number(f.por_caja ?? 1))}
                      </span>
                    ) : f.ocupada_por ? (
                      <span className="flex items-start gap-1.5 text-sm text-rojo">
                        <Icon name="error" className="!text-[18px]" />
                        <span>
                          No queda nada de este producto, y la posición la tiene {f.ocupada_por}:
                          hay que sacarlo primero. Caben{' '}
                          {textoCajas(Number(f.tope ?? 0), Number(f.por_caja ?? 1))}.
                        </span>
                      </span>
                    ) : (
                      <span className="text-sm text-azul/70">
                        Está vacía, y caben{' '}
                        {textoCajas(Number(f.tope ?? 0), Number(f.por_caja ?? 1))}
                      </span>
                    )}

                    {f.sacar_de ? (
                      <span className="flex items-center gap-1.5 text-sm">
                        <Icon name="moving" className="!text-[18px] text-azul/60" />
                        Sácalo de <span className="tabular-nums">{f.sacar_de}</span>
                        {f.vence_origen ? (
                          <span className="text-azul/60">· vence {fecha(f.vence_origen)}</span>
                        ) : null}
                      </span>
                    ) : (
                      <span className="flex items-center gap-1.5 text-sm text-rojo">
                        <Icon name="error" className="!text-[18px]" />
                        No hay de este producto en almacén
                      </span>
                    )}
                  </li>
                ))}
              </ul>

              {ocultas > 0 ? (
                <Link
                  href="/reabastecer?todas=1"
                  className="text-sm underline underline-offset-4"
                >
                  Ver {plural(ocultas, 'posición más', 'posiciones más')}
                </Link>
              ) : null}
            </section>
          )}
        </>
      ) : null}
    </main>
  )
}
