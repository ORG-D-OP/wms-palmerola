'use client'

import { useState } from 'react'
import { BOTON_SUAVE, CAMPO, ETIQUETA } from './campos'

/**
 * La salida de la tarea que no se puede hacer.
 *
 * Va en Guardar y en Surtir, que son las dos pantallas donde se pasa el día, y hasta ahora no
 * tenían ninguna: el que llegaba al andén y no encontraba el pallet sólo tenía delante el
 * campo de escaneo. Y mientras tenga una tarea en mano no le cae otra, así que la única salida
 * de verdad era cerrar el turno o buscar al jefe para que se la quitara desde Disponibilidad.
 *
 * Empieza cerrada, en un enlace chico y no en un botón: es la salida de emergencia, no lo que
 * se hace normalmente, y un botón grande al lado del escaneo invita a usarla cuando cuesta
 * encontrar el pallet. La razón es obligatoria porque es lo que el jefe lee para saber si la
 * tarea se puede volver a mandar o si hay algo que arreglar en la bodega.
 */
/**
 * Lo que se le dice al que acaba de devolver una tarea.
 *
 * Cuando no queda nadie más a quien dársela, la cola se la devuelve a él mismo. Eso es de la
 * 0124 y está bien —entre las dos veces puede que alguien haya puesto el pallet donde va—,
 * pero entonces no vale decirle «aquí tienes la siguiente», porque es la misma de antes: el
 * que está solo en el turno la devuelve, la ve volver y no entiende qué pasó. Así que se le
 * dice, y se le dice por dónde sale de verdad.
 */
export function volvioALaCola(que: string, siguiente: 'la misma' | 'otra' | 'ninguna') {
  if (siguiente === 'la misma') {
    return (
      `Ahora mismo no hay nadie más a quien dársela, así que te vuelve la misma ${que}. ` +
      'Si de verdad no se puede hacer, el jefe de bodega te la quita desde Disponibilidad.'
    )
  }
  if (siguiente === 'otra') return `La ${que} volvió a la cola. Aquí tienes la siguiente.`
  return `La ${que} volvió a la cola. No queda nada más por ahora.`
}

export function NoPuedo({
  pending,
  devolver,
  que = 'tarea',
  ejemplo = 'El pallet no está en el andén, llegó roto…',
}: {
  pending: boolean
  devolver: (razon: string) => void
  /** Cómo se llama lo que se devuelve, para que la frase diga lo que el operario ve. */
  que?: string
  ejemplo?: string
}) {
  const [abierto, setAbierto] = useState(false)
  const [razon, setRazon] = useState('')

  if (!abierto) {
    return (
      <button
        type="button"
        onClick={() => setAbierto(true)}
        className="text-sm text-azul/60 underline underline-offset-4"
      >
        No puedo con esta {que}
      </button>
    )
  }

  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-borde p-4">
      <label className={ETIQUETA} htmlFor="razon-no-puedo">
        ¿Qué pasó?
      </label>
      <input
        id="razon-no-puedo"
        className={CAMPO}
        value={razon}
        onChange={(e) => setRazon(e.target.value)}
        maxLength={200}
        placeholder={ejemplo}
      />
      <button
        type="button"
        onClick={() => {
          setAbierto(false)
          setRazon('')
          devolver(razon)
        }}
        disabled={pending}
        className={BOTON_SUAVE}
      >
        Devolverla a la cola
      </button>
      <button
        type="button"
        onClick={() => setAbierto(false)}
        className="text-sm text-azul/60 underline underline-offset-4"
      >
        Mejor no
      </button>
    </div>
  )
}
