import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requirePermission } from '@/lib/auth/session'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { textoCajas } from '@/lib/cajas'
import { plural } from '@/lib/plural'
import { nombrePosicion } from '@/lib/posiciones'

const numero = (n: number) => Math.round(n).toLocaleString('es-HN')

/**
 * Lo que se llevó un camión, línea por línea.
 *
 * Lo pedido, lo surtido, lo que el chequeador dijo que subió, y de qué posiciones salió cada
 * cosa. Eso último es lo que contesta «¿de dónde salió este producto?» cuando el cliente
 * reclama un lote, y lo que no se podía ver en ninguna pantalla.
 */
export default async function DespachoDelHistorico({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  await requirePermission('historico:ver')
  const { id } = await params
  const supabase = await createSupabaseServerClient()

  const [{ data: camion }, { data: lineas }] = await Promise.all([
    supabase
      .from('despacho_progreso')
      .select('id, code, transporte, entregas, customer, status, anden, lineas, pedido, surtido')
      .eq('id', id)
      .maybeSingle(),
    supabase.rpc('detalle_de_despacho', { p_order_id: id }),
  ])

  if (!camion) notFound()

  const filas = lineas ?? []
  const pedidas = filas.reduce((suma, l) => suma + Number(l.pedidas ?? 0), 0)
  const subieron = filas.reduce((suma, l) => suma + Number(l.subieron ?? 0), 0)
  const falto = pedidas - subieron

  return (
    <main className="flex flex-1 flex-col gap-4 p-4 pb-8 md:p-8 xl:max-w-5xl">
      <div>
        <Link href="/historico?tipo=despachos" className="text-sm underline underline-offset-4">
          Histórico
        </Link>
        <h1 className="mt-2 text-xl tabular-nums">{camion.transporte ?? camion.code}</h1>
        <p className="text-sm text-azul/60">
          {[
            camion.customer,
            camion.anden ? nombrePosicion(camion.anden) : 'sin andén',
            camion.status === 'SHIPPED' ? 'salió' : camion.status,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {(camion.entregas ?? []).length > 0 ? (
          <p className="mt-1 font-mono text-xs text-azul/60">
            {(camion.entregas ?? []).join(' · ')}
          </p>
        ) : null}
      </div>

      <dl className="grid grid-cols-3 gap-3 text-sm">
        {[
          ['Pedido', numero(pedidas)],
          ['Subió', numero(subieron)],
          ['Faltó', numero(Math.max(falto, 0))],
        ].map(([titulo, valor]) => (
          <div key={titulo} className="flex flex-col gap-0.5 rounded-xl bg-azul-08 p-3">
            <span className="text-azul/60">{titulo}</span>
            <span className="tabular-nums">{valor}</span>
          </div>
        ))}
      </dl>

      {filas.length === 0 ? (
        <p className="text-azul/60">Este camión salió sin líneas.</p>
      ) : (
        <>
          <p className="text-sm text-azul/70">
            {plural(filas.length, 'línea', 'líneas')} ·{' '}
            {filas.filter((l) => l.chequeada).length} chequeadas
          </p>

          <ul className="flex flex-col divide-y divide-borde">
            {filas.map((l) => {
              const porCaja = Number(l.por_caja ?? 1) || 1
              const corta = Number(l.subieron ?? 0) < Number(l.pedidas ?? 0)
              return (
                <li key={l.linea} className="flex flex-col gap-1 py-3">
                  <div className="flex items-baseline gap-3">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{l.producto}</span>
                      <span className="block text-sm text-azul/60">
                        línea {l.linea} · {l.sku}
                      </span>
                    </span>
                    <span className="shrink-0 text-right tabular-nums">
                      <span className="block">
                        {textoCajas(Number(l.subieron ?? 0), porCaja)}
                      </span>
                      {corta ? (
                        <span className="block text-sm text-rojo">
                          de {textoCajas(Number(l.pedidas ?? 0), porCaja)}
                        </span>
                      ) : null}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-azul/70">
                    {!l.chequeada ? <span className="text-rojo">sin chequear</span> : null}
                    {Number(l.surtidas ?? 0) !== Number(l.subieron ?? 0) ? (
                      <span>se surtieron {numero(Number(l.surtidas ?? 0))}</span>
                    ) : null}
                    {(l.desde ?? []).length > 0 ? (
                      <span>salió de {(l.desde ?? []).map(nombrePosicion).join(' · ')}</span>
                    ) : null}
                  </div>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </main>
  )
}
