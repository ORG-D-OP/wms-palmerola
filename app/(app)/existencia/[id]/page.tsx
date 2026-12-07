import Link from 'next/link'
import { notFound } from 'next/navigation'
import { z } from 'zod'
import { requirePermission } from '@/lib/auth/session'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { textoCajas } from '@/lib/cajas'
import { fecha } from '@/lib/fechas'
import { plural } from '@/lib/plural'
import { nombrePosicion } from '@/lib/posiciones'

/**
 * El tope de renglones que se leen, y el seguro contra el corte mudo de PostgREST.
 *
 * Hace falta de verdad: la Manteca Issima Líquida está en **174 posiciones**, un pallet del
 * mismo lote en cada una. Agrupado por lote eso es un renglón; sin agrupar era una pared de
 * 174 renglones idénticos.
 */
const TOPE = 500

/** Los mismos filtros de la lista, que viajan hasta aquí para que el clic no mienta. */
const FILTROS = z.object({
  zona: z.string().trim().max(12).optional(),
  donde: z.enum(['piso', 'rack']).optional(),
  solo: z.enum(['disponible', 'apartado', 'vencido']).optional(),
  vence: z.coerce.number().int().min(1).max(365).optional(),
})

const enDias = (desde: string, dias: number) => {
  const d = new Date(`${desde}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + dias)
  return d.toISOString().slice(0, 10)
}

/** Las posiciones de un lote, sin convertir el renglón en un párrafo. */
const CODIGOS_A_LA_VISTA = 12

/**
 * Dónde está repartido un producto.
 *
 * El desglose del renglón de la lista, **agrupado por lote**: el mismo lote parado en ocho
 * huecos es un renglón con sus ocho posiciones, porque lo que se decide se decide por lote.
 * En orden FEFO, que es el orden en que la bodega lo va a sacar, así que el primer renglón es
 * el que toca mover.
 *
 * Los filtros de la lista llegan hasta aquí a propósito. Sin eso, tocar un renglón que dice
 * «19 posiciones vencidas» abría una pantalla que decía 174, y las dos cifras eran ciertas:
 * una del producto filtrado y otra del producto entero. Dos números distintos para el mismo
 * clic es lo que hace que nadie vuelva a confiar en la pantalla.
 */
export default async function ExistenciaDeProducto({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  await requirePermission('existencia:ver')
  const { id } = await params

  const crudos = await searchParams
  const puestos: Record<string, string> = {}
  for (const [clave, valor] of Object.entries(crudos)) {
    if (typeof valor === 'string' && valor) puestos[clave] = valor
  }
  const leidos = FILTROS.safeParse(puestos)
  const filtros = leidos.success ? leidos.data : {}
  const filtrado = Object.keys(filtros).length > 0

  const supabase = await createSupabaseServerClient()

  // El día lo dice la bodega y no el servidor, que vive en UTC: es la misma fecha con la que
  // la lista decidió qué está vencido, así que las dos pantallas tienen que usar la misma.
  const { data: hoy } = await supabase.rpc('hoy_de_bodega')

  let consulta = supabase
    .from('inventario')
    .select(
      'id, lot, expiry_date, qty_base, qty_allocated, disponible, por_caja, location_code, level, zone_code, area_name, lpn_code',
    )
    .eq('product_id', id)

  if (filtros.zona) consulta = consulta.eq('zone_code', filtros.zona)
  if (filtros.donde === 'piso') consulta = consulta.eq('level', 0)
  if (filtros.donde === 'rack') consulta = consulta.gt('level', 0)
  if (filtros.solo === 'disponible') consulta = consulta.gt('disponible', 0)
  if (filtros.solo === 'apartado') consulta = consulta.gt('qty_allocated', 0)
  if (filtros.solo === 'vencido' && hoy) consulta = consulta.lt('expiry_date', hoy)
  if (filtros.vence && hoy) {
    consulta = consulta.not('expiry_date', 'is', null).lte('expiry_date', enDias(hoy, filtros.vence))
  }

  const [{ data: producto }, { data: filas }] = await Promise.all([
    supabase.from('product').select('id, sku, name, requires_fefo').eq('id', id).maybeSingle(),
    consulta
      // FEFO: lo que antes vence primero, y lo que no tiene fecha al final. Dentro de la misma
      // fecha, por posición, que es como se camina la bodega.
      .order('expiry_date', { ascending: true, nullsFirst: false })
      .order('location_code', { ascending: true })
      .limit(TOPE),
  ])

  if (!producto) notFound()

  const renglones = filas ?? []
  const porCaja = Number(renglones[0]?.por_caja ?? 1) || 1
  const unidades = renglones.reduce((suma, f) => suma + Number(f.qty_base ?? 0), 0)
  const apartadas = renglones.reduce((suma, f) => suma + Number(f.qty_allocated ?? 0), 0)

  // Un renglón por lote y vencimiento, en el orden en que vienen las filas, que ya es FEFO.
  const lotes = new Map<
    string,
    {
      lot: string | null
      expiry: string | null
      unidades: number
      apartadas: number
      posiciones: string[]
      areas: Set<string>
      pallets: number
    }
  >()
  for (const f of renglones) {
    const clave = `${f.lot ?? ''}|${f.expiry_date ?? ''}`
    const grupo = lotes.get(clave) ?? {
      lot: f.lot,
      expiry: f.expiry_date,
      unidades: 0,
      apartadas: 0,
      posiciones: [],
      areas: new Set<string>(),
      pallets: 0,
    }
    grupo.unidades += Number(f.qty_base ?? 0)
    grupo.apartadas += Number(f.qty_allocated ?? 0)
    if (f.location_code) grupo.posiciones.push(f.location_code)
    const donde = f.area_name ?? f.zone_code
    if (donde) grupo.areas.add(donde)
    if (f.lpn_code) grupo.pallets += 1
    lotes.set(clave, grupo)
  }

  return (
    <main className="flex flex-1 flex-col gap-4 p-4 pb-8 md:p-8 xl:max-w-5xl">
      <div>
        <Link href="/existencia" className="text-sm underline underline-offset-4">
          Existencia
        </Link>
        <h1 className="mt-2 text-xl">{producto.name}</h1>
        <p className="text-sm text-azul/60">
          {producto.sku}
          {producto.requires_fefo ? ' · se surte por vencimiento' : ''}
        </p>
      </div>

      {/* Qué parte del producto se está viendo, dicho antes de los números y no después. */}
      {filtrado ? (
        <p className="rounded-xl bg-celeste/15 p-3 text-sm">
          Sólo{' '}
          {[
            filtros.zona ? `la zona ${filtros.zona}` : null,
            filtros.donde ? `lo de ${filtros.donde}` : null,
            filtros.solo === 'vencido' ? 'lo vencido' : null,
            filtros.solo === 'apartado' ? 'lo que tiene apartado' : null,
            filtros.solo === 'disponible' ? 'lo que tiene disponible' : null,
            filtros.vence ? `lo que vence en ${filtros.vence} días` : null,
          ]
            .filter(Boolean)
            .join(', ')}
          .{' '}
          <Link href={`/existencia/${id}`} className="underline underline-offset-4">
            Ver el producto entero
          </Link>
        </p>
      ) : null}

      {renglones.length === 0 ? (
        <p className="text-azul/60">
          {filtrado ? 'Nada de este producto cumple esos filtros.' : 'Sin existencia en la bodega.'}
        </p>
      ) : (
        <>
          <dl className="grid grid-cols-3 gap-3 text-sm">
            {[
              ['En existencia', textoCajas(unidades, porCaja)],
              ['Apartado', textoCajas(apartadas, porCaja)],
              ['Disponible', textoCajas(unidades - apartadas, porCaja)],
            ].map(([titulo, valor]) => (
              <div key={titulo} className="flex flex-col gap-0.5 rounded-xl bg-azul-08 p-3">
                <span className="text-azul/60">{titulo}</span>
                <span className="tabular-nums">{valor}</span>
              </div>
            ))}
          </dl>

          <p className="text-sm text-azul/70">
            {plural(lotes.size, 'lote', 'lotes')} en{' '}
            {plural(
              new Set(renglones.map((f) => f.location_code)).size,
              'posición',
              'posiciones',
            )}
          </p>

          <ul className="flex flex-col divide-y divide-borde">
            {[...lotes.values()].map((l) => (
              <li key={`${l.lot}|${l.expiry}`} className="flex flex-col gap-1 py-3">
                <div className="flex items-baseline gap-3">
                  <span className="min-w-0 flex-1">
                    <span className="block">
                      {l.expiry ? `Vence ${fecha(l.expiry)}` : 'Sin vencimiento'}
                    </span>
                    <span className="block text-sm text-azul/60">
                      {l.lot ? `lote ${l.lot}` : 'sin lote'} · {[...l.areas].join(' · ')}
                    </span>
                  </span>
                  <span className="shrink-0 text-right tabular-nums">
                    <span className="block">{textoCajas(l.unidades, porCaja)}</span>
                    {l.apartadas > 0 ? (
                      <span className="block text-sm text-azul/70">
                        {textoCajas(l.unidades - l.apartadas, porCaja)} libres
                      </span>
                    ) : null}
                  </span>
                </div>

                <p className="text-sm text-azul/70">
                  {plural(l.posiciones.length, 'posición', 'posiciones')}
                  {l.pallets > 0 ? ` · ${plural(l.pallets, 'pallet', 'pallets')}` : ''}
                </p>
                <p className="font-mono text-xs text-azul/60">
                  {l.posiciones.slice(0, CODIGOS_A_LA_VISTA).map(nombrePosicion).join(' · ')}
                  {l.posiciones.length > CODIGOS_A_LA_VISTA
                    ? ` y ${l.posiciones.length - CODIGOS_A_LA_VISTA} más`
                    : ''}
                </p>
              </li>
            ))}
          </ul>

          {renglones.length === TOPE ? (
            <p className="text-sm text-azul/60">
              Leídos los primeros {TOPE} renglones. Filtra por zona para verlo completo.
            </p>
          ) : null}
        </>
      )}

      <Link href={`/productos/${producto.id}`} className="text-sm underline underline-offset-4">
        Ver la ficha del producto
      </Link>
    </main>
  )
}
