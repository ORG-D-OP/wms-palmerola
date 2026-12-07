import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requirePermission } from '@/lib/auth/session'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { textoCajas } from '@/lib/cajas'
import { fecha } from '@/lib/fechas'
import { plural } from '@/lib/plural'
import { nombrePosicion } from '@/lib/posiciones'

/**
 * Dónde está repartido un producto.
 *
 * El desglose del renglón de la lista: cada quant —posición, lote, vencimiento y pallet— con
 * lo que tiene y lo que de eso ya está apartado. En orden FEFO, que es el orden en que la
 * bodega lo va a sacar, así que el primer renglón es el que toca mover.
 */
export default async function ExistenciaDeProducto({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  await requirePermission('inventario:ver')
  const { id } = await params
  const supabase = await createSupabaseServerClient()

  const [{ data: producto }, { data: filas }] = await Promise.all([
    supabase.from('product').select('id, sku, name, requires_fefo').eq('id', id).maybeSingle(),
    supabase
      .from('inventario')
      .select(
        'id, lot, expiry_date, qty_base, qty_allocated, disponible, cajas, sueltas, por_caja, location_code, level, zone_code, area_name, lpn_code',
      )
      .eq('product_id', id)
      // FEFO: lo que antes vence primero, y lo que no tiene fecha al final. Dentro de la misma
      // fecha, por posición, que es como se camina la bodega.
      .order('expiry_date', { ascending: true, nullsFirst: false })
      .order('location_code', { ascending: true }),
  ])

  if (!producto) notFound()

  const renglones = filas ?? []
  const porCaja = Number(renglones[0]?.por_caja ?? 1) || 1
  const unidades = renglones.reduce((suma, f) => suma + Number(f.qty_base ?? 0), 0)
  const apartadas = renglones.reduce((suma, f) => suma + Number(f.qty_allocated ?? 0), 0)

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

      {renglones.length === 0 ? (
        <p className="text-azul/60">Sin existencia en la bodega.</p>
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
            {plural(renglones.length, 'renglón', 'renglones')} en{' '}
            {plural(new Set(renglones.map((f) => f.location_code)).size, 'posición', 'posiciones')}
          </p>

          <ul className="flex flex-col divide-y divide-borde">
            {renglones.map((f) => (
              <li key={f.id} className="flex flex-col gap-1 py-3">
                <div className="flex items-baseline gap-3">
                  <span className="min-w-0 flex-1">
                    <span className="block tabular-nums">{nombrePosicion(f.location_code)}</span>
                    <span className="block text-sm text-azul/60">
                      {f.area_name ?? f.zone_code}
                      {Number(f.level) > 0 ? ` · nivel ${f.level}` : ' · piso'}
                    </span>
                  </span>
                  <span className="shrink-0 text-right tabular-nums">
                    <span className="block">
                      {textoCajas(Number(f.qty_base ?? 0), Number(f.por_caja ?? 1) || 1)}
                    </span>
                    {Number(f.qty_allocated ?? 0) > 0 ? (
                      <span className="block text-sm text-azul/70">
                        {textoCajas(Number(f.disponible ?? 0), Number(f.por_caja ?? 1) || 1)} libres
                      </span>
                    ) : null}
                  </span>
                </div>

                <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-azul/70">
                  {f.lot ? <span>lote {f.lot}</span> : null}
                  {f.expiry_date ? <span>vence {fecha(f.expiry_date)}</span> : null}
                  {f.lpn_code ? <span className="font-mono text-xs">{f.lpn_code}</span> : null}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      <Link href={`/productos/${producto.id}`} className="text-sm underline underline-offset-4">
        Ver la ficha del producto
      </Link>
    </main>
  )
}
