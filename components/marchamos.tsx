'use client'

import { useState } from 'react'
import { ScanInput } from '@/components/ui/scan-input'
import { Icon } from '@/components/ui/icon'
import { BOTON_SUAVE, CAMPO_SIN_ANCHO } from '@/components/ui/campos'
import { plural } from '@/lib/plural'

/** Un marchamo puesto: el plastiquito con su número, quién lo puso, a qué hora y quién lo corrigió. */
export type Marchamo = { codigo: string; puso: string; cuando: string; corrigio: string }

const TOPE = 3
const DIGITOS = 6

/**
 * Los marchamos del camión: los plastiquitos con número que cierran las puertas.
 *
 * El mismo bloque en las dos pantallas, porque es el mismo plastiquito, pero no la misma
 * regla. **En despacho lo pone la bodega y sin él el camión no sale**: va entre la hoja
 * chequeada y el botón de cerrar, que es donde pasa. **En ingreso ya viene puesto** —lo puso
 * quien cargó— y lo único que la bodega hace es leerlo antes de romperlo, así que ahí está
 * desde el principio y el camión se cierra con o sin él. Eso lo dice `obligatorio`.
 *
 * Puede llevar 1, 2 o 3: una puerta, dos puertas, o una lateral.
 *
 * Hay dos formatos y los dos salen en ingreso y en despacho: la tira blanca «CD COMAYAGUA»,
 * que se teclea, y el perno verde «Dinant CD CMY», que se escanea. **Los dos llevan seis
 * números**, el verde con ceros delante (000441), así que eso es lo que se pide: seis dígitos
 * exactos. El sistema no rellena los ceros que falten —rellenar daría por bueno un número
 * corto teclelado por error—, así que si el plastiquito dice 000441 se escriben los tres ceros.
 *
 * **La caja es la misma de siempre**, así que entra con el lector en los que traen código de
 * barras y escrito a mano en los que no, sin que nadie elija nada. Lo que cambia es que ahora
 * sube el teclado numérico y no deja teclear ni letras ni una séptima cifra: antes entraba
 * cualquier cosa de hasta 40 caracteres, y un escaneo que se iba a este campo quedaba de
 * marchamo.
 *
 * Y **se cierra a mano**. Con tres puestos la caja se iba sola, pero un camión de dos —o de
 * uno, o de ninguno— la dejaba abierta el resto de la descarga: el dedo queda dentro de ese
 * campo, así que el siguiente escaneo, que era la etiqueta de un pallet, caía aquí recortado
 * a seis dígitos. Por eso el botón de terminar: quita la caja de en medio y el lector vuelve
 * a donde tiene que estar. No cierra nada en la base —lo que hay anotado es lo que hay—, y
 * si falta uno se vuelve a abrir.
 *
 * Y ninguna de esas reglas ve el error de 105908 por 105907, que son seis dígitos y están mal.
 * Para eso **el número se edita en su renglón** mientras el camión no se haya ido: así no
 * cambia de puerta —el orden de la lista es el de las puertas— y queda escrito quién lo
 * corrigió. Quitarlo sigue estando, que es lo que hace falta cuando el plastiquito que sobra
 * es el renglón entero.
 */
export function Marchamos({
  marchamos,
  editable,
  obligatorio,
  pending,
  onPoner,
  onCambiar,
  onQuitar,
}: {
  marchamos: Marchamo[]
  /** El camión está abierto y esta persona es la que chequea su andén. */
  editable: boolean
  /** Si sin marchamo el camión no se cierra. Cierto en despacho, falso en ingreso. */
  obligatorio: boolean
  pending: boolean
  onPoner: (codigo: string) => void
  onCambiar: (viejo: string, nuevo: string) => void
  onQuitar: (codigo: string) => void
}) {
  const lleno = marchamos.length >= TOPE
  /** Cuál se está corrigiendo, si alguno. */
  const [editando, setEditando] = useState<string | null>(null)
  /** Él dijo que ya no viene ninguno más, con menos de los tres que caben. */
  const [terminado, setTerminado] = useState(false)
  // Sin ninguno anotado el camión no sale, así que en despacho no hay nada que terminar.
  const puedeTerminar = editable && !lleno && (marchamos.length > 0 || !obligatorio)
  const pidiendo = editable && !lleno && !terminado

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-borde p-4">
      <div className="flex items-baseline justify-between gap-3">
        <span>Marchamos</span>
        <span className="shrink-0 text-sm text-azul/60">
          {marchamos.length === 0 ? `hasta ${TOPE}` : `${marchamos.length} de ${TOPE}`}
        </span>
      </div>

      {pidiendo ? (
        <>
          <ScanInput
            label="Escanea o escribe el número del marchamo"
            disabled={pending}
            digitos={DIGITOS}
            onScan={onPoner}
          />
          {puedeTerminar ? (
            <button
              type="button"
              disabled={pending}
              onClick={() => setTerminado(true)}
              className={BOTON_SUAVE}
            >
              {marchamos.length === 0
                ? 'El camión no trae marchamos'
                : marchamos.length === 1
                  ? 'Ya está: es el único marchamo'
                  : `Ya están todos: son ${marchamos.length} marchamos`}
            </button>
          ) : null}
        </>
      ) : null}

      {editable && !lleno && terminado ? (
        <button
          type="button"
          disabled={pending}
          onClick={() => setTerminado(false)}
          className={BOTON_SUAVE}
        >
          Falta anotar otro
        </button>
      ) : null}

      {marchamos.length === 0 ? (
        <p className="text-sm text-azul/60">
          {!editable
            ? 'Sin marchamos todavía.'
            : terminado
              ? 'El camión no trae marchamos.'
              : obligatorio
                ? 'El camión no se cierra sin marchamos. Anótalos antes de cerrar las puertas.'
                : 'Si el camión trae marchamos, anótalos antes de romperlos. Si no trae, no pasa nada.'}
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-borde">
          {marchamos.map((m) =>
            editando === m.codigo ? (
              <li key={m.codigo} className="py-2">
                <Correccion
                  codigo={m.codigo}
                  pending={pending}
                  onGuardar={(nuevo) => {
                    setEditando(null)
                    if (nuevo !== m.codigo) onCambiar(m.codigo, nuevo)
                  }}
                  onDejarlo={() => setEditando(null)}
                />
              </li>
            ) : (
              <li key={m.codigo} className="flex items-baseline gap-2 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block tabular-nums">{m.codigo}</span>
                  <span className="block text-sm text-azul/60">
                    {[m.puso, m.cuando, m.corrigio && `corrigió ${m.corrigio}`]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
                {editable ? (
                  <>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => setEditando(m.codigo)}
                      aria-label={`Corregir el marchamo ${m.codigo}`}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-azul-08 text-azul hover:bg-azul-15 disabled:opacity-50"
                    >
                      <Icon name="edit" className="!text-[18px]" />
                    </button>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => {
                        setTerminado(false)
                        onQuitar(m.codigo)
                      }}
                      aria-label={`Quitar el marchamo ${m.codigo}`}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-azul-08 text-azul hover:bg-azul-15 disabled:opacity-50"
                    >
                      <Icon name="close" className="!text-[18px]" />
                    </button>
                  </>
                ) : null}
              </li>
            ),
          )}
        </ul>
      )}

      {editable && lleno ? (
        <p className="text-sm text-azul/60">
          Ya lleva {plural(TOPE, 'marchamo', 'marchamos')}. Si alguno está mal, corrígelo ahí
          mismo o quítalo.
        </p>
      ) : null}
    </div>
  )
}

/**
 * El renglón mientras se corrige: el número tal como está, para cambiarle el dígito que
 * sobra.
 *
 * Es un campo de teclado y no de escaneo a propósito. Lo que se arregla aquí es un dígito mal
 * puesto, y el que quiera volver a leer el plastiquito con el lector lo tiene más corto
 * quitando el renglón y escaneándolo otra vez; un campo que ya trae texto y además escucha al
 * lector acabaría con los dos números pegados.
 */
function Correccion({
  codigo,
  pending,
  onGuardar,
  onDejarlo,
}: {
  codigo: string
  pending: boolean
  onGuardar: (nuevo: string) => void
  onDejarlo: () => void
}) {
  const [valor, setValor] = useState(codigo)
  const completo = valor.length === DIGITOS

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (completo) onGuardar(valor)
      }}
      className="flex items-center gap-2"
    >
      <input
        autoFocus
        value={valor}
        onChange={(e) => setValor(e.target.value.replace(/\D/g, '').slice(0, DIGITOS))}
        inputMode="numeric"
        maxLength={DIGITOS}
        disabled={pending}
        aria-label={`Número del marchamo, ahora ${codigo}`}
        className={`${CAMPO_SIN_ANCHO} min-w-0 flex-1 tabular-nums`}
      />
      <button
        type="submit"
        disabled={pending || !completo}
        aria-label="Guardar el número corregido"
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-azul text-white hover:opacity-90 disabled:opacity-50"
      >
        <Icon name="check" className="!text-[18px]" />
      </button>
      <button
        type="button"
        onClick={onDejarlo}
        aria-label="Dejarlo como estaba"
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-azul-08 text-azul hover:bg-azul-15"
      >
        <Icon name="close" className="!text-[18px]" />
      </button>
    </form>
  )
}
