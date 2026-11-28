import { Icon } from '@/components/ui/icon'
import { fecha } from '@/lib/fechas'
import { nombrePosicion } from '@/lib/posiciones'
import { plural } from '@/lib/plural'

export type Varado = {
  matricula: string
  sku: string
  producto: string
  lote: string | null
  vence: string | null
  donde: string
  unidades: number
  razon: string | null
  desde: string | null
}

/**
 * Los pallets que se quedaron en un andén porque no había hueco.
 *
 * Es la única pantalla donde salen. Lo que está en un andén no lo cuenta el surtido ni la
 * ocupación —así se decidió en la 0119, y está bien: un andén es de paso—, así que un pallet
 * que el jefe dejó ahí no aparece en ninguna lista de pendientes. Existe, tiene saldo, y sólo
 * lo encuentra quien tropieza con él.
 *
 * Se enseña con el motivo que escribió al cerrarlo, porque es lo que decide qué hacer: «no hay
 * hueco en seco» se resuelve cuando se libere uno, y «el pallet llegó roto» no se resuelve
 * guardándolo.
 */
export function Varados({ varados }: { varados: Varado[] }) {
  if (varados.length === 0) return null

  return (
    <section className="flex flex-col gap-2 xl:col-start-1 xl:row-start-4 xl:rounded-2xl xl:border xl:border-borde xl:p-5">
      <h2 className="flex items-center gap-2 text-lg">
        <Icon name="pallet" className="!text-[20px] text-celeste" />
        Pallets sin guardar
      </h2>
      {/*
        En celeste y no en rojo: no es un error del sistema, es trabajo pendiente. El rojo está
        autorizado sólo para errores.
      */}
      <p className="rounded-xl bg-celeste/15 p-3 text-sm">
        {plural(varados.length, 'pallet se quedó', 'pallets se quedaron')} en un andén. Lo que
        está ahí no lo cuenta el surtido ni la ocupación: hay que llevarlo a un hueco.
      </p>

      <ul className="flex flex-col divide-y divide-borde">
        {varados.map((v) => (
          <li key={`${v.matricula}-${v.lote ?? ''}`} className="flex flex-col gap-0.5 py-3">
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate font-mono text-sm">{v.matricula}</span>
              <span className="shrink-0 text-sm tabular-nums text-azul/70">
                {nombrePosicion(v.donde)}
              </span>
            </div>
            <span className="text-sm text-azul/70">
              {v.sku} · {v.producto}
            </span>
            <span className="text-xs text-azul/50">
              {v.unidades.toLocaleString('es-HN')} unidades
              {v.lote ? ` · lote ${v.lote}` : ''}
              {v.vence ? ` · vence ${fecha(v.vence)}` : ''}
            </span>
            {v.razon ? (
              <span className="text-xs text-azul/60">
                {v.razon}
                {v.desde ? ` · ${fecha(v.desde)}` : ''}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  )
}
