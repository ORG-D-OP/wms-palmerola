import { z } from 'zod'
import { requirePermission } from '@/lib/auth/session'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { textoCajas } from '@/lib/cajas'
import { fecha } from '@/lib/fechas'
import { palabra, plural } from '@/lib/plural'
import { nombrePosicion } from '@/lib/posiciones'
import { Horizonte } from './horizonte'

export const metadata = { title: 'Por vencer · WMS Palmerola' }

/**
 * Lo que cabe leer de una sentada, y el seguro contra el corte mudo de PostgREST, que son mil
 * filas sin aviso. La función ya viene agregada por lote, así que llegar aquí con un horizonte
 * razonable es difícil; si pasa, la lista lo dice en vez de quedarse corta en silencio.
 */
const TOPE = 500

/** Lo que el jefe escribe en el campo. Fuera de rango manda el horizonte del sitio. */
const DIAS = z.coerce.number().int().min(1).max(365)

const cuantoFalta = (dias: number) => {
  if (dias < 0) return `Venció hace ${plural(-dias, 'día', 'días')}`
  if (dias === 0) return 'Vence hoy'
  return `${palabra(dias, 'Falta', 'Faltan')} ${plural(dias, 'día', 'días')}`
}

/**
 * Lo que está por vencerse, de lo que falta menos a lo que falta más.
 *
 * La pregunta con la que se decide bajar un precio o devolverle el lote al proveedor mientras
 * todavía vale algo, y no había pantalla que la contestara. Lo ya vencido sale también, de
 * primero y en rojo: hasta hoy sólo se descubría porque el reparto lo saltaba (migración 0077).
 *
 * Agrupado por producto y, dentro, por lote: el mismo lote parado en ocho huecos es un
 * renglón con sus ocho posiciones, porque lo que se decide es qué hacer con el lote.
 */
export default async function PorVencerPage({
  searchParams,
}: {
  searchParams: Promise<{ dias?: string }>
}) {
  await requirePermission('vencimientos:ver')
  const { dias } = await searchParams
  const pedido = DIAS.safeParse(dias)
  const supabase = await createSupabaseServerClient()

  const [{ data: delSitio }, { data, error }] = await Promise.all([
    supabase.rpc('horizonte_de_vencimiento'),
    supabase
      .rpc('por_vencer', pedido.success ? { p_dias: pedido.data } : {})
      .limit(TOPE),
  ])

  const filas = data ?? []
  const horizonte = pedido.success ? pedido.data : delSitio
  const total = filas[0]?.renglones ?? 0
  const vencidos = filas.filter((f) => Number(f.dias) < 0).length

  // Un producto por bloque, en el orden en que vienen las filas: la primera de cada uno es la
  // que antes vence, así que los productos salen ordenados por su lote más urgente.
  const porProducto = new Map<string, { cabeza: (typeof filas)[number]; lotes: typeof filas }>()
  for (const f of filas) {
    const grupo = porProducto.get(f.sku ?? '')
    if (grupo) grupo.lotes.push(f)
    else porProducto.set(f.sku ?? '', { cabeza: f, lotes: [f] })
  }

  return (
    <main className="flex flex-1 flex-col gap-4 p-4 pb-8 md:p-8">
      <h1 className="text-xl">Por vencer</h1>

      {horizonte === null ? (
        <p className="text-sm text-azul/60">No se pudo leer el horizonte de aviso del sitio.</p>
      ) : (
        <Horizonte dias={horizonte} />
      )}

      {error ? (
        <p className="text-sm text-azul/60">No se pudo consultar.</p>
      ) : filas.length === 0 ? (
        <p className="text-azul/60">
          No hay nada con fecha dentro de {plural(horizonte ?? 0, 'día', 'días')}.
        </p>
      ) : (
        <>
          <p className="text-sm text-azul/60">
            {plural(total, 'lote', 'lotes')} en {plural(porProducto.size, 'producto', 'productos')}
            {vencidos > 0 ? ` · ${plural(vencidos, 'ya vencido', 'ya vencidos')}` : ''}
          </p>

          <ul className="flex flex-col divide-y divide-borde">
            {[...porProducto.values()].map(({ cabeza, lotes }) => (
              <li key={cabeza.sku} className="flex flex-col gap-2 py-3">
                <div className="flex items-baseline gap-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{cabeza.producto}</span>
                    <span className="block text-sm text-azul/60">{cabeza.sku}</span>
                  </span>
                  <span className="shrink-0 text-right text-sm text-azul/60 tabular-nums">
                    {textoCajas(
                      lotes.reduce((a, f) => a + Number(f.unidades ?? 0), 0),
                      Number(cabeza.por_caja || 1),
                    )}
                  </span>
                </div>

                <ul className="flex flex-col gap-1.5">
                  {lotes.map((f) => (
                    <li
                      key={`${f.lot ?? ''}-${f.expiry_date}`}
                      className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-sm"
                    >
                      <span className={Number(f.dias) < 0 ? 'text-rojo' : ''}>
                        {cuantoFalta(Number(f.dias))}
                      </span>
                      <span className="tabular-nums">{fecha(f.expiry_date)}</span>
                      {f.lot ? <span className="text-azul/70">lote {f.lot}</span> : null}
                      <span className="tabular-nums text-azul/70">
                        {textoCajas(Number(f.unidades ?? 0), Number(f.por_caja || 1))}
                      </span>
                      {Number(f.apartadas) > 0 ? (
                        <span className="tabular-nums text-azul/70">
                          {Number(f.apartadas).toLocaleString('es-HN')} apartadas
                        </span>
                      ) : null}
                      <span className="text-azul/60">
                        {(f.posiciones ?? []).map(nombrePosicion).join(', ')}
                      </span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>

          {filas.length === TOPE ? (
            <p className="text-sm text-azul/60">
              Mostrando los primeros {TOPE} de {total}. Baja los días para ver lo urgente.
            </p>
          ) : null}
        </>
      )}
    </main>
  )
}
