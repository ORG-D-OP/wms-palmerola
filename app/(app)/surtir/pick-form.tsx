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

type Paso = 'buscando' | 'ir' | 'tomar' | 'sin'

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
 * Surtir. Dos tareas distintas con la misma forma: llevarse un pallet completo, que es lo
 * más común, o sacar cajas de una posición de picking.
 *
 * El pallet entero se confirma con su matrícula y no se cuenta: romper el emplayado para
 * leer una caja y volver a emplayar es trabajo inventado. Las cajas sueltas sí se cuentan,
 * porque ahí la cantidad es el dato.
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
  const [recibo, setRecibo] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Por qué no hay nada: no es lo mismo que la bodega esté al día que que lo que queda esté
  // en alturas que su equipo no alcanza, del otro lado o en otro andén.
  const [motivo, setMotivo] = useState('No hay nada que surtir ahora.')
  const [pending, startTransition] = useTransition()

  // `devuelta` es la orden que se acaba de soltar: hace falta para saber si la que llega es
  // otra o la misma de vuelta, que es lo que pasa cuando no hay nadie más a quien dársela.
  const tomar = useCallback((devuelta?: string) => {
    startTransition(async () => {
      setError(null)
      setCodigo(null)
      setTecleado(null)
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
    startTransition(async () => {
      const res = await devolverSurtido({ taskId: pick.taskId, razon })
      if (!res.ok) return setError(res.error)
      tomar(pick.taskId)
    })
  }

  const escanearPosicion = (code: string) => {
    if (!pick || !code.trim()) return
    setError(null)
    startTransition(async () => {
      const res = await startPick(pick.taskId, code)
      if (!res.ok) return setError(res.error)
      setRecibo(null)
      setPaso('tomar')
    })
  }

  /**
   * El código se comprueba aquí, en el escaneo, y no al Confirmar.
   *
   * Antes se guardaba tal cual y el rebote llegaba tres pasos después, con la cantidad ya
   * escrita: el escaneo es el momento de decir «ése no es». Y el mensaje nombra lo que se leyó.
   */
  const escanearCodigo = (c: string) => {
    if (!pick) return
    setError(null)
    startTransition(async () => {
      const res = await comprobarCodigo(pick.taskId, c.trim())
      if (!res.ok) return setError(res.error)
      setCodigo(c.trim())
    })
  }

  const confirmar = (datos: FormData) => {
    if (!pick || !codigo) return
    setError(null)
    const destino = nombrePosicion(pick.toCode)
    const cajas = Number(datos.get('cajas') ?? 0)
    const sueltas = Number(datos.get('sueltas') ?? 0)
    startTransition(async () => {
      const res = await completePick(pick.taskId, codigo, cajas, sueltas)
      if (!res.ok) {
        // Sin limpiar el código no hay forma de volver a escanear: la pantalla se pega. Pero
        // lo tecleado se guarda: hacer contar dos veces las mismas cajas es trabajo inventado.
        setCodigo(null)
        setTecleado({ cajas, sueltas })
        return setError(res.error)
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
          <NoPuedo
            pending={pending}
            devolver={devolver}
            que="orden"
            ejemplo="La cara está vacía, no es ese producto…"
          />
        </>
      ) : (
        <>
          <div className="text-center">
            <p className="text-sm text-azul/60">Llévalo a</p>
            <p className="text-3xl tabular-nums">{nombrePosicion(pick?.toCode)}</p>
          </div>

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
              <NoPuedo
                pending={pending}
                devolver={devolver}
                que="orden"
                ejemplo="No hay tanto, no es ese producto…"
              />
            </>
          ) : (
            <form action={confirmar} className="flex flex-col gap-4">
              {pick?.palletEntero ? (
                <>
                  <input type="hidden" name="cajas" value={pedido.cajas} />
                  <input type="hidden" name="sueltas" value={pedido.sueltas} />
                </>
              ) : (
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
              )}
              <button type="submit" disabled={pending} className={BOTON}>
                {pending ? 'Guardando...' : pick?.palletEntero ? 'Me llevo el pallet' : 'Confirmar'}
              </button>
            </form>
          )}
        </>
      )}

      {error ? <Aviso>{error}</Aviso> : null}
    </div>
  )
}
