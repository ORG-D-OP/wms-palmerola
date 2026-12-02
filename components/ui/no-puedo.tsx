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
        onClick={() => devolver(razon)}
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
