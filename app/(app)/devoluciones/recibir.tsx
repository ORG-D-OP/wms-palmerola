'use client'

import { useState, useTransition } from 'react'
import { ScanInput } from '@/components/ui/scan-input'
import { Aviso, Logro } from '@/components/ui/feedback'
import { BOTON, BOTON_SUAVE, CAMPO, ETIQUETA } from '@/components/ui/campos'
import { plural } from '@/lib/plural'
import { registrar, type Recibida } from './actions'

export type Motivo = { code: string; name: string; destino: string }

const ADONDE: Record<string, string> = {
  PICKING: 'vuelve a surtirse',
  ALMACEN: 'vuelve al almacén',
  CALIDAD: 'lo mira calidad',
  DESGUACE: 'sale del inventario',
}

/**
 * Lo que vuelve del camión, producto por producto.
 *
 * Se escanea el código de la caja y se dice cuántas y por qué. El motivo no es papeleo: es lo
 * que decide a dónde va después, y por eso la pantalla lo enseña al escogerlo —el que está en
 * el andén tiene que ver que «cliente cerrado» vuelve a venderse y «vencido» no—.
 *
 * No se pregunta a dónde ponerlo: todo entra a la jaula del andén 15 y ahí se queda, a la
 * vista, hasta que el jefe lo mire. Eso es a propósito: lo que vuelve de ruta nadie sabe
 * todavía si se puede vender.
 */
export function Recibir({ motivos, jaula }: { motivos: Motivo[]; jaula: string }) {
  const [codigo, setCodigo] = useState<string | null>(null)
  const [motivo, setMotivo] = useState(motivos[0]?.code ?? '')
  const [hecho, setHecho] = useState<Recibida | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, empezar] = useTransition()

  const escogido = motivos.find((m) => m.code === motivo)

  const abrir = (texto: string) => {
    if (!texto.trim()) return
    setError(null)
    setHecho(null)
    setCodigo(texto.trim().toUpperCase())
  }

  const guardar = (datos: FormData) => {
    if (!codigo) return
    setError(null)
    empezar(async () => {
      const res = await registrar({
        codigo,
        cajas: String(datos.get('cajas') ?? ''),
        motivo,
        lote: String(datos.get('lote') ?? '') || undefined,
        vence: String(datos.get('vence') ?? '') || undefined,
        nota: String(datos.get('nota') ?? '') || undefined,
      })
      if (!res.ok) return setError(res.error)
      setHecho(res.recibida)
      setCodigo(null)
    })
  }

  if (!codigo) {
    return (
      <div className="flex flex-col gap-3">
        <ScanInput label="Escanea el producto que volvió" disabled={pending} onScan={abrir} />
        <p className="text-sm text-azul/60">
          Todo lo que vuelve se queda en {jaula} hasta que lo miren.
        </p>
        {hecho ? (
          <Logro>
            {hecho.sku} {hecho.nombre} · {hecho.cantidad.toLocaleString('es-HN')}{' '}
            {plural(hecho.cantidad, 'unidad', 'unidades')} en {hecho.jaula} — {hecho.motivo}.
          </Logro>
        ) : null}
        {error ? <Aviso>{error}</Aviso> : null}
      </div>
    )
  }

  return (
    <form action={guardar} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1 rounded-2xl bg-azul-08 p-4">
        <span className={ETIQUETA}>Volvió</span>
        <span className="text-lg">{codigo}</span>
      </div>

      <label className="flex flex-col gap-1">
        <span className={ETIQUETA}>Cuántas cajas</span>
        <input
          name="cajas"
          type="number"
          inputMode="decimal"
          step="any"
          min="0"
          required
          autoFocus
          className={CAMPO}
        />
      </label>

      <label className="flex flex-col gap-1">
        <span className={ETIQUETA}>Por qué volvió</span>
        <select
          name="motivo"
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          className={CAMPO}
        >
          {motivos.map((m) => (
            <option key={m.code} value={m.code}>
              {m.name}
            </option>
          ))}
        </select>
        {escogido ? (
          <span className="text-sm text-azul/60">
            Con ese motivo, {ADONDE[escogido.destino] ?? 'lo mira el jefe'}.
          </span>
        ) : null}
      </label>

      <div className="flex gap-3">
        <label className="flex flex-1 flex-col gap-1">
          <span className={ETIQUETA}>Lote</span>
          <input name="lote" className={CAMPO} />
        </label>
        <label className="flex flex-1 flex-col gap-1">
          <span className={ETIQUETA}>Vence</span>
          <input name="vence" type="date" className={CAMPO} />
        </label>
      </div>

      <label className="flex flex-col gap-1">
        <span className={ETIQUETA}>Nota</span>
        <input name="nota" placeholder="Qué le pasó, si hace falta" className={CAMPO} />
      </label>

      {error ? <Aviso>{error}</Aviso> : null}

      <button type="submit" disabled={pending} className={BOTON}>
        {pending ? 'Recibiendo…' : 'Recibir'}
      </button>
      <button type="button" onClick={() => setCodigo(null)} className={BOTON_SUAVE}>
        No es ése
      </button>
    </form>
  )
}
