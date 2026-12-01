import { requirePermission } from '@/lib/auth/session'
import { can } from '@/lib/auth/roles'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { IngresoForm } from './ingreso-form'
import { buscarIngreso, camionesDelAnden } from './actions'

export const metadata = { title: 'Ingreso · WMS Palmerola' }

export default async function IngresoPage() {
  const user = await requirePermission('inventario:mover')

  const supabase = await createSupabaseServerClient()
  const [{ data }, { data: enCurso }] = await Promise.all([
    supabase.from('anden_de_recibo').select('location_id, anden').order('anden'),
    supabase.rpc('ingreso_en_curso'),
  ])

  const docks = (data ?? []).map((d) => ({ id: d.location_id!, code: d.anden! }))

  // El camión a medio descargar se vuelve a abrir aquí, en el servidor: la pantalla ya llega
  // con él puesto y la persona sigue donde lo dejó, sin escanear el pedido otra vez.
  const abierto = enCurso ? await buscarIngreso(enCurso) : null
  const doc = abierto?.ok ? abierto.doc : null

  // La lista es la del andén con el que arranca el desplegable, y se arma igual que él: el del
  // turno, y si no hay, el del camión que se reabrió solo. Quien trabaja en toda la bodega y
  // entra sin camión no tiene ninguno escogido, así que tampoco hay lista: la pantalla la pide
  // al servidor en cuanto escoja.
  const anden = user.anden ?? doc?.anden
  const abiertos = anden ? await camionesDelAnden(anden) : []

  return (
    <main className="flex w-full max-w-md flex-1 flex-col gap-6 p-4 pb-8 md:p-8">
      <h1 className="text-xl">Recibir camión</h1>
      {docks.length > 0 ? (
        <IngresoForm
          docks={docks}
          anden={user.anden}
          abierto={doc}
          abiertos={abiertos}
          deAnden={can(user.roles, 'ingresos:administrar')}
        />
      ) : (
        <p className="text-sm text-azul/60">No hay andenes de descarga configurados.</p>
      )}
    </main>
  )
}
