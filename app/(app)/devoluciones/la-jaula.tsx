'use client'

import { useState, useTransition } from 'react'
import { ScanInput } from '@/components/ui/scan-input'
import { Aviso, Logro } from '@/components/ui/feedback'
import { BOTON, BOTON_SUAVE, CAMPO, ETIQUETA } from '@/components/ui/campos'
import { plural } from '@/lib/plural'
import { resolver, type Resuelta } from './actions'
import { fecha } from '@/lib/fechas'
import { desglose, textoCajas } from '@/lib/cajas'

export type EnLaJaula = {
  id: string
  dias: number
  sku: string
  producto: string
  cantidad: number
  porCaja: number
  lote: string | null
  vence: string | null
  nota: string | null
  motivo: string
  destino: string
  registradaPor: string | null
  /** Si ya lleva más días en la jaula de los que dice `site.dias_en_jaula_avisa`. */
  llevaMucho: boolean
  /** Lo que sigue en la jaula: menos que `cantidad` cuando ya se sacó un pedazo. */
  queda: number
  /** Lo que ya salió a pedazos. Cero en la mayoría. */
  yaSalio: number
  /** De qué camión se cree que vino, y si eso lo adivinó el sistema. */
  camion: string
  origenAdivinado: boolean
}

const DESTINOS = [
  { code: 'PICKING', label: 'A picking: se vuelve a surtir' },
  { code: 'ALMACEN', label: 'Al almacén: pallet entero, a guardar' },
  { code: 'CALIDAD', label: 'A calidad: que lo revisen' },
  { code: 'DESGUACE', label: 'Al desguace: fuera del inventario' },
] as const

const PIDE_POSICION = (destino: string) => destino === 'PICKING' || destino === 'ALMACEN'

/**
 * La hoja de evaluación: lo que está en la jaula esperando que alguien decida.
 *
 * El motivo ya dijo a dónde va, así que la pantalla llega con esa respuesta puesta; lo que
 * hace falta es que alguien la mire de cerca y la confirme o la cambie. Lo de los días es lo
 * que de verdad importa aquí: una devolución olvidada en el andén es producto que no se vende
 * y espacio de andén que no se usa.
 */
export function LaJaula({ filas, puedeResolver }: { filas: EnLaJaula[]; puedeResolver: boolean }) {
  const [abierta, setAbierta] = useState<string | null>(null)
  const [destino, setDestino] = useState<string>('')
  const [hecho, setHecho] = useState<{ resuelta: Resuelta; porCaja: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, empezar] = useTransition()

  const mirar = (fila: EnLaJaula) => {
    setError(null)
    setHecho(null)
    setAbierta(fila.id)
    setDestino(fila.destino)
  }

  const mandar = (
    id: string,
    cantidad: { cajas: number; sueltas: number },
    porCaja: number,
    posicion?: string,
    nota?: string,
  ) => {
    setError(null)
    empezar(async () => {
      const res = await resolver({ id, posicion, destino, nota, ...cantidad })
      if (!res.ok) return setError(res.error)
      setHecho({ resuelta: res.resuelta, porCaja })
      setAbierta(null)
    })
  }

  if (filas.length === 0) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-azul/60">
          La jaula está vacía: no hay nada esperando que lo miren.
        </p>
        {hecho ? <Hizo resuelta={hecho.resuelta} porCaja={hecho.porCaja} /> : null}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      {hecho ? <Hizo resuelta={hecho.resuelta} porCaja={hecho.porCaja} /> : null}
      {error && abierta === null ? <Aviso>{error}</Aviso> : null}

      <ul className="flex flex-col gap-3">
        {filas.map((f) => (
          <li key={f.id} className="flex flex-col gap-2 rounded-2xl bg-azul-08 p-4">
            <span className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate">
                {f.sku} {f.producto}
              </span>
              {/*
                Los días ya estaban aquí; lo que se añade es que la que lleva demasiado deja
                de estar apagada. No va en rojo a propósito: el rojo del manual es para
                errores, y esto no es un error, es que alguien tiene que venir a mirarla.
              */}
              <span
                className={`shrink-0 text-sm tabular-nums ${
                  f.llevaMucho ? 'font-medium text-azul' : 'text-azul/70'
                }`}
              >
                {f.dias === 0 ? 'hoy' : `hace ${plural(f.dias, 'día', 'días')}`}
              </span>
            </span>

            <span className="text-sm text-azul/70">
              {textoCajas(f.queda, f.porCaja)}
              {f.yaSalio > 0 ? ` · de ${textoCajas(f.cantidad, f.porCaja)} que volvieron` : ''}
              {f.lote ? ` · Lote ${f.lote}` : ''}
              {f.vence ? ` · Vence ${fecha(f.vence)}` : ''}
            </span>

            <span className="text-sm">{f.motivo}</span>
            {/*
              De dónde vino. Se dice «parece» cuando lo adivinó el sistema, porque la
              diferencia entre eso y un dato que alguien escogió es la que importa el día que
              haya que reclamarle a un transportista.
            */}
            {f.camion ? (
              <span className="text-sm text-azul/70">
                {f.origenAdivinado ? 'Parece del camión' : 'Del camión'} {f.camion}
              </span>
            ) : null}
            {f.nota ? <span className="text-sm text-azul/70">{f.nota}</span> : null}
            {f.registradaPor ? (
              <span className="text-sm text-azul/50">La recibió {f.registradaPor}</span>
            ) : null}

            {!puedeResolver ? null : abierta === f.id ? (
              <Evaluar
                fila={f}
                destino={destino}
                cambiar={setDestino}
                error={error}
                pending={pending}
                mandar={mandar}
                cerrar={() => setAbierta(null)}
              />
            ) : (
              <button type="button" onClick={() => mirar(f)} className={BOTON_SUAVE}>
                Mirarla
              </button>
            )}
          </li>
        ))}
      </ul>

      {!puedeResolver ? (
        <p className="text-sm text-azul/60">
          Lo que se hace con cada una lo decide el jefe de bodega.
        </p>
      ) : null}
    </div>
  )
}

function Hizo({ resuelta, porCaja }: { resuelta: Resuelta; porCaja: number }) {
  return (
    <Logro>
      {resuelta.sku} {resuelta.nombre} · {textoCajas(resuelta.cantidad, porCaja)}{' '}
      {resuelta.destino === 'DESGUACE' ? resuelta.a : `a ${resuelta.a}`}.
      {/* Lo que sobró sigue ahí, y el que acaba de mandar la mitad tiene que saberlo. */}
      {resuelta.queda > 0
        ? ` Quedan ${textoCajas(resuelta.queda, porCaja)} en la jaula.`
        : ''}
    </Logro>
  )
}

function Evaluar({
  fila,
  destino,
  cambiar,
  error,
  pending,
  mandar,
  cerrar,
}: {
  fila: EnLaJaula
  destino: string
  cambiar: (destino: string) => void
  error: string | null
  pending: boolean
  mandar: (
    id: string,
    cantidad: { cajas: number; sueltas: number },
    porCaja: number,
    posicion?: string,
    nota?: string,
  ) => void
  cerrar: () => void
}) {
  const [nota, setNota] = useState('')

  /*
    Cuánto va, con lo que queda ya puesto.

    Así quien no tiene nada que partir no teclea nada: abre, mira el destino y manda. Y quien
    sí —tres cajas golpeadas de las diez que volvieron— le baja el número y el resto se queda
    en la jaula, en su propio renglón, esperando su destino.
  */
  const todo = desglose(fila.queda, fila.porCaja)
  const [cajas, setCajas] = useState(String(todo.cajas))
  const [sueltas, setSueltas] = useState(String(todo.sueltas))

  const enteras = Math.max(0, Math.trunc(Number(cajas) || 0))
  const bolsas = Math.max(0, Math.trunc(Number(sueltas) || 0))
  const van = enteras * fila.porCaja + bolsas
  const cantidad = { cajas: enteras, sueltas: bolsas }
  const sobra = fila.queda - van

  return (
    <div className="flex flex-col gap-3 border-t border-borde pt-3">
      <label className="flex flex-col gap-1">
        <span className={ETIQUETA}>A dónde va</span>
        <select value={destino} onChange={(e) => cambiar(e.target.value)} className={CAMPO}>
          {DESTINOS.map((d) => (
            <option key={d.code} value={d.code}>
              {d.label}
            </option>
          ))}
        </select>
      </label>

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
      <p className="-mt-1 text-sm text-azul/60">
        {van > fila.queda
          ? `En la jaula sólo quedan ${textoCajas(fila.queda, fila.porCaja)}.`
          : sobra > 0
            ? `Se quedan ${textoCajas(sobra, fila.porCaja)} en la jaula, para decidir aparte.`
            : 'Va todo lo que queda.'}
      </p>

      {destino === 'CALIDAD' ? (
        <label className="flex flex-col gap-1">
          <span className={ETIQUETA}>Qué tiene</span>
          <input
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            placeholder="Eso es lo que va a leer calidad"
            className={CAMPO}
          />
        </label>
      ) : null}

      {error ? <Aviso>{error}</Aviso> : null}

      {PIDE_POSICION(destino) ? (
        <>
          <ScanInput
            label="Escanea dónde lo dejaste"
            disabled={pending || van <= 0 || van > fila.queda}
            onScan={(posicion) => mandar(fila.id, cantidad, fila.porCaja, posicion, nota || undefined)}
          />
          <p className="text-sm text-azul/60">
            Se apunta donde quedó: escanea la posición después de dejarlo ahí.
          </p>
        </>
      ) : (
        <button
          type="button"
          disabled={pending || van <= 0 || van > fila.queda}
          onClick={() => mandar(fila.id, cantidad, fila.porCaja, undefined, nota || undefined)}
          className={BOTON}
        >
          {pending ? 'Mandando…' : destino === 'DESGUACE' ? 'Sacarla del inventario' : 'Mandarla'}
        </button>
      )}

      <button type="button" onClick={cerrar} className={BOTON_SUAVE}>
        Dejarla en la jaula
      </button>
    </div>
  )
}
