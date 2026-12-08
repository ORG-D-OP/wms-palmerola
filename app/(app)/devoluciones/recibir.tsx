'use client'

import { useState, useTransition } from 'react'
import { ScanInput } from '@/components/ui/scan-input'
import { Aviso, Logro } from '@/components/ui/feedback'
import { BOTON, BOTON_SUAVE, CAMPO, ETIQUETA } from '@/components/ui/campos'
import { plural } from '@/lib/plural'
import { textoCajas } from '@/lib/cajas'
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
  const [sueltas, setSueltas] = useState('')
  const [lote, setLote] = useState('')
  const [vence, setVence] = useState('')
  const [nota, setNota] = useState('')
  /** De qué despacho vino. Arranca en el que adivina la base y se puede cambiar o vaciar. */
  const [orderId, setOrderId] = useState('')
  const [hecho, setHecho] = useState<Recibida | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, empezar] = useTransition()

  const escogido = motivos.find((m) => m.code === motivo)

  const limpiar = () => {
    setCodigo(null)
    setProducto(null)
    setCajas('')
    setSueltas('')
    setLote('')
    setVence('')
    setNota('')
    setOrderId('')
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
      setOrderId(res.producto.candidatos[0]?.orderId ?? '')
    })
  }

  const guardar = () => {
    if (!codigo) return
    setError(null)
    empezar(async () => {
      const res = await registrar({
        codigo,
        cajas: cajas || 0,
        sueltas: sueltas || 0,
        motivo,
        lote: lote || undefined,
        vence,
        orderId: orderId || undefined,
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
            {hecho.camion ? ` Del camión ${hecho.camion}.` : ''}
            {hecho.deMas
              ? ` Ojo: de ese producto salieron ${hecho.salieron} y ya vuelven ${hecho.yaVolvieron}.`
              : ''}
          </Logro>
        ) : null}
        {error ? <Aviso>{error}</Aviso> : null}
      </div>
    )
  }

  const enteras = Math.max(0, Math.trunc(Number(cajas) || 0))
  const bolsas = Math.max(0, Math.trunc(Number(sueltas) || 0))
  const unidades = enteras * producto.porCaja + bolsas
  const deDonde = producto.candidatos.find((c) => c.orderId === orderId)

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

      {/*
        Cajas y sueltas por separado, como al surtir. Lo que vuelve de ruta vuelve roto por la
        mitad —seis cajas y nueve bolsas—, y antes había un solo campo con decimales: el que
        recibía tenía que dividir de cabeza para teclear 6.375.
      */}
      <div className="flex gap-3">
        <label className="flex flex-1 flex-col gap-1">
          <span className={ETIQUETA}>Cajas</span>
          <input
            type="number"
            inputMode="numeric"
            step="1"
            min="0"
            value={cajas}
            onChange={(e) => setCajas(e.target.value)}
            autoFocus
            className={CAMPO}
          />
        </label>
        <label className="flex flex-1 flex-col gap-1">
          <span className={ETIQUETA}>Sueltas</span>
          <input
            type="number"
            inputMode="numeric"
            step="1"
            min="0"
            value={sueltas}
            onChange={(e) => setSueltas(e.target.value)}
            className={CAMPO}
          />
        </label>
      </div>
      {unidades > 0 ? (
        <span className="-mt-2 text-sm text-azul/60">
          Son {plural(unidades, 'unidad', 'unidades')} en total.
        </span>
      ) : null}

      {/*
        De dónde vino, ya puesto.

        Se pregunta no preguntando: la base adivina el último despacho que salió con ese
        producto y aquí sale escogido, así que el que está en el andén no teclea nada. Está
        para corregirlo cuando se sabe, y para poder decir «no sé», que es una respuesta
        válida —el camión pudo salir antes de que esto existiera—.
      */}
      {producto.candidatos.length > 0 ? (
        <label className="flex flex-col gap-1">
          <span className={ETIQUETA}>De qué camión</span>
          <select
            value={orderId}
            onChange={(e) => setOrderId(e.target.value)}
            className={CAMPO}
          >
            {producto.candidatos.map((c) => (
              <option key={c.orderId} value={c.orderId}>
                {c.camion} · {c.dias === 0 ? 'hoy' : `hace ${plural(c.dias, 'día', 'días')}`}
                {c.cliente ? ` · ${c.cliente}` : ''}
              </option>
            ))}
            <option value="">No sé de dónde vino</option>
          </select>
          {deDonde ? (
            <span className="text-sm text-azul/60">
              Llevaba {textoCajas(deDonde.salieron, producto.porCaja)}
              {deDonde.yaVolvieron > 0
                ? `, y ya volvieron ${textoCajas(deDonde.yaVolvieron, producto.porCaja)}`
                : ''}
              {unidades > 0 && deDonde.yaVolvieron + unidades > deDonde.salieron
                ? '. Con ésta vuelve más de lo que salió: se recibe igual, pero revísalo.'
                : '.'}
            </span>
          ) : null}
        </label>
      ) : null}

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
          <span className={ETIQUETA}>Lote (si se lee)</span>
          <input value={lote} onChange={(e) => setLote(e.target.value)} className={CAMPO} />
        </label>
        <label className="flex flex-1 flex-col gap-1">
          <span className={ETIQUETA}>Vence</span>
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

      <button
        type="button"
        onClick={guardar}
        disabled={pending || unidades <= 0 || !vence}
        className={BOTON}
      >
        {pending ? 'Recibiendo…' : 'Recibir'}
      </button>
      <button type="button" onClick={limpiar} className={BOTON_SUAVE}>
        No es ése
      </button>
    </div>
  )
}
