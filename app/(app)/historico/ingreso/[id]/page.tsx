import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requirePermission } from '@/lib/auth/session'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { fecha } from '@/lib/fechas'
import { plural } from '@/lib/plural'
import { nombrePosicion } from '@/lib/posiciones'

const numero = (n: number) => Math.round(n).toLocaleString('es-HN')

/**
 * Lo que trajo un camión, pallet por pallet.
 *
 * La hoja contra lo contado en cada pallet, y a dónde se guardó. Es el papel que hace falta
 * para reclamarle a la planta: no basta decir «faltaron cajas», hay que decir en qué pallet,
 * de qué producto y de qué lote.
 */
export default async function IngresoDelHistorico({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  await requirePermission('historico:ver')
  const { id } = await params
  const supabase = await createSupabaseServerClient()

  const [{ data: doc }, { data: pallets }, { data: marchamos }] = await Promise.all([
    supabase
      .from('inbound_doc')
      .select(
        'id, pedido, transporte, entrega, origin_plant, status, cajas_sap, sin_aviso, cierre_nota, dock_door(code)',
      )
      .eq('id', id)
      .maybeSingle(),
    supabase.rpc('detalle_de_ingreso', { p_doc_id: id }),
    supabase.rpc('marchamos_del_ingreso', { p_doc_id: id }),
  ])

  if (!doc) notFound()

  const filas = pallets ?? []
  const recibidos = filas.filter((p) => !p.no_llego)
  const hoja = recibidos.reduce((suma, p) => suma + Number(p.cajas_hoja ?? 0), 0)
  const contadas = recibidos.reduce((suma, p) => suma + Number(p.cajas_contadas ?? 0), 0)

  return (
    <main className="flex flex-1 flex-col gap-4 p-4 pb-8 md:p-8 xl:max-w-5xl">
      <div>
        <Link href="/historico?tipo=ingresos" className="text-sm underline underline-offset-4">
          Histórico
        </Link>
        <h1 className="mt-2 text-xl tabular-nums">{doc.pedido}</h1>
        <p className="text-sm text-azul/60">
          {[
            doc.transporte ? `transporte ${doc.transporte}` : null,
            doc.entrega ? `entrega ${doc.entrega}` : null,
            doc.origin_plant,
            doc.dock_door?.code ? nombrePosicion(doc.dock_door.code) : 'sin andén',
            doc.status === 'CLOSED' ? 'cerrado' : 'sin cerrar',
            doc.sin_aviso ? 'llegó sin aviso' : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>

      {/* Con qué marchamos llegó, y quién los leyó antes de romperlos. Los camiones de antes
          del 08/12/2026 no tienen ninguno: no había dónde anotarlos. */}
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
          ['Salió de planta', numero(Number(doc.cajas_sap ?? 0))],
          ['Decía la hoja', numero(hoja)],
          ['Se contaron', numero(contadas)],
        ].map(([titulo, valor]) => (
          <div key={titulo} className="flex flex-col gap-0.5 rounded-xl bg-azul-08 p-3">
            <span className="text-azul/60">{titulo}</span>
            <span className="tabular-nums">{valor}</span>
          </div>
        ))}
      </dl>

      {/*
        Sin esto la primera cifra no se entiende, y es la que mas confunde: no es un faltante.
        «Salio de planta» es el movimiento 641 de SAP, del pedido entero; la hoja son las
        etiquetas del ZRDN de los pallets que de verdad bajaron. Un camion que trae parte del
        pedido las tiene distintas a proposito.
      */}
      <p className="text-sm text-azul/60">
        «Salió de planta» es lo que SAP dice que se despachó del pedido entero. «Decía la hoja»
        son las etiquetas de los pallets que bajaron en este camión, y «se contaron», lo que el
        andén contó de verdad. La comparación que importa son esas dos últimas.
      </p>

      {contadas !== hoja ? (
        <p className="rounded-xl bg-rojo/10 p-3 text-sm">
          Se contaron {numero(Math.abs(contadas - hoja))} cajas{' '}
          {contadas < hoja ? 'menos' : 'más'} de lo que decía la hoja.
        </p>
      ) : null}

      {doc.cierre_nota ? (
        <p className="rounded-xl bg-celeste/15 p-3 text-sm">
          Se cerró así: «{doc.cierre_nota}»
        </p>
      ) : null}

      {filas.length === 0 ? (
        <p className="text-azul/60">De este camión no bajó ningún pallet.</p>
      ) : (
        <>
          <p className="text-sm text-azul/70">
            {plural(recibidos.length, 'pallet bajado', 'pallets bajados')}
            {filas.length > recibidos.length
              ? ` · ${filas.length - recibidos.length} no llegaron`
              : ''}
          </p>

          <ul className="flex flex-col divide-y divide-borde">
            {filas.map((p) => (
              <li key={p.pallet} className="flex flex-col gap-1 py-3">
                <div className="flex items-baseline gap-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{p.producto}</span>
                    <span className="block text-sm text-azul/60">
                      {p.sku} · <span className="font-mono text-xs">{p.pallet}</span>
                    </span>
                  </span>
                  <span className="shrink-0 text-right tabular-nums">
                    {p.no_llego ? (
                      <span className="block text-sm text-rojo">no llegó</span>
                    ) : (
                      <>
                        <span className="block">
                          {numero(Number(p.cajas_contadas ?? 0))} cajas
                        </span>
                        {Number(p.cajas_contadas) !== Number(p.cajas_hoja) ? (
                          <span className="block text-sm text-rojo">
                            la hoja decía {numero(Number(p.cajas_hoja ?? 0))}
                          </span>
                        ) : null}
                      </>
                    )}
                  </span>
                </div>

                <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-azul/70">
                  {p.lot ? <span>lote {p.lot}</span> : null}
                  {p.expiry_date ? <span>vence {fecha(p.expiry_date)}</span> : null}
                  {p.recibido ? <span>{p.recibido}</span> : null}
                  {p.recibio ? <span>recibió {p.recibio}</span> : null}
                  {p.destino ? <span>guardado en {nombrePosicion(p.destino)}</span> : null}
                  {p.matricula ? <span className="font-mono text-xs">{p.matricula}</span> : null}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  )
}
