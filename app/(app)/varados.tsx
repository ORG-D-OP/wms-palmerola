import Link from 'next/link'
import { Icon } from '@/components/ui/icon'
import { fecha } from '@/lib/fechas'
import { frenteOFondo, nombrePosicion } from '@/lib/posiciones'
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
    <section className="flex flex-col gap-2 md:mx-8 md:mt-6 md:rounded-2xl md:border md:border-borde md:p-5">
      <h2 className="flex items-center gap-2 text-lg">
        <Icon name="pallet" className="!text-[20px] text-celeste" />
        Pallets sin guardar
      </h2>
      {/*
        En celeste y no en rojo: no es un error del sistema, es trabajo pendiente. El rojo está
        autorizado sólo para errores.
      */}
      {/*
        Con la salida escrita. El panel enseñaba el pallet y nada más, y la forma de sacarlo
        —Reordenar— no estaba dicha en ninguna parte: había que saberla. Un pallet se quedó
        tres días en el andén 9 por eso.
      */}
      <p className="rounded-xl bg-celeste/15 p-3 text-sm">
        {plural(varados.length, 'pallet se quedó', 'pallets se quedaron')} en un andén. Lo que
        está ahí no lo cuenta el surtido ni la ocupación: hay que llevarlo a un hueco desde{' '}
        <Link href="/reordenar" className="underline underline-offset-4">
          Reordenar
        </Link>
        .
      </p>

      {/* En una línea y envolviendo, como la lista del cuadro del mapa: ahora el panel va a lo
          ancho de la página y cuatro renglones por pallet dejarían medio metro de blanco. */}
      <ul className="flex flex-col divide-y divide-borde">
        {varados.map((v) => (
          <li
            key={`${v.matricula}-${v.lote ?? ''}`}
            className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2.5 text-sm"
          >
            <span className="font-mono">{v.matricula}</span>
            <span>{nombrePosicion(v.donde)}</span>
            {frenteOFondo(v.donde) ? (
              <span className="text-azul/60">{frenteOFondo(v.donde)}</span>
            ) : null}
            <span className="text-azul/70">
              {v.sku} · {v.producto}
            </span>
            <span className="text-azul/60">
              {plural(v.unidades, 'unidad', 'unidades')}
              {v.lote ? ` · lote ${v.lote}` : ''}
              {v.vence ? ` · vence ${fecha(v.vence)}` : ''}
            </span>
            {/*
              Entrecomillada y con el «escribieron» delante. Sin eso, una razón de hace tres
              días se lee como el estado de hoy: «No hay hueco de su grupo» parecía un
              diagnóstico del sistema cuando había 740 huecos libres de ese grupo.
            */}
            {v.razon ? (
              <span className="text-azul/60">
                Escribieron: «{v.razon}»{v.desde ? ` · ${fecha(v.desde)}` : ''}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  )
}
