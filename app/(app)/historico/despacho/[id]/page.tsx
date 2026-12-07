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

  const [{ data: camion }, { data: lineas }, { data: marchamos }] = await Promise.all([
    supabase
      .from('despacho_progreso')
      .select('id, code, transporte, entregas, customer, status, anden, lineas, pedido, surtido')
      .eq('id', id)
      .maybeSingle(),
    supabase.rpc('detalle_de_despacho', { p_order_id: id }),
    supabase.rpc('marchamos_del_camion', { p_order_id: id }),
  ])

  if (!camion) notFound()

  const filas = lineas ?? []
  const pedidas = filas.reduce((suma, l) => suma + Number(l.pedidas ?? 0), 0)
  const subieron = filas.reduce((suma, l) => suma + (l.consta ? Number(l.subieron ?? 0) : 0), 0)
  // De las líneas sin número no se resta nada: no subieron cero, no se sabe qué subieron.
  const sinDato = filas.filter((l) => !l.consta).length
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

      {/*
        Con qué marchamos se cerró, y quién los puso. Es lo primero que se mira cuando un
        cliente dice que el camión llegó abierto, y de los camiones de antes del 07/12/2026 no
        se dice nada en lugar de decir que no llevaban: no había dónde anotarlo.
      */}
      {(marchamos ?? []).length > 0 ? (
        <div className="flex flex-col gap-1 rounded-xl bg-azul-08 p-3 text-sm">
          <span className="text-azul/60">
            {plural((marchamos ?? []).length, 'Marchamo', 'Marchamos')}
          </span>
          {(marchamos ?? []).map((m) => (
            <span key={m.codigo} className="tabular-nums">
              {m.codigo}
              {[m.puso, m.cuando].filter(Boolean).length > 0 ? (
                <span className="text-azul/60">
                  {' '}
                  · {[m.puso, m.cuando].filter(Boolean).join(' · ')}
                </span>
              ) : null}
            </span>
          ))}
        </div>
      ) : null}

      <dl className="grid grid-cols-3 gap-3 text-sm">
        {[
          ['Pedido', numero(pedidas)],
          ['Subió', sinDato === filas.length && filas.length > 0 ? 'sin dato' : numero(subieron)],
          ['Faltó', sinDato > 0 ? 'no consta' : numero(Math.max(falto, 0))],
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
            {sinDato > 0 ? ` · ${sinDato} sin dato de lo que subió` : ''}
          </p>

          {/*
            Dicho una vez y arriba, para que nadie lea los renglones creyendo que el hueco es
            un cero. El rastro que lo contestaba se vació el 3 de diciembre.
          */}
          {sinDato > 0 ? (
            <p className="rounded-xl bg-celeste/15 p-3 text-sm">
              De {sinDato === filas.length ? 'ninguna línea' : `${sinDato} líneas`} consta qué
              subió: nadie las chequeó, y lo que se surtió ya no queda registrado. No es que
              subiera cero.
            </p>
          ) : null}

          <ul className="flex flex-col divide-y divide-borde">
            {filas.map((l) => {
              const porCaja = Number(l.por_caja ?? 1) || 1
              const corta = l.consta && Number(l.subieron) < Number(l.pedidas ?? 0)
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
                        {l.consta ? textoCajas(Number(l.subieron), porCaja) : 'sin dato'}
                      </span>
                      {corta || !l.consta ? (
                        <span className={`block text-sm ${corta ? 'text-rojo' : 'text-azul/60'}`}>
                          de {textoCajas(Number(l.pedidas ?? 0), porCaja)}
                        </span>
                      ) : null}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-azul/70">
                    {!l.chequeada ? <span className="text-rojo">sin chequear</span> : null}
                    {l.chequeo ? <span>chequeó {l.chequeo}</span> : null}
                    {/* La otra firma: comprobar la línea y poner la cantidad no siempre
                        son la misma persona, y el número es lo que se discute. */}
                    {l.corrigio ? <span>corrigió {l.corrigio}</span> : null}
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
