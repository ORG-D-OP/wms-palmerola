'use client'

import { useState } from 'react'
import { Icon } from './ui/icon'
import { fecha } from '@/lib/fechas'
import { posicionEnPalabras } from '@/lib/posiciones'

export type Celda = {
  code: string
  bahia: number
  nivel: number
  fondo: number
  sku: string | null
  name: string | null
  lot: string | null
  expiry: string | null
  lpn: string | null
  apartada: boolean
  uso: string
}

export type Cara = {
  zona: string
  carril: string
  niveles: number
  bahias: number
  fondos: number
  /** Bahías entre poste y poste, de `zone_spec`. Es lo que agrupa el dibujo. */
  bastidor: number
  celdas: Celda[]
}

const ESTADO = {
  libre: 'bg-white',
  ocupada: 'bg-azul text-white',
  apartada: 'bg-celeste/40',
  otroUso: 'bg-azul-08 text-azul/40',
}

function claseDe(c: Celda | undefined) {
  if (!c) return 'bg-transparent'
  if (c.uso !== 'PRODUCTO') return ESTADO.otroUso
  if (c.sku) return ESTADO.ocupada
  if (c.apartada) return ESTADO.apartada
  return ESTADO.libre
}

/**
 * La cara del rack, como la ve el montacarguista al llegar al pasillo.
 *
 * **Un cuadro es una bahía, no una posición.** Se dibujaban las dos profundidades una al
 * lado de la otra, y así una cara de 16 bahías se leía como 32 pallets en fila: es
 * exactamente lo que no es. Desde el pasillo se ven 16, y detrás de cada uno hay otro que no
 * se ve. Por eso el cuadro lleva el color del frente, que es el que se alcanza, y el fondo va
 * en la esquina, pequeño y detrás. Lo que hay en los dos se lee entero al tocar la bahía.
 *
 * Y las bahías se agrupan de `bastidor` en `bastidor`, que es lo que hay entre poste y poste:
 * quien mira el rack cuenta parejas, no cuadros sueltos, y así el dibujo se cuenta igual que
 * la estantería.
 *
 * La vista de planta no puede mostrar esto: en planta, seis niveles son un solo cuadro.
 */
export function RackFace({ cara, destino }: { cara: Cara; destino?: string }) {
  // Se escoge la bahía, no la posición: desde el pasillo se señala un hueco de la estantería
  // y recién al mirarlo se sabe qué hay delante y qué detrás. El panel cuenta las dos.
  const [bahiaSel, setBahia] = useState<{ b: number; n: number } | null>(null)

  const porClave = new Map(
    cara.celdas.map((c) => [`${c.bahia}|${c.nivel}|${c.fondo}`, c]),
  )
  const niveles = Array.from({ length: cara.niveles }, (_, i) => cara.niveles - i)
  const bahias = Array.from({ length: cara.bahias }, (_, i) => i + 1)
  const fondos = Array.from({ length: cara.fondos }, (_, i) => i + 1)
  const elegidas = bahiaSel
    ? (fondos
        .map((p) => porClave.get(`${bahiaSel.b}|${bahiaSel.n}|${p}`))
        .filter(Boolean) as Celda[])
    : []

  return (
    <div className="flex flex-col gap-3">
      <div className="desplazador overflow-x-auto pb-1">
        {/*
          El hueco entre bahías tiene que ser mucho mayor que el de dentro de la pareja. Con
          2 px fuera y 1 px dentro se leían 32 cuadros iguales en fila, y eso se entiende como
          32 pallets de lado —que es lo que parece en el alzado del plano, donde entre poste y
          poste caben dos—. No son de lado: son uno detrás de otro, y la profundidad en un
          alzado no se dibuja. Separando las bahías, la cara se lee como 16 parejas.
        */}
        <table className="border-separate border-spacing-x-1.5 border-spacing-y-0.5">
          <caption className="sr-only">
            Cara del carril {cara.carril}: {cara.bahias} bahías por {cara.niveles} niveles
          </caption>
          <tbody>
            {niveles.map((n) => (
              <tr key={n}>
                <th scope="row" className="pr-1.5 text-right text-[11px] font-normal text-azul/50">
                  N{n}
                </th>
                {bahias.map((b) => {
                  const frente = porClave.get(`${b}|${n}|1`)
                  const fondo = cara.fondos > 1 ? porClave.get(`${b}|${n}|2`) : undefined
                  const enEstaBahia = [frente, fondo].filter(Boolean) as Celda[]
                  const esDestino = enEstaBahia.some((c) => c.code === destino)
                  const estaElegida = bahiaSel?.b === b && bahiaSel?.n === n
                  return (
                    <td
                      key={b}
                      className={`p-0 ${b % cara.bastidor === 0 && b !== cara.bahias ? 'pr-2' : ''}`}
                    >
                      <button
                        type="button"
                        disabled={!frente && !fondo}
                        onClick={() => setBahia(enEstaBahia.length ? { b, n } : null)}
                        title={enEstaBahia.map((c) => `${c.code} · ${posicionEnPalabras(c.code)}`).join('\n')}
                        aria-label={
                          enEstaBahia.length
                            ? `Bahía ${b}, nivel ${n}. ${enEstaBahia
                                .map((c) => `${posicionEnPalabras(c.code)}, ${c.sku ?? 'libre'}`)
                                .join('. ')}`
                            : 'sin posición'
                        }
                        className={`relative h-7 w-7 rounded-[3px] border border-borde/60 ${claseDe(
                          frente,
                        )} ${esDestino ? 'ring-2 ring-[var(--verde)]' : ''} ${
                          estaElegida ? 'outline outline-2 outline-azul' : ''
                        }`}
                      >
                        {/*
                          El fondo no se ve desde el pasillo, así que no puede ocupar la mitad
                          del cuadro: va en la esquina de arriba, pequeño y pegado al borde,
                          que es donde el ojo lee «y detrás hay otro».
                        */}
                        {fondo ? (
                          <span
                            className={`absolute right-0.5 top-0.5 h-2 w-2 rounded-[1px] border border-borde/60 ${claseDe(
                              fondo,
                            )}`}
                          />
                        ) : null}
                      </button>
                    </td>
                  )
                })}
              </tr>
            ))}
            <tr>
              <td />
              {bahias.map((b) => (
                <td
                  key={b}
                  className={`pt-0.5 text-center text-[10px] text-azul/50 tabular-nums ${
                    b % cara.bastidor === 0 && b !== cara.bahias ? 'pr-2' : ''
                  }`}
                >
                  {b}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-azul/60">
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-[3px] border border-borde bg-white" /> libre
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-[3px] bg-azul" /> ocupada
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-[3px] bg-celeste/40" /> apartada
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-3 w-3 rounded-[3px] bg-azul-08" /> otro uso
        </span>
        <span className="flex items-center gap-1.5">
          <span className="relative h-3 w-3 rounded-[3px] border border-borde bg-white">
            <span className="absolute right-0 top-0 h-1.5 w-1.5 rounded-[1px] border border-borde bg-azul" />
          </span>
          el cuadradito de la esquina es el fondo
        </span>
        <span>
          Cada cuadro es <strong>una bahía</strong>, y son las {cara.bahias} que ves desde el
          pasillo. Dentro hay {cara.fondos} posiciones, <strong>una detrás de otra</strong>: el
          color grande es la de delante y el cuadradito es la de atrás, que no se ve hasta bajar
          la primera. Las bahías van de {cara.bastidor} en {cara.bastidor}, que es lo que cabe
          entre poste y poste. Toca una para ver las dos.
        </span>
      </div>

      {elegidas.length ? (
        <div className="flex items-start gap-3 rounded-2xl border border-borde p-4">
          <Icon name="shelves" className="shrink-0 text-azul/60" />
          <div className="min-w-0 flex-1">
            <p className="text-lg">
              Bahía {bahiaSel?.b}, nivel {bahiaSel?.n}
            </p>
            <ul className="mt-3 flex flex-col gap-3">
              {elegidas.map((c) => (
                <li key={c.code} className="border-l-2 border-borde pl-3">
                  <p className="text-sm">
                    <strong>{c.fondo === 1 ? 'Al frente' : 'Al fondo'}</strong>{' '}
                    <span className="tabular-nums text-azul/60">{c.code}</span>
                  </p>
                  {c.sku ? (
                    <>
                      <p className="mt-1">{c.name}</p>
                      <p className="text-sm text-azul/60">
                        {c.sku}
                        {c.lot ? ` · lote ${c.lot}` : ''}
                        {c.expiry ? ` · vence ${fecha(c.expiry)}` : ''}
                      </p>
                      {c.lpn ? <p className="font-mono text-xs text-azul/60">{c.lpn}</p> : null}
                    </>
                  ) : (
                    <p className="mt-1 text-sm text-azul/60">
                      {c.uso !== 'PRODUCTO'
                        ? 'Reservada para otro uso.'
                        : c.apartada
                          ? 'Apartada por una tarea.'
                          : 'Libre.'}
                    </p>
                  )}
                </li>
              ))}
            </ul>
            {/*
              Sólo se dice cuando de verdad estorba: con el frente vacío, el de atrás sale sin
              bajar nada, y repetir el aviso siempre lo convierte en ruido que nadie lee.
            */}
            {elegidas.some((c) => c.fondo > 1) && elegidas.find((c) => c.fondo === 1)?.sku ? (
              <p className="mt-3 text-sm text-azul/70">
                Para sacar el del fondo hay que bajar primero el de enfrente.
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => setBahia(null)}
            aria-label="Cerrar"
            className="shrink-0 text-azul/60"
          >
            <Icon name="close" />
          </button>
        </div>
      ) : null}
    </div>
  )
}
