import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/database.types'

type Supabase = SupabaseClient<Database>

type Tipo = Database['public']['Enums']['task_type']

/**
 * Por qué no le cayó nada.
 *
 * Las pantallas de trabajo decían «No hay nada que surtir ahora» siempre que la cola no
 * soltaba nada, y casi nunca era verdad: había de sobra, pero en un nivel que ese equipo no
 * alcanza, del otro lado de la operación, o en otro andén. La persona se quedaba parada
 * creyendo que la bodega estaba al día, y el jefe sin saber que tenía a alguien de brazos
 * cruzados con trabajo en la lista.
 *
 * `task_queue` ya dice de cada tarea pendiente si está al alcance y si es del flujo de quien
 * mira, así que la respuesta se puede dar sin inventarla.
 */
export async function porQueNoHayNada(
  supabase: Supabase,
  tipo: Tipo,
  oficio: string,
): Promise<string> {
  const { data } = await supabase
    .from('task_queue')
    .select(
      'al_alcance, de_mi_flujo, de_mi_equipo, de_mi_oficio, full_pallet, en_mi_anden, devuelta_por_mi',
    )
    .eq('type', tipo)

  const cola = data ?? []
  if (cola.length === 0) return `No hay nada que ${oficio} ahora.`

  const delFlujo = cola.filter((t) => t.de_mi_flujo)
  if (delFlujo.length === 0) {
    return `Lo que queda por ${oficio} es del otro lado de la operación. Si te toca, cámbiate de lado al entrar a trabajo.`
  }

  /*
    El oficio va antes que la máquina y que el nivel, porque es el corte más ancho: las cajas
    las sacan los auxiliares y los pallets completos los montacarguistas. Decirle a un
    montacarguista que lo que queda «está muy alto» cuando lo que queda son dos cajas de una
    cara de picking lo manda a cambiar de máquina para nada.

    Y como las dos razones son la una del revés de la otra, se dicen distinto: al que lleva
    máquina le sobran cajas y al que anda a pie le sobran pallets.
  */
  const deMiOficio = delFlujo.filter((t) => t.de_mi_oficio)
  if (deMiOficio.length === 0) {
    return delFlujo.every((t) => t.full_pallet)
      ? `Lo que queda por ${oficio} son pallets completos, y ésos los lleva el montacarguista. Tú sacas las cajas.`
      : `Lo que queda por ${oficio} son cajas de picking, y ésas las sacan los auxiliares a mano. Tú te llevas los pallets completos.`
  }

  const alAlcance = deMiOficio.filter((t) => t.al_alcance)
  if (alAlcance.length === 0) {
    return `Queda trabajo por ${oficio}, pero está en alturas que tu equipo no alcanza. Avisa al jefe para que lo tome un montacarguista de rack.`
  }

  // Las dos razones del equipo se cuentan al revés una de la otra, así que no se pueden
  // juntar: al que anda a pie lo que queda le está demasiado alto, y al que anda con el
  // montacargas de rack le queda demasiado bajo. Decirle «no lo alcanzas» al de rack cuando
  // lo que sobra es trabajo de piso sería mandarlo a buscar al que ya es. Y se cambia solo:
  // `cambiar_equipo` no pide rango, así que aquí no se manda a nadie a buscar al jefe.
  const deMiEquipo = alAlcance.filter((t) => t.de_mi_equipo)
  if (deMiEquipo.length === 0) {
    return `Lo que queda por ${oficio} es de piso, y andas con el montacargas de rack. Si te toca el piso, cámbiate de máquina en Disponibilidad.`
  }

  /*
    El andén va antes que la tarea devuelta, y no al revés como estaba. Las dos razones se
    cruzan: si lo único que queda es una tarea que él devolvió y además es de otro andén,
    decirle que la cola se la está guardando para otro le hace esperar algo que no le va a
    llegar —aunque la cola se la diera, no puede hacerla desde donde está parado—. El consejo
    que le sirve es el del andén, así que el andén se mira primero.

    Este mensaje mandaba a buscar al jefe para algo que la persona hace sola: se quedó mal con
    la 0120, que le dio a cada quien su propio selector de andén. Sale justo cuando alguien
    está parado sin trabajo, que es el peor momento para mandarlo a caminar.
  */
  const deMiAnden = deMiEquipo.filter((t) => t.en_mi_anden)
  if (deMiAnden.length === 0) {
    return `Queda trabajo por ${oficio}, pero no en tu andén. Si tienes que atender otro, cámbiate de andén en Disponibilidad.`
  }

  /*
    Lo que queda es la tarea que le quitaron, en su andén. La cola se la guarda para otro a
    propósito —quien la devolvió es quien no la pudo hacer—, y ahora sí es verdad que si nadie
    más puede hacerla le vuelve a caer: ya sabemos que el andén no la va a parar.
  */
  const ajenas = deMiAnden.filter((t) => !t.devuelta_por_mi)
  if (ajenas.length === 0) {
    return `Lo que queda por ${oficio} es la tarea que te quitaron, y la cola se la está guardando para otro. Si nadie más puede hacerla, te vuelve a caer.`
  }

  /*
    Queda algo que pasa todos los filtros de la cola y aun así no le cayó: entre que preguntó
    y que miramos, se lo llevó otro. No hay nada que explicarle ni nadie a quien buscar.
  */
  return `Queda trabajo por ${oficio} y es tuyo, pero alguien se adelantó. Vuelve a pedirlo.`
}
