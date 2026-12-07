import { requirePermission } from '@/lib/auth/session'
import { can } from '@/lib/auth/roles'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { DespachoForm } from './despacho-form'
import { camionesEnDespacho } from './actions'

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
    La pantalla empieza por el andén y por los camiones que hay en él.

    Aquí siguen sin listarse los camiones de SAP, y eso no ha cambiado: lo que SAP manda es el
    índice de todo lo que no ha salido —pasan de seiscientos—, de los que la bodega no sabe ni
    cuál llega hoy ni a qué andén, y eso no es trabajo de nadie. Lo que dice cuál es es la hoja
    física del transportista, y para eso está el escaneo.

    Lo que sí se lista son **los camiones abiertos**, que son dos o tres: los que están
    cargando en un andén ahora mismo. Sin esa lista no se podía pasar de un camión al otro
    —`despacho_en_curso()` devuelve uno solo— ni pasarse de andén sin salir de la pantalla, y
    para llegar al segundo camión había que saberse su número de transporte de memoria.
  */
  const supabase = await createSupabaseServerClient()
  const [{ data: andenes }, { data: enCurso }, abiertos] = await Promise.all([
    supabase.from('anden_de_carga').select('anden').order('anden'),
    supabase.rpc('despacho_en_curso'),
    camionesEnDespacho(),
  ])

  return (
    <main className="flex w-full max-w-md flex-1 flex-col gap-6 p-4 pb-8 md:p-8">
      <h1 className="text-xl">Despachar camión</h1>
      <DespachoForm
        deAnden={can(user.roles, 'despachos:administrar')}
        enCurso={enCurso ?? null}
        abiertos={abiertos.camiones}
        falloLista={abiertos.error}
        anden={user.anden}
        andenes={(andenes ?? []).map((a) => a.anden).filter((a): a is string => a !== null)}
      />
    </main>
  )
}
