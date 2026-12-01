'use client'

import { useActionState, useState } from 'react'
import { plural } from '@/lib/plural'
import { Aviso, Logro } from '@/components/ui/feedback'
import { BOTON, CAMPO, ETIQUETA } from '@/components/ui/campos'
import { declarar } from './actions'

export type Destino = { code: string; name: string; detalle: string; guardaProducto: boolean }

/**
 * Para qué sirven las posiciones escogidas: una pregunta, una respuesta, un botón.
 *
 * Antes eran dos cambios ofrecidos a la vez sobre el mismo rango —«mover a un área» y
 * «escoger un uso»— como si fueran independientes, y no lo son: el uso manda sobre el área,
 * así que se podía dejar una posición en el área de calidad y con uso de pallets vacíos, que
 * es decir las dos cosas y que valga la segunda. La lista de aquí es excluyente y escribe las
 * dos columnas de una vez, de modo que esa combinación ya no se puede ni escribir.
 *
 * Los tres criterios del rango viajan ocultos, así que lo que se cambia es exactamente lo que
 * la pantalla acaba de contar.
 */
export function Declarar({
  patron,
  zona,
  nivel,
  cuantas,
  ocupadas,
  andenes,
  destinos,
}: {
  patron: string
  zona: string
  nivel: string
  cuantas: number
  ocupadas: number
  andenes: string[]
  destinos: Destino[]
}) {
  const [resultado, accion, trabajando] = useActionState(declarar, null)
  const [escogido, setEscogido] = useState('')
  const destino = destinos.find((d) => d.code === escogido)

  // El andén es de paso y no se declara: si entra en almacén, el motor de huecos manda
  // pallets a la puerta. La base lo niega igual; aquí se dice antes de que nadie lo intente.
  const hayAndenes = andenes.length > 0
  // Cambiar a un uso que no guarda producto saca la posición del inventario a la vista del
  // motor, así que con algo encima no se deja.
  const estorba = destino && !destino.guardaProducto && ocupadas > 0

  return (
    <form action={accion} className="flex flex-col gap-2">
      <input type="hidden" name="patron" value={patron} />
      <input type="hidden" name="zona" value={zona} />
      <input type="hidden" name="nivel" value={nivel} />

      <label className={ETIQUETA} htmlFor="destino">
        ¿Para qué son estas {plural(cuantas, 'posición', 'posiciones')}?
      </label>
      <select
        id="destino"
        name="destino"
        className={CAMPO}
        value={escogido}
        onChange={(e) => setEscogido(e.target.value)}
      >
        <option value="" disabled>
          Escoge una sola cosa
        </option>
        {destinos.map((d) => (
          <option key={d.code} value={d.code}>
            {d.name}
          </option>
        ))}
      </select>

      {destino ? <p className="text-sm text-azul/60">{destino.detalle}</p> : null}

      {hayAndenes ? (
        <Aviso>
          Ahí hay {plural(andenes.length, 'andén', 'andenes')} y el andén es de paso: no se
          declara. Quítalos del rango antes de cambiar nada ({andenes.slice(0, 5).join(', ')}
          {andenes.length > 5 ? '…' : ''}).
        </Aviso>
      ) : null}

      {estorba ? (
        <Aviso>
          {plural(ocupadas, 'posición tiene', 'posiciones tienen')} producto encima. Para que
          dejen de guardar producto hay que vaciarlas primero.
        </Aviso>
      ) : null}

      <button
        type="submit"
        disabled={trabajando || escogido === '' || hayAndenes || estorba}
        className={BOTON}
      >
        {trabajando
          ? 'Cambiando...'
          : `Cambiar ${plural(cuantas, 'la posición', 'las posiciones')}`}
      </button>

      {resultado?.ok ? (
        <Logro>
          {resultado.cambiadas === 0
            ? 'Ya estaban todas así: no hubo nada que cambiar.'
            : `${plural(resultado.cambiadas, 'posición cambiada', 'posiciones cambiadas')}${
                resultado.yaEstaban > 0 ? ` · ${resultado.yaEstaban} ya lo estaban` : ''
              }.`}
        </Logro>
      ) : null}
      {resultado && !resultado.ok ? <Aviso>{resultado.error}</Aviso> : null}
    </form>
  )
}
