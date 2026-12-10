'use client'

import { useState, useTransition } from 'react'
import { ScanInput } from '@/components/ui/scan-input'
import { Aviso, Logro } from '@/components/ui/feedback'
import { BOTON, BOTON_SUAVE, CAMPO, ETIQUETA } from '@/components/ui/campos'
import { Icon } from '@/components/ui/icon'
import { plural } from '@/lib/plural'
import { textoCajas } from '@/lib/cajas'
import { fecha } from '@/lib/fechas'
import { frenteOFondo, nombrePosicion } from '@/lib/posiciones'
import { devolver, terminar, tomar, verOrigen, type Hecho, type Origen } from './actions'

export type Pendiente = {
  tarea: string
  origen: string
  destino: string
  matricula: string | null
  sku: string
  producto: string
  unidades: number
  porCaja: number
  /** Ya la abrió alguna vez: es donde se quedó. */
  empezado: boolean
  /** Cuántas veces ha vuelto a la cola. Si vuelve mucho, el problema no es de quien la trae. */
  vueltas: number
  /** Lo que ya hay en la cara, en unidades. Decide cómo se apila al llegar. */
  hayEnDestino: number
}

/**
 * Lo que le toca a esta persona, en el orden del recorrido.
 *
 * Los cinco pasos son los que él dio el 12/11: se le da la tarea, escanea de dónde sale, le
 * sale qué hay ahí, confirma, y escanea a dónde va. Los dos escaneos son el control: nadie
 * teclea una posición.
 *
 * Y tiene salida. Si el pallet que dice la tarea no está, puede escanear el que sí esté —lo
 * único que no se negocia es el producto—, y si no hay ninguno la devuelve a la cola diciendo
 * por qué, en vez de quedarse con una tarea que no puede cerrar.
 */
export function MisTareas({ pendientes, cola }: { pendientes: Pendiente[]; cola: number }) {
  const [abierta, setAbierta] = useState<string | null>(
    pendientes.find((p) => p.empezado)?.tarea ?? null,
  )
  const [origen, setOrigen] = useState<Origen | null>(null)
  const [hecho, setHecho] = useState<Hecho | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [devolviendo, setDevolviendo] = useState(false)
  const [pending, empezar] = useTransition()

  const cerrar = () => {
    setAbierta(null)
    setOrigen(null)
    setDevolviendo(false)
    setError(null)
  }

  const abrir = (tarea: string) => {
    setAbierta(tarea)
    setOrigen(null)
    setHecho(null)
    setDevolviendo(false)
    setError(null)
  }

  const sacarDe = (tarea: string) => (texto: string) => {
    if (!texto.trim()) return
    setError(null)
    empezar(async () => {
      const res = await verOrigen({ tarea, codigo: texto })
      if (!res.ok) return setError(res.error)
      setOrigen(res.origen)
    })
  }

  const dejarEn = (tarea: string) => (texto: string) => {
    if (!texto.trim() || !origen) return
    setError(null)
    empezar(async () => {
      const res = await terminar({
        tarea,
        origen: origen.de,
        destino: texto,
        pallet: origen.pallet ?? undefined,
      })
      if (!res.ok) return setError(res.error)
      setHecho(res.hecho)
      cerrar()
    })
  }

  const noSePuede = (tarea: string) => (datos: FormData) => {
    setError(null)
    empezar(async () => {
      const res = await devolver({ tarea, razon: String(datos.get('razon') ?? '') })
      if (!res.ok) return setError(res.error)
      cerrar()
    })
  }

  const pedir = () => {
    setError(null)
    setHecho(null)
    empezar(async () => {
      const res = await tomar()
      if (!res.ok) return setError(res.error)
      if (!res.tarea) return setError('Ya no queda nada en la cola del reabastecimiento.')
      abrir(res.tarea)
    })
  }

  if (pendientes.length === 0) {
    return (
      <section className="flex flex-col gap-3">
        {hecho ? (
          <Logro>
            {hecho.pallet} · {hecho.sku} {hecho.nombre} — de {hecho.de} a {hecho.a}.
          </Logro>
        ) : null}
        {cola > 0 ? (
          <div className="flex flex-col gap-3 rounded-2xl bg-azul-08 p-4">
            <p>
              Hay {plural(cola, 'pallet esperando', 'pallets esperando')} en la cola del
              reabastecimiento.
            </p>
            <button type="button" onClick={pedir} disabled={pending} className={BOTON}>
              {pending ? 'Buscando...' : 'Tomar uno'}
            </button>
          </div>
        ) : (
          <p className="text-sm text-azul/60">No tienes pallets que llevar a picking.</p>
        )}
        {error ? <Aviso>{error}</Aviso> : null}
      </section>
    )
  }

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg">
        Te toca {plural(pendientes.length, 'pallet', 'pallets')}
      </h2>

      {hecho ? (
        <Logro>
          {hecho.pallet} · {hecho.sku} {hecho.nombre} — de {hecho.de} a {hecho.a}.
        </Logro>
      ) : null}

      <ul className="flex flex-col gap-3">
        {pendientes.map((p) => {
          const esta = abierta === p.tarea
          return (
            <li key={p.tarea} className="rounded-2xl border border-borde p-4">
              <div className="flex flex-col gap-1">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate">
                    {p.sku} <span className="text-azul/60">{p.producto}</span>
                  </span>
                  {p.empezado ? (
                    <span className="shrink-0 text-sm text-azul/60">Empezada</span>
                  ) : null}
                </div>
                <p className="flex flex-wrap items-center gap-1.5 text-sm">
                  <Icon name="moving" className="!text-[18px] text-azul/60" />
                  <span className="tabular-nums">{nombrePosicion(p.origen)}</span>
                  {frenteOFondo(p.origen) ? (
                    <span className="text-azul/60">{frenteOFondo(p.origen)}</span>
                  ) : null}
                  <span className="text-azul/60">a</span>
                  <span className="tabular-nums">{nombrePosicion(p.destino)}</span>
                  {frenteOFondo(p.destino) ? (
                    <span className="text-azul/60">{frenteOFondo(p.destino)}</span>
                  ) : null}
                </p>
                <p className="text-sm text-azul/60">
                  {p.matricula ?? 'Sin matrícula'} · {textoCajas(p.unidades, p.porCaja)}
                </p>
                {p.vueltas > 0 ? (
                  <p className="text-sm text-azul/70">
                    Esta tarea ya volvió {plural(p.vueltas, 'vez', 'veces')} a la cola.
                  </p>
                ) : null}
              </div>

              {!esta ? (
                <button
                  type="button"
                  onClick={() => abrir(p.tarea)}
                  disabled={pending}
                  className={`${BOTON_SUAVE} mt-3`}
                >
                  {p.empezado ? 'Seguir con esta' : 'Hacer esta'}
                </button>
              ) : (
                <div className="mt-4 flex flex-col gap-3">
                  {!origen ? (
                    <>
                      <ScanInput
                        label="Escanea de dónde lo sacas"
                        disabled={pending}
                        onScan={sacarDe(p.tarea)}
                      />
                      <p className="text-sm text-azul/60">
                        Si ese pallet no está, escanea el lugar donde sí haya de este producto.
                      </p>
                    </>
                  ) : (
                    <>
                      <div className="flex flex-col gap-0.5 rounded-2xl bg-azul-08 p-4">
                        <p className="text-lg">{origen.pallet ?? 'Sin matrícula'}</p>
                        <p className="text-sm text-azul/70">
                          {origen.sku} {origen.nombre} ·{' '}
                          {textoCajas(origen.cantidad, p.porCaja)}
                        </p>
                        {origen.lote || origen.vence ? (
                          <p className="text-sm text-azul/60">
                            {origen.lote ? `Lote ${origen.lote}` : ''}
                            {origen.lote && origen.vence ? ' · ' : ''}
                            {origen.vence ? `Vence ${fecha(origen.vence)}` : ''}
                          </p>
                        ) : null}
                      </div>
                      <ScanInput
                        label="Escanea a dónde lo dejas"
                        disabled={pending}
                        onScan={dejarEn(p.tarea)}
                      />
                      {/*
                        El apilado, dicho entero y no de pasada. El listón de consolidación
                        existe para que lo que queda quepa encima del pallet nuevo, pero esto
                        se decía en gris y al final: el 10/12 alguien dejó el pallet nuevo
                        encima de las diez cajas que ya estaban, que es al revés de como se
                        surte. Con el número a la vista la instrucción se puede dar completa.
                      */}
                      {p.hayEnDestino > 0 ? (
                        <p className="flex items-start gap-1.5 rounded-2xl bg-azul-08 p-3 text-sm">
                          <Icon name="moving" className="!text-[18px] shrink-0 text-azul/60" />
                          <span>
                            Va a {nombrePosicion(origen.a)}
                            {frenteOFondo(origen.a) ? `, ${frenteOFondo(origen.a)}` : ''}, donde
                            ya hay {textoCajas(p.hayEnDestino, p.porCaja)}.{' '}
                            <strong>Baja esas cajas, pon el pallet nuevo en el piso y súbelas
                            encima</strong>: lo abierto tiene que quedar arriba, que es de donde
                            se surte.
                          </span>
                        </p>
                      ) : (
                        <p className="text-sm text-azul/60">
                          Va a {nombrePosicion(origen.a)}
                          {frenteOFondo(origen.a) ? `, ${frenteOFondo(origen.a)}` : ''}. La cara
                          está vacía: el pallet va al piso.
                        </p>
                      )}
                    </>
                  )}

                  {/*
                    El aviso va pegado al escaneo que lo provocó. Estaba al final de la
                    sección, debajo de las quince tareas, así que el que escaneaba un lugar
                    equivocado veía el campo vaciarse y nada más: la pantalla que le decía qué
                    hacer quedaba a un teléfono entero de distancia.
                  */}
                  {error ? <Aviso>{error}</Aviso> : null}

                  {devolviendo ? (
                    <form className="flex flex-col gap-3 rounded-2xl border border-borde p-4">
                      <label className="flex flex-col gap-1.5">
                        <span className={ETIQUETA}>¿Qué pasó?</span>
                        <input
                          name="razon"
                          required
                          maxLength={200}
                          placeholder="No hay de ese producto, el pallet no está…"
                          className={CAMPO}
                        />
                      </label>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <button
                          formAction={noSePuede(p.tarea)}
                          disabled={pending}
                          className={BOTON}
                        >
                          Devolverla a la cola
                        </button>
                        <button
                          type="button"
                          onClick={() => setDevolviendo(false)}
                          disabled={pending}
                          className={BOTON_SUAVE}
                        >
                          Mejor no
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <button
                        type="button"
                        onClick={() => setDevolviendo(true)}
                        disabled={pending}
                        className={BOTON_SUAVE}
                      >
                        No se puede
                      </button>
                      <button
                        type="button"
                        onClick={cerrar}
                        disabled={pending}
                        className={BOTON_SUAVE}
                      >
                        Dejarla para después
                      </button>
                    </div>
                  )}
                </div>
              )}
            </li>
          )
        })}
      </ul>

      {error && abierta === null ? <Aviso>{error}</Aviso> : null}
    </section>
  )
}
