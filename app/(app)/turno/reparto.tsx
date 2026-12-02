'use client'

import { useState, useTransition } from 'react'
import { ROLE_LABELS, type UserRole } from '@/lib/auth/roles'
import { Aviso, Logro } from '@/components/ui/feedback'
import { BOTON_SUAVE, CAMPO } from '@/components/ui/campos'
import { asignarAnden, devolverTarea } from './actions'
import { plural } from '@/lib/plural'

export type Persona = {
  id: string
  nombre: string
  rol: UserRole
  /** El nombre del tipo de montacargas, o null a pie. */
  equipo: string | null
  disponible: boolean
  motivo: string | null
  anden: string | null
}

export type Carga = {
  anden: string
  libres: number
  asignadas: number
  enCurso: number
  personas: number
}

export type EnMano = {
  taskId: string
  quien: string
  sku: string | null
  producto: string | null
  matricula: string | null
  lugar: string | null
  vueltas: number
  empezada: boolean
}

/**
 * El reparto del jefe de bodega.
 *
 * No es un horario ni una planilla: es dónde está parada cada persona ahora mismo, y se
 * cambia a media mañana sin pedirle permiso a nadie. Para decidirlo no sirve saber que hay
 * 40 tareas abiertas en la bodega; sirve ver que 31 están en el andén 6 y que ahí hay una
 * sola persona. Por eso cada andén dice su carga, y cada opción del selector también.
 *
 * Y por eso cada quien dice con qué máquina anda: el de piso sólo hace tareas de piso y el de
 * rack sólo de rack, así que mandar al de piso a un andén donde lo que queda es todo de rack
 * es dejarlo sin trabajo sin que se vea por qué.
 *
 * Las tareas son del andén, no de la persona: al mover a alguien, lo que tenía asignado y no
 * había empezado vuelve a la cola de su andén para que se lo lleve quien quede ahí. Y a quien
 * anda con un pallet en las uñas **no se le mueve**: está físicamente en el andén viejo, así
 * que el cambio se niega hasta que termine. Desde la 0120 la gente también se mueve sola, con
 * las mismas dos reglas; esto queda para colocarla.
 */
export function Reparto({
  gente,
  carga,
  enMano,
}: {
  gente: Persona[]
  carga: Carga[]
  enMano: EnMano[]
}) {
  const [aviso, setAviso] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, empezar] = useTransition()

  const porAnden = new Map(carga.map((c) => [c.anden, c]))
  const conTrabajo = carga
    .filter((c) => c.libres + c.asignadas + c.enCurso > 0)
    .sort((a, b) => b.libres - a.libres)

  const mover = (persona: Persona, anden: string) => {
    setAviso(null)
    setError(null)
    empezar(async () => {
      const res = await asignarAnden(persona.id, anden)
      if (!res.ok) return setError(res.error)

      const nombre = persona.nombre.split(' ')[0]
      const donde = res.anden ?? 'toda la bodega'
      const partes = [`${nombre} pasa a ${donde}.`]
      if (res.liberadas > 0) {
        partes.push(
          `Soltó ${plural(res.liberadas, 'tarea', 'tareas')} que no había empezado y ` +
            `${res.liberadas === 1 ? 'vuelve' : 'vuelven'} a la cola del andén que deja.`,
        )
      }
      setAviso(partes.join(' '))
    })
  }

  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-lg">Quién está y dónde</h2>
        <p className="text-sm text-azul/60">
          El andén filtra las tareas de guardar y surtir. Muévelos donde se esté acumulando.
        </p>
      </div>

      {conTrabajo.length > 0 ? (
        <ul className="flex flex-col divide-y divide-borde rounded-2xl border border-borde px-3">
          {conTrabajo.map((c) => (
            <li key={c.anden} className="flex items-baseline gap-3 py-2.5 text-sm">
              <span className="w-24 shrink-0 tabular-nums">{c.anden}</span>
              <span className="min-w-0 flex-1 text-azul/60">
                {c.personas === 0
                  ? 'sin nadie'
                  : c.personas === 1
                    ? '1 persona'
                    : `${c.personas} personas`}
              </span>
              <span className="shrink-0 tabular-nums">
                {c.libres > 0 ? `${c.libres} sin tomar` : 'al día'}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-azul/60">Ningún andén tiene trabajo pendiente ahora.</p>
      )}

      {aviso ? <Logro>{aviso}</Logro> : null}
      {error ? <Aviso>{error}</Aviso> : null}

      {gente.length === 0 ? (
        <p className="text-azul/60">Nadie ha entrado a trabajo todavía.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-borde">
          {gente.map((p) => (
            /**
             * El nombre arriba y el andén debajo, a lo ancho, en cualquier pantalla. De lado
             * no caben: esta columna mide 384 px hasta en una pantalla de 1280, así que al
             * nombre le quedaban 116 y «Jose Manuel Romero Martinez» pide 230. Antes ni eso,
             * porque el `w-full` de `CAMPO` le ganaba al `w-44` del selector y la caja se
             * quedaba con la fila entera, con el nombre detrás.
             */
            <li key={p.id} className="flex flex-col gap-2 py-3">
              <span>
                <span className="block truncate">{p.nombre}</span>
                <span className="block text-sm text-azul/60">
                  {ROLE_LABELS[p.rol]}
                  {p.equipo ? ` · ${p.equipo}` : ''}
                  {p.disponible ? '' : ` · no disponible${p.motivo ? `: ${p.motivo}` : ''}`}
                </span>
              </span>
              <select
                value={p.anden ?? ''}
                disabled={pending}
                onChange={(e) => mover(p, e.target.value)}
                aria-label={`Andén de ${p.nombre}`}
                className={`${CAMPO} disabled:opacity-50`}
              >
                <option value="">Toda la bodega</option>
                {carga.map((c) => (
                  <option key={c.anden} value={c.anden}>
                    {c.anden}
                    {(porAnden.get(c.anden)?.libres ?? 0) > 0
                      ? ` · ${porAnden.get(c.anden)?.libres} sin tomar`
                      : ''}
                  </option>
                ))}
              </select>
            </li>
          ))}
        </ul>
      )}

      <EnCurso tareas={enMano} />
    </section>
  )
}

/**
 * Lo que anda empezado, y la salida cuando se traba.
 *
 * Una tarea en curso ancla a la persona a su andén: no se le puede mover hasta que la
 * termine, y eso es lo correcto mientras pueda terminarla. Cuando no puede —el pallet no está
 * donde dice, o escaneó el que no era— el jefe la devuelve a la cola de su andén diciendo por
 * qué, y se la lleva el siguiente que pida trabajo ahí.
 *
 * No la cancela: la tarea sigue viva, con su pallet, su destino y su hueco apartado. Lo único
 * que se deshace es de quién es.
 */
function EnCurso({ tareas }: { tareas: EnMano[] }) {
  const [abierta, setAbierta] = useState<string | null>(null)
  const [razon, setRazon] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, empezar] = useTransition()

  if (tareas.length === 0) return null

  const devolver = (taskId: string) => {
    setError(null)
    empezar(async () => {
      const res = await devolverTarea({ taskId, razon })
      if (!res.ok) return setError(res.error)
      setAbierta(null)
      setRazon('')
    })
  }

  return (
    <div className="flex flex-col gap-2 border-t border-borde pt-4">
      <div>
        <h3 className="text-lg">Lo que llevan en la mano</h3>
        <p className="text-sm text-azul/60">
          Mientras traigan algo en la mano no se les puede mover de andén. Si no lo pueden
          terminar, devuélvelo a la cola.
        </p>
      </div>

      <ul className="flex flex-col divide-y divide-borde">
        {tareas.map((t) => (
          <li key={t.taskId} className="flex flex-col gap-2 py-3">
            <div className="flex items-baseline gap-3">
              <span className="min-w-0 flex-1">
                <span className="block truncate">{t.quien}</span>
                <span className="block text-sm text-azul/60">
                  {t.producto ?? t.sku ?? 'sin producto'}
                  {t.matricula ? ` · ${t.matricula}` : ''}
                  {t.lugar ? ` · ${t.lugar}` : ''}
                  {t.empezada ? '' : ' · tomada, sin empezar'}
                  {t.vueltas > 0
                    ? ` · ya volvió ${plural(t.vueltas, 'vez', 'veces')}`
                    : ''}
                </span>
              </span>
              {abierta === t.taskId ? null : (
                <button
                  type="button"
                  onClick={() => {
                    setAbierta(t.taskId)
                    setRazon('')
                    setError(null)
                  }}
                  className="shrink-0 text-sm text-azul/60 underline underline-offset-4"
                >
                  Devolver a la cola
                </button>
              )}
            </div>

            {abierta === t.taskId ? (
              <div className="flex flex-col gap-2">
                <input
                  className={CAMPO}
                  value={razon}
                  onChange={(e) => setRazon(e.target.value)}
                  placeholder="Por qué vuelve a la cola"
                  aria-label={`Por qué vuelve a la cola la tarea de ${t.quien}`}
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => devolver(t.taskId)}
                    className={BOTON_SUAVE}
                  >
                    Devolverla
                  </button>
                  <button
                    type="button"
                    onClick={() => setAbierta(null)}
                    className="text-sm text-azul/60 underline underline-offset-4"
                  >
                    Mejor no
                  </button>
                </div>
              </div>
            ) : null}
          </li>
        ))}
      </ul>

      {error ? <Aviso>{error}</Aviso> : null}
    </div>
  )
}
