'use client'

import { useCallback, useEffect, useState, useTransition } from 'react'
import { ScanInput } from '@/components/ui/scan-input'
import { RackFace } from '@/components/rack-face'
import { WarehouseCanvas } from '@/components/warehouse-canvas'
import { Aviso, Logro } from '@/components/ui/feedback'
import { SinTarea } from '@/components/ui/sin-tarea'
import { NoPuedo, volvioALaCola } from '@/components/ui/no-puedo'
import { BOTON, BOTON_SUAVE, CAMPO, ETIQUETA } from '@/components/ui/campos'
import { desglose, textoCajas } from '@/lib/cajas'
import { Icon } from '@/components/ui/icon'
import {
  claimPick,
  completePick,
  comprobarCodigo,
  devolverSurtido,
  startPick,
  type Pick,
} from './actions'
import { fecha } from '@/lib/fechas'
import { nombrePosicion, posicionEnPalabras } from '@/lib/posiciones'

type Paso = 'buscando' | 'ir' | 'tomar' | 'entregar' | 'sin'

/**
 * Qué hay que sacar y, sobre todo, **cuál**.
 *
 * La pantalla decía el producto, la cantidad y el lote, y con eso mandaba a buscar entre
 * varios pallets o varias cajas que se ven iguales: el mismo producto, el mismo lote y la
 * misma cara. Lo que distingue uno de otro es la matrícula, y la tarea la sabe desde que
 * nace. Así que se enseña grande, que es el número que va a leer en la etiqueta, y debajo si
 * se lleva el pallet entero o cuántas cajas saca.
 *
 * Sin matrícula —hay tareas que no apuntan a un pallet concreto— no se inventa ninguna: se
 * dice sólo la cantidad y de dónde sale.
 */
function QueSacar({ pick }: { pick: Pick }) {
  const cuanto = pick.palletEntero
    ? 'El pallet entero, sin contar nada'
    : `Saca ${textoCajas(pick.qty, pick.porCaja)}`

  return (
    <div className="flex flex-col gap-0.5 rounded-xl border border-borde p-3 text-center">
      {pick.lpnCode ? (
        <>
          <span className={ETIQUETA}>
            {pick.palletEntero ? 'Llévate este pallet' : 'De este pallet'}
          </span>
          <span className="text-3xl tabular-nums">{pick.lpnCode}</span>
        </>
      ) : null}
      <span className={pick.lpnCode ? 'text-sm text-azul/60' : 'text-xl'}>{cuanto}</span>
    </div>
  )
}

/**
 * Surtir. Dos oficios con dos recorridos, y la tarea no se cierra hasta que la carga está en
 * el andén.
 *
 * **El montacarguista se lleva el pallet entero.** Va, escanea, lo lleva al andén y confirma
 * que lo dejó. No se le pide ninguna cantidad: romper el emplayado para leer una caja y
 * volver a emplayar es trabajo inventado. Y **el andén se lo dice desde el principio**,
 * porque es un viaje de los dos extremos: saber a dónde va antes de agarrar el pallet es lo
 * que decide por dónde entra al pasillo.
 *
 * **El auxiliar saca cajas.** Va, escanea, cuenta lo que saca —la cifra viene puesta, así que
 * si el papel tiene razón sólo confirma—, y **entonces** se le dice a qué andén llevarlo.
 * Antes no: con las cajas todavía en la mano, el andén es la pregunta de después.
 *
 * Lo que las dos comparten es el final. Antes la tarea se cerraba al teclear la cantidad, y
 * el andén salía de recuerdo en el recibo: «fui, agarré el pallet, y ya tengo otra tarea con
 * el pallet todavía en las uñas». Ahora el último paso es dejar la carga, y hasta que no lo
 * confirma no cae la siguiente.
 *
 * Igual que guardar, no hay botón para pedir tarea: al entrar cae una, y al terminarla cae
 * la siguiente con el recibo de la anterior arriba.
 */
export function PickForm() {
  const [paso, setPaso] = useState<Paso>('buscando')
  const [pick, setPick] = useState<Pick | null>(null)
  const [verCara, setVerCara] = useState(false)
  const [codigo, setCodigo] = useState<string | null>(null)
  // Lo que ya tecleó, para que un rebote no se lo borre.
  const [tecleado, setTecleado] = useState<{ cajas: number; sueltas: number } | null>(null)
  // Lo que lleva encima camino del andén. Mientras no lo deje no se registra nada: el
  // producto sigue en su posición, que es donde está hasta que llegue.
  const [enMano, setEnMano] = useState<{ cajas: number; sueltas: number } | null>(null)
  const [recibo, setRecibo] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  /**
   * La respuesta al escaneo va pegada al escaneo, no al final de la pantalla.
   *
   * Igual que en Despacho, que es donde se vio primero. Aquí el trecho es corto —entre el
   * campo y el aviso sólo está el «no puedo»—, pero el que falla de verdad es el de entregar:
   * la pantalla retrocede al escaneo y el porqué se quedaba al pie, fuera de la vista.
   */
  const [errorEscaneo, setErrorEscaneo] = useState<string | null>(null)
  // Por qué no hay nada: no es lo mismo que la bodega esté al día que que lo que queda esté
  // en alturas que su equipo no alcanza, del otro lado, de otro oficio o en otro andén.
  const [motivo, setMotivo] = useState('No hay nada que surtir ahora.')
  const [pending, startTransition] = useTransition()

  // `devuelta` es la orden que se acaba de soltar: hace falta para saber si la que llega es
  // otra o la misma de vuelta, que es lo que pasa cuando no hay nadie más a quien dársela.
  const tomar = useCallback((devuelta?: string) => {
    startTransition(async () => {
      setError(null)
      setErrorEscaneo(null)
      setCodigo(null)
      setTecleado(null)
      setEnMano(null)
      const res = await claimPick()
      if (!res.ok) {
        setPaso('sin')
        return setError(res.error)
      }
      if (!res.pick) {
        setPick(null)
        if (res.motivo) setMotivo(res.motivo)
        if (devuelta) setRecibo(volvioALaCola('orden', 'ninguna'))
        return setPaso('sin')
      }
      if (devuelta) {
        setRecibo(volvioALaCola('orden', res.pick.taskId === devuelta ? 'la misma' : 'otra'))
      }
      setPick(res.pick)
      setVerCara(false)
      setPaso(res.pick.empezada ? 'tomar' : 'ir')
    })
  }, [])

  useEffect(() => {
    tomar()
  }, [tomar])

  const devolver = (razon: string) => {
    if (!pick) return
    setError(null)
    setErrorEscaneo(null)
    startTransition(async () => {
      const res = await devolverSurtido({ taskId: pick.taskId, razon })
      if (!res.ok) return setError(res.error)
      tomar(pick.taskId)
    })
  }

  const escanearPosicion = (code: string) => {
    if (!pick || !code.trim()) return
    setError(null)
    setErrorEscaneo(null)
    startTransition(async () => {
      const res = await startPick(pick.taskId, code)
      if (!res.ok) return setErrorEscaneo(res.error)
      setRecibo(null)
      setPaso('tomar')
    })
  }

  /**
   * El código se comprueba aquí, en el escaneo, y no al Confirmar.
   *
   * Antes se guardaba tal cual y el rebote llegaba tres pasos después, con la cantidad ya
   * escrita: el escaneo es el momento de decir «ése no es». Y el mensaje nombra lo que se leyó.
   *
   * Si el pallet va entero no hay nada más que preguntar: del escaneo se sale derecho al
   * viaje al andén.
   */
  const escanearCodigo = (c: string) => {
    if (!pick) return
    setError(null)
    setErrorEscaneo(null)
    startTransition(async () => {
      const res = await comprobarCodigo(pick.taskId, c.trim())
      if (!res.ok) return setErrorEscaneo(res.error)
      setCodigo(c.trim())
      if (pick.palletEntero) {
        setEnMano(desglose(pick.qty, pick.porCaja))
        setPaso('entregar')
      }
    })
  }

  /** Contadas las cajas, se le dice a qué andén llevarlas. Nada se registra todavía. */
  const contar = (datos: FormData) => {
    setError(null)
    setErrorEscaneo(null)
    setEnMano({
      cajas: Number(datos.get('cajas') ?? 0),
      sueltas: Number(datos.get('sueltas') ?? 0),
    })
    setPaso('entregar')
  }

  /**
   * La carga queda en el andén, y recién aquí se registra: hasta que no llega, el producto
   * está en su posición y ahí es donde el sistema dice que está.
   */
  const entregar = () => {
    if (!pick || !codigo || !enMano) return
    setError(null)
    const destino = nombrePosicion(pick.toCode)
    startTransition(async () => {
      const res = await completePick(pick.taskId, codigo, enMano.cajas, enMano.sueltas)
      if (!res.ok) {
        // Sin limpiar el código no hay forma de volver a escanear: la pantalla se pega. Pero
        // lo contado se guarda: hacer contar dos veces las mismas cajas es trabajo inventado.
        setCodigo(null)
        setTecleado(enMano)
        setEnMano(null)
        setPaso('tomar')
        return setErrorEscaneo(res.error)
      }
      setRecibo(
        pick.palletEntero
          ? `Pallet completo dejado en ${destino}.`
          : `${res.texto} dejadas en ${destino}.`,
      )
      tomar()
    })
  }

  const aviso = recibo ? <Logro>{recibo}</Logro> : null
  const pedido = desglose(pick?.qty ?? 0, pick?.porCaja ?? 1)
  const destino = nombrePosicion(pick?.toCode)

  if (paso === 'buscando') {
    return (
      <div className="flex flex-col gap-4">
        {aviso}
        <p className="text-center text-azul/60">Buscando trabajo...</p>
      </div>
    )
  }

  if (paso === 'sin') {
    return (
      <div className="flex flex-col gap-4">
        {aviso}
        <SinTarea texto={motivo} error={error} reintentar={() => tomar()} />
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      {aviso}

      <div className="rounded-xl bg-azul-08 p-3">
        <p>{pick?.productName}</p>
        <p className="text-sm text-azul/60">
          {pick?.sku} · {pick ? textoCajas(pick.qty, pick.porCaja) : ''}
          {pick?.lot ? ` · lote ${pick.lot}` : ''}
          {pick?.expiry ? ` · vence ${fecha(pick.expiry)}` : ''}
        </p>
      </div>

      {paso === 'ir' ? (
        <>
          <div className="text-center">
            <p className="text-sm text-azul/60">Ve a</p>
            <p className="text-5xl tabular-nums">{nombrePosicion(pick?.fromCode)}</p>
            {/*
              Lo mismo que en Guardar: el `P2` del final dice que el pallet está detrás de
              otro, y de eso depende si el viaje es uno o son dos.
            */}
            {posicionEnPalabras(pick?.fromCode) ? (
              <p className="text-lg text-azul/70">{posicionEnPalabras(pick?.fromCode)}</p>
            ) : null}
            {/*
              El viaje del pallet se dice entero desde aquí. El que va con la máquina tiene
              que saber a dónde sale antes de agarrarlo; el que saca cajas todavía no, que
              primero las cuenta.
            */}
            {pick?.palletEntero ? (
              <p className="pt-1 text-lg">
                y llévatelo a <span className="tabular-nums">{destino}</span>
              </p>
            ) : null}
          </div>
          {pick ? <QueSacar pick={pick} /> : null}

          {pick?.fromCode ? (
            <div className="flex flex-col gap-3">
              {verCara && pick.cara ? (
                <RackFace cara={pick.cara} destino={pick.fromCode} />
              ) : (
                <WarehouseCanvas ocupacion={{}} destino={pick.fromCode} />
              )}
              {pick.cara ? (
                <button type="button" onClick={() => setVerCara(!verCara)} className={BOTON_SUAVE}>
                  <Icon name={verCara ? 'map' : 'view_in_ar'} />
                  {verCara ? 'Ver el camino' : 'Ya llegué: ver la cara del rack'}
                </button>
              ) : null}
            </div>
          ) : null}

          <ScanInput label="Escanea la posición" disabled={pending} onScan={escanearPosicion} />
          {errorEscaneo ? <Aviso>{errorEscaneo}</Aviso> : null}
          <NoPuedo
            pending={pending}
            devolver={devolver}
            que="orden"
            ejemplo="La cara está vacía, no es ese producto…"
          />
        </>
      ) : null}

      {paso === 'tomar' ? (
        <>
          {pick?.palletEntero ? (
            <div className="text-center">
              <p className="text-sm text-azul/60">Y lo llevas a</p>
              <p className="text-3xl tabular-nums">{destino}</p>
            </div>
          ) : null}

          {!codigo ? (
            <>
              {pick ? <QueSacar pick={pick} /> : null}
              <ScanInput
                label={
                  pick?.palletEntero
                    ? 'Escanea la matrícula del pallet'
                    : 'Escanea el código de la caja o la matrícula'
                }
                disabled={pending}
                onScan={escanearCodigo}
              />
              {errorEscaneo ? <Aviso>{errorEscaneo}</Aviso> : null}
              <NoPuedo
                pending={pending}
                devolver={devolver}
                que="orden"
                ejemplo="No hay tanto, no es ese producto…"
              />
            </>
          ) : (
            /*
              La cifra viene puesta con lo que pide la tarea: lo normal es que el papel tenga
              razón, así que lo normal es un solo toque. Lo que hace falta es poder cambiarla
              cuando no la tiene.
            */
            <form action={contar} className="flex flex-col gap-4">
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1.5">
                  <span className={ETIQUETA}>Cajas que tomaste</span>
                  <input
                    name="cajas"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    required
                    defaultValue={tecleado?.cajas ?? pedido.cajas}
                    className={CAMPO}
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className={ETIQUETA}>Sueltas</span>
                  <input
                    name="sueltas"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    required
                    defaultValue={tecleado?.sueltas ?? pedido.sueltas}
                    disabled={(pick?.porCaja ?? 1) <= 1}
                    className={CAMPO}
                  />
                </label>
              </div>
              <button type="submit" disabled={pending} className={BOTON}>
                Confirmar
              </button>
            </form>
          )}
        </>
      ) : null}

      {paso === 'entregar' ? (
        <>
          <div className="text-center">
            <p className="text-sm text-azul/60">Déjalo en</p>
            <p className="text-5xl tabular-nums">{destino}</p>
          </div>

          <div className="rounded-xl border border-borde p-3 text-center">
            {pick?.palletEntero
              ? `Llevas el pallet ${pick.lpnCode ?? ''} completo.`.trim()
              : `Llevas ${textoCajas(
                  (enMano?.cajas ?? 0) * (pick?.porCaja ?? 1) + (enMano?.sueltas ?? 0),
                  pick?.porCaja ?? 1,
                )}.`}
          </div>

          {/*
            No hay salida de «no puedo» aquí: la carga ya va con él. Devolver la tarea con el
            pallet en las uñas dejaría al sistema diciendo que está en su posición.
          */}
          <button type="button" onClick={entregar} disabled={pending} className={BOTON}>
            {pending ? 'Guardando...' : `Lo dejé en ${destino}`}
          </button>
        </>
      ) : null}

      {error ? <Aviso>{error}</Aviso> : null}
    </div>
  )
}
