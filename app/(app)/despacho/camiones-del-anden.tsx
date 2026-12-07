'use client'

import { Icon } from '@/components/ui/icon'
import { BOTON, BOTON_SUAVE } from '@/components/ui/campos'
import { plural } from '@/lib/plural'
import { nombrePosicion } from '@/lib/posiciones'
import { ESTADO } from './estado'
import type { EnDespacho } from './actions'

/**
 * El andén y sus camiones, antes de escanear nada.
 *
 * Es lo primero de la pantalla porque es la pregunta que la bodega contesta primero: en qué
 * andén estoy. De ahí sale todo lo demás, y de ahí sale lo que no se podía hacer antes —pasar
 * de un camión a otro sin terminar el primero, y pasarse a otro andén sin salir de aquí.
 *
 * **Los camiones son del andén, no de quien los abrió.** Lo que uno deja a medias lo sigue el
 * que entra, y la lista se lo dice: con cuántas líneas va, si queda surtido abierto y quién lo
 * está chequeando. Por eso cada renglón dice quién, y por eso no se esconde el camión ajeno.
 *
 * El número en el botón del andén es cuántos camiones tiene abiertos. Un andén vacío también
 * sale: hace falta para irse a uno donde todavía no hay nada.
 */
export function CamionesDelAnden({
  andenes,
  anden,
  camiones,
  abierto,
  pending,
  onAnden,
  onAbrir,
}: {
  andenes: string[]
  /** El andén en el que está esta persona, por su turno. */
  anden: string | null
  /** Todos los camiones abiertos, de todos los andenes: aquí se reparten. */
  camiones: EnDespacho[]
  /** El que esta persona tiene a medias, para marcarlo en la lista. */
  abierto: string | null
  pending: boolean
  onAnden: (anden: string) => void
  onAbrir: (id: string) => void
}) {
  const aqui = camiones.filter((c) => c.anden === anden)
  const cuantos = (donde: string) => camiones.filter((c) => c.anden === donde).length

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <p className="text-sm text-azul/60">¿En qué andén estás?</p>
        {/* El del turno primero y marcado: en una fila de botones iguales el de uno no se
            encuentra de un vistazo. */}
        {/* Tres por fila y el nombre de una pieza: a cuatro, «Andén 7 · 1» partia el nombre
            en dos lineas y el boton parecia roto. */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {[...andenes]
            .sort((a, b) => Number(b === anden) - Number(a === anden))
            .map((donde) => (
              <button
                key={donde}
                type="button"
                disabled={pending || donde === anden}
                onClick={() => onAnden(donde)}
                className={`${donde === anden ? BOTON : BOTON_SUAVE} whitespace-nowrap disabled:opacity-100`}
              >
                {nombrePosicion(donde)}
                {cuantos(donde) > 0 ? (
                  <span
                    className={`rounded-full px-2 py-0.5 text-sm tabular-nums ${
                      donde === anden ? 'bg-white/20' : 'bg-azul-08'
                    }`}
                  >
                    {cuantos(donde)}
                  </span>
                ) : null}
              </button>
            ))}
        </div>
      </div>

      {anden === null ? (
        <p className="text-sm text-azul/60">
          No estás en ningún andén. Escoge uno y te paso —si no has entrado a trabajar, te lo
          va a decir—, o escanea la hoja del camión que tengas en la mano.
        </p>
      ) : aqui.length === 0 ? (
        <p className="text-sm text-azul/60">
          No hay ningún camión abierto en {nombrePosicion(anden)}. Escanea la hoja del que
          acabe de llegar.
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-azul/60">
            {plural(aqui.length, 'camión cargando', 'camiones cargando')} en{' '}
            {nombrePosicion(anden)}
          </p>
          <ul className="flex flex-col divide-y divide-borde">
            {aqui.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => onAbrir(c.id)}
                  className="flex w-full flex-col gap-1 py-3 text-left disabled:opacity-50"
                >
                  <div className="flex items-baseline gap-3">
                    <span className="min-w-0 flex-1">
                      <span className="block tabular-nums">{c.transporte ?? c.code}</span>
                      <span className="block text-sm text-azul/60">
                        {c.cliente ?? 'sin cliente'} · abierto {c.cuando}
                      </span>
                    </span>
                    <span className="shrink-0 rounded-md bg-azul-08 px-2 py-1 text-xs">
                      {c.id === abierto
                        ? 'el tuyo'
                        : (ESTADO[c.estado as keyof typeof ESTADO] ?? c.estado)}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-azul/70">
                    <span>
                      {c.chequeadas} de {plural(c.lineas, 'línea', 'líneas')}
                    </span>
                    {c.pendientes > 0 ? (
                      <span>
                        {plural(c.pendientes, 'tarea de surtido', 'tareas de surtido')} abiertas
                      </span>
                    ) : null}
                    {c.marchamos > 0 ? (
                      <span>{plural(c.marchamos, 'marchamo', 'marchamos')}</span>
                    ) : null}
                    {/* Quién anda metido en esta hoja: si es otro, mejor saberlo antes. */}
                    {c.chequeo ? <span>chequea {c.chequeo}</span> : null}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Los camiones de los otros andenes, en una línea, para no tener que ir probando. */}
      {camiones.some((c) => c.anden !== anden) ? (
        <p className="flex items-start gap-1.5 text-sm text-azul/60">
          <Icon name="info" className="!text-[18px]" />
          <span>
            En otros andenes:{' '}
            {andenes
              .filter((d) => d !== anden && cuantos(d) > 0)
              .map((d) => `${nombrePosicion(d)} (${cuantos(d)})`)
              .join(', ')}
            .
          </span>
        </p>
      ) : null}
    </div>
  )
}
