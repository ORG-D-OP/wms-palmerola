import { requirePermission } from '@/lib/auth/session'
import { can } from '@/lib/auth/roles'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { DespachoForm } from './despacho-form'
import { recargarDespacho } from './actions'

export const metadata = { title: 'Despacho · WMS Palmerola' }

/**
 * La hoja de despacho, hermana de la de ingreso, y la ve la misma gente: quien está en el
 * andén escanea el tabulado y va sacando. Lo que no es de todos es **el chequeo**: marcar
 * una línea, corregir la cantidad y cerrar el camión lo hace quien tiene la hoja en la mano
 * y compara, el chequeador. Los demás ven la hoja para saber qué cargar.
 */
export default async function DespachoPage() {
  const user = await requirePermission('inventario:mover')

  /*
    Aquí no se lista ningún camión, y es a propósito.

    Lo que SAP manda es el índice de todo lo que no ha salido —pasan de seiscientos— y no una
    cola de trabajo: de esos camiones la bodega no sabe ni cuál llega hoy ni a qué andén. Lo
    que dice cuál es es la hoja física que trae el transportista, con el número de transporte
    en el código de barras. Así que la pantalla empieza por el escaneo y nada más.

    La lista de andenes sí viene de aquí, para que la pantalla pueda preguntar en qué andén
    está el camión sin otra vuelta al servidor: el Excel no lo trae, y lo sabe quien lo está
    viendo.
  */
  const supabase = await createSupabaseServerClient()
  const [{ data: andenes }, { data: enCurso }] = await Promise.all([
    supabase.from('anden_de_carga').select('anden').order('anden'),
    supabase.rpc('despacho_en_curso'),
  ])

  // El camión que se está cargando en su andén vuelve puesto: nadie tiene que buscar la hoja
  // otra vez por haber salido un momento de la pantalla.
  const abierto = enCurso ? await recargarDespacho(enCurso) : null

  return (
    <main className="flex w-full max-w-md flex-1 flex-col gap-6 p-4 pb-8 md:p-8">
      <h1 className="text-xl">Despachar camión</h1>
      <DespachoForm
        deAnden={can(user.roles, 'despachos:administrar')}
        abierto={abierto?.ok ? abierto.camion : null}
        anden={user.anden}
        andenes={(andenes ?? []).map((a) => a.anden).filter((a): a is string => a !== null)}
      />
    </main>
  )
}
