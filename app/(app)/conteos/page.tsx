import { requirePermission } from '@/lib/auth/session'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { Lanzar, type Opcion } from './lanzar'
import { plural } from '@/lib/plural'
import { fechaYHora } from '@/lib/warehouse/hora'
import { textoCajas } from '@/lib/cajas'

export const metadata = { title: 'Mandar a contar · WMS Palmerola' }

const NIVELES = [0, 1, 2, 3, 4, 5, 6]

/** Las clases de zona, dichas como las dice la bodega. Igual que en Áreas. */
const CLASES: Record<string, string> = {
  floor: 'Todo el piso',
  rack: 'Todos los racks',
  staging: 'Los andenes',
  quarantine: 'Cuarentena',
  returns: 'Devoluciones',
}

/**
 * La diferencia en cajas y sueltas, que es como se cuenta en la bodega.
 *
 * Partida en dos, no en un decimal: en picking casi nunca sobra o falta un número redondo de
 * cajas, y «-20.21 cajas» no le dice nada a nadie.
 */
const diferencia = (r: { diferencia: number | null; por_caja: number | null }) => {
  const unidades = Number(r.diferencia ?? 0)
  if (unidades === 0) return 'cuadra'
  return `${unidades > 0 ? '+' : '-'}${textoCajas(Math.abs(unidades), Number(r.por_caja || 1))}`
}

/**
 * El panel del conteo cíclico: lanzarlo, ver lo que está abierto y ver quién falla.
 *
 * El porcentaje de inexactitud es por persona a propósito: es para saber a quién hay que
 * acompañar, no para castigar. Salen los dos números porque dicen cosas distintas —cuántas
 * veces encontró un descuadre, y de qué tamaño eran.
 */
export default async function ConteosPage() {
  await requirePermission('conteo:lanzar')
  const supabase = await createSupabaseServerClient()

  const [
    { data: zonas },
    { data: areas },
    { data: abiertos },
    { data: gente },
    { data: ultimos },
    { data: productos },
  ] = await Promise.all([
      supabase.from('zone').select('code, name, kind').order('code'),
      // Sólo las áreas que tienen posiciones. El desplegable ofrecía todas, las virtuales
      // incluidas —el desguace y los contenedores—, y un conteo de un área sin una sola
      // posición no cuenta nada. Calidad entra sola en cuanto tenga espacios marcados
      // (migración 0132), y ahí sí hay algo que contar.
      supabase.from('area_occupancy').select('code, name, total').gt('total', 0).order('code'),
      supabase.from('conteos_pendientes').select('task_id, posicion, assigned_to, status'),
      supabase.from('inexactitud').select('*').order('conteos', { ascending: false }),
      supabase
        .from('recuentos')
        .select('id, counted_at, persona, posicion, sku, diferencia, por_caja')
        .order('counted_at', { ascending: false })
        .limit(20),
      // Sólo lo que hay en la bodega: mandar a contar un producto del que no queda nada no
      // cuenta nada. El tope es el de PostgREST, que corta en mil sin decirlo; si algún día se
      // pasa de ahí, el campo sigue aceptando un código escrito a mano y la base lo resuelve.
      supabase
        .from('productos_con_existencia')
        .select('sku, producto, posiciones')
        .order('sku')
        .limit(1000),
    ])

  const porZona: Opcion[] = (zonas ?? []).map((z) => ({
    valor: z.code ?? '',
    nombre: z.name ?? z.code ?? '',
  }))
  // Una clase que sólo tiene una zona sale dos veces con el mismo nombre —«Cuarentena» como
  // clase y como zona—, y el que escoge no sabe cuál es cuál. Sólo vale la pena decir «todos
  // los racks» cuando hay más de uno.
  const porClase: Opcion[] = [...new Set((zonas ?? []).map((z) => z.kind))].flatMap((k) => {
    const nombre = k ? CLASES[k] : undefined
    const cuantas = (zonas ?? []).filter((z) => z.kind === k).length
    return k && nombre && cuantas > 1 ? [{ valor: k, nombre }] : []
  })

  const pendientes = abiertos ?? []
  const sinDueno = pendientes.filter((t) => !t.assigned_to).length

  return (
    <main className="flex flex-1 flex-col gap-6 p-4 pb-8 md:p-8">
      <h1 className="text-xl">Mandar a contar</h1>

      <Lanzar
        zonas={[...porClase, ...porZona]}
        areas={(areas ?? []).map((a) => ({ valor: a.code ?? '', nombre: a.name ?? a.code ?? '' }))}
        niveles={NIVELES}
        productos={(productos ?? []).map((p) => ({
          // El valor es lo que queda escrito en el campo, así que lleva el código delante: es
          // lo que la base lee para saber de qué producto se habla.
          valor: `${p.sku} · ${p.producto}`,
          nombre: plural(Number(p.posiciones ?? 0), 'posición', 'posiciones'),
        }))}
      />

      {pendientes.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg">Abierto ahora</h2>
          {/*
            Decía «1 posición por contar, 1 esperando en la cola»: la misma cosa dos veces con
            palabras distintas. Lo que importa es cuántas quedan sin dueño, y eso se dice una.
          */}
          <p className="text-sm text-azul/70">
            {plural(pendientes.length, 'posición', 'posiciones')} por contar
            {sinDueno === 0
              ? ', todas repartidas'
              : sinDueno === pendientes.length
                ? ', ninguna repartida todavía'
                : `, ${sinDueno} sin repartir`}
            .
          </p>
        </section>
      ) : null}

      {(gente ?? []).length > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg">Inexactitud por persona</h2>
          <ul className="flex flex-col divide-y divide-borde text-sm">
            {(gente ?? []).map((g) => (
              <li key={g.profile_id} className="flex items-baseline gap-3 py-2">
                <span className="min-w-0 flex-1 truncate">{g.persona ?? 'Sin nombre'}</span>
                <span className="shrink-0 tabular-nums text-azul/60">
                  {g.descuadres} de {g.conteos}
                </span>
                <span className="w-16 shrink-0 text-right tabular-nums">
                  {Number(g.pct_conteos_con_descuadre ?? 0)}%
                </span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-azul/50">
            Cuántos de sus conteos no cuadraron. La columna del medio es descuadres sobre
            conteos.
          </p>
        </section>
      ) : null}

      {(ultimos ?? []).length > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg">Últimos recuentos</h2>
          <ul className="flex flex-col divide-y divide-borde text-sm">
            {/*
              En dos renglones, no en cuatro columnas: «-20 cajas y 21 sueltas» al lado de la
              fecha, la posición y el nombre no cabe en un teléfono de 395 px, y lo que se
              salía de la pantalla era justo el número.
            */}
            {(ultimos ?? []).map((r) => (
              <li key={r.id} className="flex flex-col gap-0.5 py-2">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="shrink-0 tabular-nums">{r.posicion}</span>
                  <span className="shrink-0 tabular-nums">{diferencia(r)}</span>
                </span>
                <span className="flex items-baseline justify-between gap-3 text-azul/60">
                  <span className="min-w-0 truncate">
                    {r.sku} · {r.persona ?? ''}
                  </span>
                  <span className="shrink-0 tabular-nums">{fechaYHora(r.counted_at)}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </main>
  )
}
