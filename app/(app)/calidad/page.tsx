import Link from 'next/link'
import { requirePermission } from '@/lib/auth/session'
import { can } from '@/lib/auth/roles'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { plural } from '@/lib/plural'
import { CalidadForm } from './calidad-form'
import { fecha } from '@/lib/fechas'

export const metadata = { title: 'Calidad · WMS Palmerola' }

/**
 * El producto retenido, y la puerta de salida del inventario.
 *
 * Hasta la 0132 no había ninguna de las dos: calidad era un área virtual sin posiciones y
 * nadie le mandaba nada, así que un pallet mojado se quedaba en su hueco, apartable y
 * surtible, hasta que alguien lo arreglara en SAP.
 *
 * Los espacios de calidad los marca el jefe de bodega desde Áreas, igual que los de
 * retornables: es él quien sabe qué esquina de la bodega es ésa. Mientras no haya ninguno la
 * pantalla lo dice de entrada en lugar de dejar escanear para contestar que no, que es lo que
 * hacía Retornables antes de arreglarlo.
 */
export default async function CalidadPage() {
  const user = await requirePermission('inventario:ajustar')

  const supabase = await createSupabaseServerClient()
  const [{ data: espacios }, { data: motivos }, { data: retenido }] = await Promise.all([
    supabase.from('area_occupancy').select('total').eq('code', 'CALIDAD').maybeSingle(),
    supabase.from('motivo_de_desguace').select('code, name, description'),
    supabase
      .from('en_calidad')
      .select('posicion, matricula, sku, producto, qty_base, lot, expiry_date, nota, desde, quien')
      .order('desde'),
  ])

  const total = Number(espacios?.total ?? 0)
  const puedeMarcar = can(user.roles, 'areas:administrar')

  if (total === 0) {
    return (
      <main className="flex w-full max-w-md flex-1 flex-col gap-6 p-4 pb-8 md:p-8">
        <h1 className="text-xl">Calidad</h1>
        <div className="flex flex-col gap-3 rounded-2xl bg-azul-08 p-4">
          <p>Todavía no hay ningún espacio de calidad en la bodega.</p>
          <p className="text-sm text-azul/70">
            Hay que marcar primero qué posiciones son las del producto retenido: se escoge el
            rango en Áreas y se le cambia el área a Calidad. Son espacios de pallet de verdad,
            no una lista: el producto se mueve ahí y de ahí vuelve.
          </p>
          {puedeMarcar ? (
            <Link href="/areas" className="text-sm underline underline-offset-4">
              Ir a Áreas a marcarlos
            </Link>
          ) : (
            <p className="text-sm text-azul/60">Los marca el jefe de bodega.</p>
          )}
        </div>
      </main>
    )
  }

  const filas = retenido ?? []

  return (
    <main className="flex w-full max-w-md flex-1 flex-col gap-6 p-4 pb-8 md:p-8">
      <div>
        <h1 className="text-xl">Calidad</h1>
        <p className="text-sm text-azul/60">
          Retener producto que no está bueno, soltarlo cuando se revisó, o sacarlo del
          inventario.
        </p>
      </div>

      <CalidadForm
        motivos={(motivos ?? [])
          .filter((m) => m.code !== null)
          .map((m) => ({ code: m.code ?? '', name: m.name ?? '', description: m.description }))}
      />

      <section className="flex flex-col gap-2">
        <h2 className="text-sm text-azul/60">
          {filas.length > 0
            ? `Retenido ahora · ${plural(filas.length, 'pallet', 'pallets')}`
            : 'Retenido ahora'}
        </h2>
        {filas.length === 0 ? (
          <p className="text-sm text-azul/60">
            No hay nada retenido. Hay {plural(total, 'espacio', 'espacios')} de calidad libres.
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-borde text-sm">
            {filas.map((f) => (
              <li key={`${f.posicion}-${f.matricula ?? f.sku}`} className="flex flex-col gap-0.5 py-2.5">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate">
                    {f.sku} {f.producto}
                  </span>
                  <span className="shrink-0 tabular-nums text-azul/70">{f.posicion}</span>
                </span>
                <span className="text-azul/60">
                  {f.matricula ?? 'Cajas sueltas'}
                  {` · ${plural(Number(f.qty_base ?? 0), 'unidad', 'unidades')}`}
                  {f.lot ? ` · Lote ${f.lot}` : ''}
                  {f.expiry_date ? ` · Vence ${fecha(f.expiry_date)}` : ''}
                </span>
                {f.nota ? <span className="text-azul/70">{f.nota}</span> : null}
                {f.quien ? <span className="text-azul/50">Lo retuvo {f.quien}</span> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  )
}
