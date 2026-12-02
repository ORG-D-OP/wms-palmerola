'use client'

import { useState, useTransition } from 'react'
import { ScanInput } from '@/components/ui/scan-input'
import { Aviso, Logro } from '@/components/ui/feedback'
import { BOTON, BOTON_SUAVE, CAMPO, ETIQUETA } from '@/components/ui/campos'
import { plural } from '@/lib/plural'
import { desguazar, retener, soltar, verLugar, type Cosa, type Hecho } from './actions'
import { fecha } from '@/lib/fechas'

export type Motivo = { code: string; name: string; description: string | null }

const cantidad = (c: Cosa) =>
  [
    c.cajas > 0 ? plural(c.cajas, 'caja', 'cajas') : null,
    c.sueltas > 0 ? `${c.sueltas.toLocaleString('es-HN')} sueltas` : null,
  ]
    .filter(Boolean)
    .join(' y ') || 'sin cajas completas'

/**
 * Un escaneo y una decisión.
 *
 * Se escanea lo que uno tiene delante —la posición o la matrícula— y la pantalla enseña lo que
 * hay. Lo que ofrece depende de dónde está: si está en la bodega, retenerlo o sacarlo del
 * inventario; si ya está retenido, soltarlo o sacarlo. No se pregunta a dónde va, porque eso
 * no lo decide quien está parado ahí: el espacio de calidad lo escoge el sistema, y la vuelta
 * va al almacén o a picking según si es un pallet entero.
 */
export function CalidadForm({ motivos }: { motivos: Motivo[] }) {
  const [codigo, setCodigo] = useState<string | null>(null)
  const [cosas, setCosas] = useState<Cosa[]>([])
  const [elegida, setElegida] = useState<Cosa | null>(null)
  const [hecho, setHecho] = useState<Hecho | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sacando, setSacando] = useState(false)
  const [pending, empezar] = useTransition()

  const limpiar = () => {
    setCodigo(null)
    setCosas([])
    setElegida(null)
    setError(null)
    setSacando(false)
  }

  const abrir = (texto: string) => {
    if (!texto.trim()) return
    setError(null)
    setHecho(null)
    empezar(async () => {
      const res = await verLugar(texto)
      if (!res.ok) return setError(res.error)
      setCodigo(texto.trim().toUpperCase())
      setCosas(res.cosas)
      setElegida(res.cosas.length === 1 ? (res.cosas[0] ?? null) : null)
    })
  }

  const pallet = () => elegida?.pallet ?? undefined

  const guardar = (datos: FormData) => {
    if (!codigo || !elegida) return
    setError(null)
    empezar(async () => {
      const res = await retener({
        codigo,
        nota: String(datos.get('nota') ?? ''),
        pallet: pallet(),
      })
      if (!res.ok) return setError(res.error)
      setHecho(res.hecho)
      limpiar()
    })
  }

  const devolver = () => {
    if (!codigo || !elegida) return
    setError(null)
    empezar(async () => {
      const res = await soltar({ codigo, pallet: pallet() })
      if (!res.ok) return setError(res.error)
      setHecho(res.hecho)
      limpiar()
    })
  }

  const sacar = (datos: FormData) => {
    if (!codigo || !elegida) return
    setError(null)
    empezar(async () => {
      const res = await desguazar({
        codigo,
        motivo: String(datos.get('motivo') ?? ''),
        nota: String(datos.get('nota') ?? '') || undefined,
        pallet: pallet(),
      })
      if (!res.ok) return setError(res.error)
      setHecho(res.hecho)
      limpiar()
    })
  }

  if (!codigo) {
    return (
      <div className="flex flex-col gap-3">
        <ScanInput label="Escanea el pallet o la posición" disabled={pending} onScan={abrir} />
        <p className="text-sm text-azul/60">
          El producto, el lote y la cantidad los pone el sistema. El espacio de calidad también.
        </p>
        {hecho ? (
          <Logro>
            {hecho.pallet} · {hecho.sku} {hecho.nombre} —{' '}
            {hecho.a
              ? `de ${hecho.de} a ${hecho.a}.`
              : `sale de ${hecho.de} y del inventario: ${hecho.motivo}.`}
          </Logro>
        ) : null}
        {error ? <Aviso>{error}</Aviso> : null}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="rounded-2xl bg-azul-08 p-4">
        <div className="flex items-baseline justify-between gap-3">
          <p className="text-sm text-azul/60">
            {elegida?.enCalidad ? 'Retenido en' : 'Está en'}
          </p>
          <button type="button" onClick={limpiar} className="text-sm underline underline-offset-4">
            Otro pallet
          </button>
        </div>
        <p className="text-lg tabular-nums">{elegida?.posicion ?? codigo}</p>
      </div>

      {elegida ? (
        <div className="flex flex-col gap-1 rounded-2xl border border-borde p-4">
          <p className="text-lg">
            {elegida.sku} {elegida.nombre}
          </p>
          <p className="text-sm text-azul/70">
            {elegida.pallet ? `${elegida.pallet} · ` : 'Sin pallet · '}
            {cantidad(elegida)}
          </p>
          {elegida.lote || elegida.vence ? (
            <p className="text-sm text-azul/60">
              {elegida.lote ? `Lote ${elegida.lote}` : ''}
              {elegida.lote && elegida.vence ? ' · ' : ''}
              {elegida.vence ? `Vence ${fecha(elegida.vence)}` : ''}
            </p>
          ) : null}
          {elegida.apartada > 0 ? (
            <p className="mt-2 text-sm text-azul/70">
              Hay {elegida.apartada.toLocaleString('es-HN')} unidades apartadas para un pedido.
              Hay que soltar el pedido o terminar el surtido antes de tocar este pallet.
            </p>
          ) : null}
          {cosas.length > 1 ? (
            <button
              type="button"
              onClick={() => {
                setElegida(null)
                setSacando(false)
              }}
              className="mt-2 self-start text-sm underline underline-offset-4"
            >
              No es ese, es otro pallet
            </button>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-azul/70">
            Aquí hay {cosas.length} cosas. Escanea la matrícula del pallet, o tócalo en la lista.
          </p>
          <ul className="flex flex-col gap-2">
            {cosas.map((c) => (
              <li key={`${c.pallet ?? 'suelto'}-${c.sku}`}>
                <button
                  type="button"
                  onClick={() => setElegida(c)}
                  className={`${BOTON_SUAVE} h-auto flex-col items-start gap-0.5 px-4 py-3 text-left`}
                >
                  <span className="text-base">{c.pallet ?? 'Cajas sueltas'}</span>
                  <span className="text-sm text-azul/60">
                    {c.sku} {c.nombre} · {cantidad(c)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <ScanInput label="Matrícula del pallet" disabled={pending} onScan={abrir} />
        </div>
      )}

      {elegida && !sacando ? (
        <div className="flex flex-col gap-3">
          {elegida.enCalidad ? (
            <>
              <button type="button" onClick={devolver} disabled={pending} className={BOTON}>
                Está bueno, que vuelva
              </button>
              <p className="text-sm text-azul/60">
                El pallet entero vuelve al almacén; si quedó menos de un pallet, va a la cara de
                picking de ese producto.
              </p>
            </>
          ) : (
            <form className="flex flex-col gap-3">
              <label className="flex flex-col gap-1.5">
                <span className={ETIQUETA}>¿Qué tiene?</span>
                <input
                  name="nota"
                  required
                  maxLength={500}
                  placeholder="Mojado, cajas golpeadas, sin etiqueta…"
                  className={CAMPO}
                />
              </label>
              <button formAction={guardar} disabled={pending} className={BOTON}>
                Retener en calidad
              </button>
            </form>
          )}
          <button
            type="button"
            onClick={() => setSacando(true)}
            disabled={pending}
            className={BOTON_SUAVE}
          >
            Sacarlo del inventario
          </button>
        </div>
      ) : null}

      {elegida && sacando ? (
        <form className="flex flex-col gap-3 rounded-2xl border border-borde p-4">
          <p className="text-sm text-azul/70">
            Esto saca el pallet del inventario y no vuelve. El motivo es el que va a cuadrar con
            la papelería de SAP.
          </p>
          <label className="flex flex-col gap-1.5">
            <span className={ETIQUETA}>¿Por qué sale?</span>
            <select name="motivo" required defaultValue="" className={CAMPO}>
              <option value="" disabled>
                Escoge el motivo
              </option>
              {motivos.map((m) => (
                <option key={m.code} value={m.code}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className={ETIQUETA}>Nota, si hace falta</span>
            <input name="nota" maxLength={500} className={CAMPO} />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <button formAction={sacar} disabled={pending} className={BOTON}>
              Sí, al desguace
            </button>
            <button
              type="button"
              onClick={() => setSacando(false)}
              disabled={pending}
              className={BOTON_SUAVE}
            >
              Mejor no
            </button>
          </div>
        </form>
      ) : null}

      {error ? <Aviso>{error}</Aviso> : null}
    </div>
  )
}
