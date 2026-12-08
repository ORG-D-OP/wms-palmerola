'use client'

import { ScanInput } from '@/components/ui/scan-input'
import { Icon } from '@/components/ui/icon'
import { plural } from '@/lib/plural'
/** Un marchamo puesto: el plastiquito con su número, quién lo puso y a qué hora. */
export type Marchamo = { codigo: string; puso: string; cuando: string }

const TOPE = 3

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
 * números**, el verde con ceros delante (000441), así que eso es lo que se exige: seis
 * dígitos, nada más. Teclear 441 anota 000441, que es el mismo plastiquito.
 *
 * **La caja es la misma de siempre**, así que entra con el lector en los que traen código de
 * barras y escrito a mano en los que no, sin que nadie elija nada. Lo único que cambia es que
 * ahora sube el teclado numérico y no deja teclear una séptima cifra: antes entraba cualquier
 * cosa de hasta 40 caracteres, y un escaneo que se iba a este campo quedaba de marchamo.
 *
 * El número se puede quitar mientras el camión no haya salido, porque un dígito mal tecleado se
 * arregla; en cuanto sale, queda congelado y ya no lo toca nadie.
 */
export function Marchamos({
  marchamos,
  editable,
  obligatorio,
  pending,
  onPoner,
  onQuitar,
}: {
  marchamos: Marchamo[]
  /** El camión está abierto y esta persona es la que chequea su andén. */
  editable: boolean
  /** Si sin marchamo el camión no se cierra. Cierto en despacho, falso en ingreso. */
  obligatorio: boolean
  pending: boolean
  onPoner: (codigo: string) => void
  onQuitar: (codigo: string) => void
}) {
  const lleno = marchamos.length >= TOPE

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-borde p-4">
      <div className="flex items-baseline justify-between gap-3">
        <span>Marchamos</span>
        <span className="shrink-0 text-sm text-azul/60">
          {marchamos.length === 0 ? `hasta ${TOPE}` : `${marchamos.length} de ${TOPE}`}
        </span>
      </div>

      {editable && !lleno ? (
        <ScanInput
          label="Escanea o escribe el número del marchamo"
          disabled={pending}
          digitos={6}
          onScan={onPoner}
        />
      ) : null}

      {marchamos.length === 0 ? (
        <p className="text-sm text-azul/60">
          {!editable
            ? 'Sin marchamos todavía.'
            : obligatorio
              ? 'El camión no se cierra sin marchamos. Anótalos antes de cerrar las puertas.'
              : 'Si el camión trae marchamos, anótalos antes de romperlos. Si no trae, no pasa nada.'}
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-borde">
          {marchamos.map((m) => (
            <li key={m.codigo} className="flex items-baseline gap-3 py-2">
              <span className="min-w-0 flex-1">
                <span className="block tabular-nums">{m.codigo}</span>
                <span className="block text-sm text-azul/60">
                  {[m.puso, m.cuando].filter(Boolean).join(' · ')}
                </span>
              </span>
              {editable ? (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => onQuitar(m.codigo)}
                  aria-label={`Quitar el marchamo ${m.codigo}`}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-azul-08 text-azul hover:bg-azul-15 disabled:opacity-50"
                >
                  <Icon name="close" className="!text-[18px]" />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {editable && lleno ? (
        <p className="text-sm text-azul/60">
          Ya lleva {plural(TOPE, 'marchamo', 'marchamos')}. Si alguno está mal tecleado, quítalo
          y vuelve a ponerlo.
        </p>
      ) : null}
    </div>
  )
}
