import { requirePermission } from '@/lib/auth/session'
import { can } from '@/lib/auth/roles'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { plural } from '@/lib/plural'
import { Recibir } from './recibir'
import { LaJaula } from './la-jaula'

export const metadata = { title: 'Devoluciones · WMS Palmerola' }

/**
 * Lo que vuelve de ruta.
 *
 * Son dos oficios en una pantalla porque son dos momentos del mismo producto: el chequeador
 * lo recibe en el andén de devoluciones, y el jefe —cuando puede— lo mira y decide si vuelve
 * a venderse. Entre los dos el producto está en la jaula, contado y a la vista: eso es lo que
 * no existía, y por eso un camión que volvía con producto no dejaba rastro de inventario.
 *
 * Recibirlo no levanta tarea de guardar a propósito: nadie sabe todavía a dónde va eso.
 */
export default async function DevolucionesPage() {
  const user = await requirePermission('devoluciones:registrar')

  const supabase = await createSupabaseServerClient()
  const [{ data: jaula }, { data: motivos }, { data: enLaJaula }] = await Promise.all([
    supabase.rpc('jaula_de_devoluciones'),
    supabase
      .from('motivo_de_devolucion')
      .select('code, name, destino')
      .eq('is_active', true)
      .order('sort_order'),
    supabase
      .from('en_la_jaula')
      .select(
        'id, dias, sku, producto, qty_base, por_caja, lot, expiry_date, nota, motivo, destino, registrada_por, lleva_mucho, queda, ya_salio, camion, origen_adivinado',
      )
      .order('registrada_at'),
  ])

  const puedeResolver = can(user.roles, 'devoluciones:resolver')

  if (!jaula) {
    return (
      <main className="flex w-full max-w-md flex-1 flex-col gap-6 p-4 pb-8 md:p-8">
        <h1 className="text-xl">Devoluciones</h1>
        <div className="flex flex-col gap-3 rounded-2xl bg-azul-08 p-4">
          <p>Todavía no hay ningún andén con el oficio de devoluciones.</p>
          <p className="text-sm text-azul/70">
            Lo que vuelve de ruta se queda en un andén aparte, en la jaula, hasta que alguien lo
            mire. Mientras no haya uno marcado no hay a dónde recibirlo.
          </p>
        </div>
      </main>
    )
  }

  const filas = (enLaJaula ?? []).map((f) => ({
    id: f.id ?? '',
    dias: Number(f.dias ?? 0),
    sku: f.sku ?? '',
    producto: f.producto ?? '',
    cantidad: Number(f.qty_base ?? 0),
    porCaja: Number(f.por_caja ?? 1),
    lote: f.lot,
    vence: f.expiry_date,
    nota: f.nota,
    motivo: f.motivo ?? '',
    destino: f.destino ?? '',
    registradaPor: f.registrada_por,
    llevaMucho: f.lleva_mucho ?? false,
    queda: Number(f.queda ?? 0),
    yaSalio: Number(f.ya_salio ?? 0),
    camion: f.camion ?? '',
    origenAdivinado: f.origen_adivinado ?? false,
  }))

  /*
    El aviso de los días va aquí, en la línea que ya cuenta las devoluciones, porque es la
    única que se ve sin bajar la pantalla: lo que hace falta es que alguien se dé cuenta de
    que hay algo envejeciendo, y para eso el número tiene que estar donde ya se mira. En cada
    tarjeta no se añade nada nuevo: los días ya estaban ahí y lo que cambia es que las que
    llevan mucho lo dicen fuerte, para que bajando la lista se vea cuáles son.
  */
  const viejas = filas.filter((f) => f.llevaMucho)
  const masVieja = filas.reduce((max, f) => Math.max(max, f.dias), 0)

  return (
    <main className="flex w-full max-w-md flex-1 flex-col gap-6 p-4 pb-8 md:p-8">
      <div>
        <h1 className="text-xl">Devoluciones</h1>
        <p className="text-sm text-azul/60">
          Lo que vuelve del camión entra a {jaula.code} y espera ahí a que alguien lo mire.
        </p>
      </div>

      <Recibir
        motivos={(motivos ?? []).map((m) => ({
          code: m.code,
          name: m.name,
          destino: m.destino,
        }))}
        jaula={jaula.code ?? ''}
      />

      <section className="flex flex-col gap-2">
        <h2 className="flex flex-wrap items-baseline gap-x-2 text-sm text-azul/60">
          <span>
            {filas.length > 0
              ? `En la jaula · ${plural(filas.length, 'devolución', 'devoluciones')}`
              : 'En la jaula'}
          </span>
          {viejas.length > 0 ? (
            <span className="font-medium text-azul">
              {viejas.length === 1
                ? `una lleva ${plural(masVieja, 'día', 'días')} esperando`
                : `${viejas.length} llevan esperando, la más vieja ${plural(masVieja, 'día', 'días')}`}
            </span>
          ) : null}
        </h2>
        <LaJaula filas={filas} puedeResolver={puedeResolver} />
      </section>
    </main>
  )
}
