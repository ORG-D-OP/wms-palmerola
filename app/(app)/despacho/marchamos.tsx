'use client'

import { ScanInput } from '@/components/ui/scan-input'
import { Icon } from '@/components/ui/icon'
import { plural } from '@/lib/plural'
import type { Marchamo } from './actions'

const TOPE = 3

/**
 * Los marchamos del camión: los plastiquitos con número que cierran las puertas.
 *
 * Van entre la hoja chequeada y el botón de cerrar, porque es ahí donde pasa: el chequeador
 * termina de chequear, pone los marchamos y entonces cierra. Puede llevar 1, 2 o 3 —una
 * puerta, dos puertas, o una lateral—, y sin ninguno el camión no sale.
 *
 * **La caja es la misma de siempre**, así que entra con el lector en los que traen código de
 * barras y escrito a mano en los que no, sin que nadie elija nada. Y no se le pone formato: no
 * lo tenemos, y los plastiquitos de distintas compras no se parecen entre sí.
 *
 * El número se puede quitar mientras el camión no haya salido, porque un dígito mal tecleado se
 * arregla; en cuanto sale, queda congelado y ya no lo toca nadie.
 */
export function Marchamos({
  marchamos,
  editable,
  pending,
  onPoner,
  onQuitar,
}: {
  marchamos: Marchamo[]
  /** El camión está abierto y esta persona es la que chequea su andén. */
  editable: boolean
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
          onScan={onPoner}
        />
      ) : null}

      {marchamos.length === 0 ? (
        <p className="text-sm text-azul/60">
          {editable
            ? 'El camión no se cierra sin marchamos. Anótalos antes de cerrar las puertas.'
            : 'Sin marchamos todavía.'}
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
