'use client'

import { useState, useTransition } from 'react'
import { ScanInput } from '@/components/ui/scan-input'
import { Aviso, Logro } from '@/components/ui/feedback'
import { BOTON, BOTON_SUAVE, CAMPO, ETIQUETA } from '@/components/ui/campos'
import { plural } from '@/lib/plural'
import { registrar, verProducto, type Producto, type Recibida } from './actions'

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
 * Se escanea el código de la caja y la pantalla **dice qué producto es** antes de preguntar
 * nada: el que está en el andén no sabe leer trece dígitos, y hay 81 códigos repetidos en el
 * maestro. Un código que no existe se rechaza ahí mismo, no después de rellenar cinco campos.
 *
 * El motivo no es papeleo: es lo que decide a dónde va después, y por eso la pantalla lo
 * enseña al escogerlo —el que recibe tiene que ver que «cliente cerrado» vuelve a venderse y
 * «vencido» no—.
 *
 * Los campos van controlados a propósito. React 19 vacía el formulario cuando la acción de un
 * `<form action>` termina, así que con campos sueltos un error borraba las cajas, el lote y el
 * vencimiento y había que teclearlo todo otra vez.
 */
export function Recibir({ motivos, jaula }: { motivos: Motivo[]; jaula: string }) {
  const [codigo, setCodigo] = useState<string | null>(null)
  const [producto, setProducto] = useState<Producto | null>(null)
  const [motivo, setMotivo] = useState(motivos[0]?.code ?? '')
  const [cajas, setCajas] = useState('')
  const [lote, setLote] = useState('')
  const [vence, setVence] = useState('')
  const [nota, setNota] = useState('')
  const [hecho, setHecho] = useState<Recibida | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, empezar] = useTransition()

  const escogido = motivos.find((m) => m.code === motivo)

  const limpiar = () => {
    setCodigo(null)
    setProducto(null)
    setCajas('')
    setLote('')
    setVence('')
    setNota('')
    setError(null)
  }

  const abrir = (texto: string) => {
    if (!texto.trim()) return
    setError(null)
    setHecho(null)
    empezar(async () => {
      const res = await verProducto(texto)
      if (!res.ok) return setError(res.error)
      setCodigo(texto.trim().toUpperCase())
      setProducto(res.producto)
    })
  }

  const guardar = () => {
    if (!codigo) return
    setError(null)
    empezar(async () => {
      const res = await registrar({
        codigo,
        cajas,
        motivo,
        lote: lote || undefined,
        vence: vence || undefined,
        nota: nota || undefined,
      })
      if (!res.ok) return setError(res.error)
      setHecho(res.recibida)
      limpiar()
    })
  }

  if (!codigo || !producto) {
    return (
      <div className="flex flex-col gap-3">
        <ScanInput label="Escanea el producto que volvió" disabled={pending} onScan={abrir} />
        <p className="text-sm text-azul/60">
          Todo lo que vuelve se queda en {jaula} hasta que lo miren.
        </p>
        {hecho ? (
          <Logro>
            {hecho.sku} {hecho.nombre} · {plural(hecho.cantidad, 'unidad', 'unidades')} en{' '}
            {hecho.jaula} — {hecho.motivo}.
          </Logro>
        ) : null}
        {error ? <Aviso>{error}</Aviso> : null}
      </div>
    )
  }

  const cuantas = Number(cajas)
  const unidades = Number.isFinite(cuantas) && cuantas > 0 ? cuantas * producto.porCaja : 0

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1 rounded-2xl bg-azul-08 p-4">
        <span className={ETIQUETA}>Volvió</span>
        <span className="text-lg">
          {producto.sku} {producto.nombre}
        </span>
        <span className="text-sm text-azul/60">
          La caja trae {plural(producto.porCaja, 'unidad', 'unidades')}
        </span>
      </div>

      <label className="flex flex-col gap-1">
        <span className={ETIQUETA}>Cuántas cajas</span>
        <input
          type="number"
          inputMode="decimal"
          step="any"
          min="0"
          value={cajas}
          onChange={(e) => setCajas(e.target.value)}
          autoFocus
          className={CAMPO}
        />
        {unidades > 0 ? (
          <span className="text-sm text-azul/60">
            Son {plural(unidades, 'unidad', 'unidades')}.
          </span>
        ) : null}
      </label>

      <label className="flex flex-col gap-1">
        <span className={ETIQUETA}>Por qué volvió</span>
        <select value={motivo} onChange={(e) => setMotivo(e.target.value)} className={CAMPO}>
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
          <input value={lote} onChange={(e) => setLote(e.target.value)} className={CAMPO} />
        </label>
        <label className="flex flex-1 flex-col gap-1">
          <span className={ETIQUETA}>{producto.fefo ? 'Vence' : 'Vence (si trae)'}</span>
          <input
            type="date"
            value={vence}
            onChange={(e) => setVence(e.target.value)}
            className={CAMPO}
          />
        </label>
      </div>

      <label className="flex flex-col gap-1">
        <span className={ETIQUETA}>Nota</span>
        <input
          value={nota}
          onChange={(e) => setNota(e.target.value)}
          placeholder="Qué le pasó, si hace falta"
          className={CAMPO}
        />
      </label>

      {error ? <Aviso>{error}</Aviso> : null}

      <button type="button" onClick={guardar} disabled={pending} className={BOTON}>
        {pending ? 'Recibiendo…' : 'Recibir'}
      </button>
      <button type="button" onClick={limpiar} className={BOTON_SUAVE}>
        No es ése
      </button>
    </div>
  )
}
