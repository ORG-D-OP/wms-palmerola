'use server'

import { z } from 'zod'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/auth/session'
import { toErrorResponse } from '@/lib/errors'
import { porQueNoHayNada } from '@/lib/tareas'
import type { Cara } from '@/components/rack-face'
import { caraDe } from '@/lib/warehouse/cara'

export type Job = {
  taskId: string
  lpnCode: string | null
  productName: string
  sku: string
  /** En unidades base: la pantalla lo dice en cajas y sueltas. */
  qty: number
  porCaja: number
  lot: string | null
  fromCode: string | null
  toCode: string | null
  /** La cara del rack al que va, cuando va a un rack. En piso no hay nada que levantar. */
  cara: Cara | null
  /**
   * El hueco que tenía apartado ya no es suyo. Desde la 0134 la reserva vence, así que un
   * pallet que se quedó horas en el andén puede llegar y encontrarlo ocupado. Sin esto la
   * pantalla mandaba a la persona a una posición que iba a rechazarla, sin salida.
   */
  destinoPerdido: boolean
  /**
   * Si el pallet ya está en los brazos. La tarea queda `IN_PROGRESS` desde que se escanea la
   * matrícula, y sin mirarlo la pantalla volvía a pedirla cada vez que la persona entraba:
   * el pallet iba camino al rack y el teléfono seguía diciendo «ve al andén».
   */
  empezada: boolean
}

type Fail = { ok: false; error: string }

/** Los errores que lanzan las funciones son instrucciones para el operario; se muestran tal cual. */
function fallo(error: { code?: string; message: string }): Fail {
  if (error.code === 'P0001') return { ok: false, error: error.message }
  return { ok: false, error: toErrorResponse(error).body.error }
}

export async function claimPutaway(): Promise<
  { ok: true; job: Job | null; motivo?: string } | Fail
> {
  await requirePermission('inventario:mover')
  const supabase = await createSupabaseServerClient()

  const { data: task, error } = await supabase.rpc('claim_next_task', { p_types: ['PUTAWAY'] })
  if (error) return fallo(error)
  if (!task?.id) {
    return { ok: true, job: null, motivo: await porQueNoHayNada(supabase, 'PUTAWAY', 'guardar') }
  }

  const { data } = await supabase
    .from('task')
    .select(
      `id, qty_base, lot,
       lpn(code),
       product(sku, name, packaging_level(code, qty_base_units)),
       from_location:location!task_from_location_id_fkey(code),
       to_location:location!task_to_location_id_fkey(code, reserved_by_task_id)`,
    )
    .eq('id', task.id)
    .single()

  if (!data) return { ok: false, error: 'No se pudo cargar la tarea.' }

  const toCode = data.to_location?.code ?? null
  const reservaDelDestino = data.to_location?.reserved_by_task_id ?? null

  return {
    ok: true,
    job: {
      taskId: data.id,
      lpnCode: data.lpn?.code ?? null,
      productName: data.product?.name ?? '',
      sku: data.product?.sku ?? '',
      qty: Number(data.qty_base),
      porCaja:
        Number(
          (data.product?.packaging_level ?? []).find((n) => n.code === 'CASE')?.qty_base_units ?? 1,
        ) || 1,
      lot: data.lot,
      fromCode: data.from_location?.code ?? null,
      toCode,
      cara: await caraDe(supabase, toCode),
      // La misma regla que `complete_putaway`, para no avisar de lo que no va a rechazar:
      // apartado para otro. Sin apartar no estorba, y el plazo vencido sin que nadie lo
      // tomara sigue siendo suyo.
      destinoPerdido:
        reservaDelDestino !== null && reservaDelDestino !== data.id,
      empezada: task.status === 'IN_PROGRESS',
    },
  }
}

const Scan = z.object({ taskId: z.uuid(), code: z.string().trim().min(3).max(48) })

export async function startPutaway(taskId: string, code: string) {
  await requirePermission('inventario:mover')
  const parsed = Scan.safeParse({ taskId, code })
  if (!parsed.success) return { ok: false as const, error: 'Código inválido.' }

  const supabase = await createSupabaseServerClient()
  const { error } = await supabase.rpc('start_putaway', {
    p_task_id: parsed.data.taskId,
    p_lpn_code: parsed.data.code,
  })
  return error ? fallo(error) : { ok: true as const }
}

/**
 * Volver a preguntar dónde va este pallet.
 *
 * Es la salida de la tarea que nació sin destino, cuando al recibir no había hueco: el motor
 * se llamaba sólo al recibir, así que al liberarse uno la tarea seguía sin saber a dónde ir y
 * la pantalla decía «Elige un hueco» sin enseñar mapa ni candidatos.
 */
export async function buscarHueco(
  taskId: string,
): Promise<
  { ok: true; code: string; cara: Cara | null } | (Fail & { yaNoEsTuya?: boolean })
> {
  await requirePermission('inventario:mover')
  if (!z.uuid().safeParse(taskId).success) return { ok: false, error: 'Tarea inválida.' }

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase
    .rpc('buscar_hueco_otra_vez', { p_task_id: taskId })
    .single()

  if (error) return fallo(error)
  if (!data) return { ok: false, error: 'No se pudo buscar hueco.' }

  // Con aviso el hueco encontrado es de la otra franja de montacargas: la tarea ya volvió a
  // la cola de quien sí puede hacerla, así que esta pantalla pide trabajo nuevo.
  if (data.aviso) return { ok: false, error: data.aviso, yaNoEsTuya: true }

  return { ok: true, code: data.code, cara: await caraDe(supabase, data.code) }
}

const Cierre = z.object({
  taskId: z.uuid('Se perdió la tarea de la pantalla: vuelve a entrar y tómala otra vez.'),
  razon: z
    .string()
    .trim()
    .min(4, 'Escribe por qué no se va a guardar.')
    .max(200, 'La razón es una línea, no un informe.'),
})

/**
 * El jefe cierra el guardado y el pallet se queda donde está. Para el caso sin otra salida:
 * un químico que entra cuando no queda un hueco de su grupo. No mueve ni borra existencia.
 */
export async function cerrarGuardado(datos: z.input<typeof Cierre>) {
  await requirePermission('tareas:reasignar')

  const parsed = Cierre.safeParse(datos)
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.issues[0]?.message ?? 'Revisa los datos.' }
  }

  const supabase = await createSupabaseServerClient()
  const { error } = await supabase.rpc('cancelar_guardado', {
    p_task_id: parsed.data.taskId,
    p_razon: parsed.data.razon,
  })
  return error ? fallo(error) : { ok: true as const }
}

const Devolucion = z.object({
  taskId: z.uuid('Se perdió la tarea de la pantalla: vuelve a entrar y tómala otra vez.'),
  razon: z
    .string()
    .trim()
    .min(4, 'Escribe por qué no se puede, aunque sean dos palabras.')
    .max(200, 'Dilo más corto: no caben más de 200 letras.'),
})

/**
 * La salida del que está parado en el andén: la tarea vuelve a la cola con su razón.
 *
 * No es lo mismo que `cerrarGuardado`, que es del jefe y rinde el pallet: aquí el pallet sigue
 * habiendo que guardarlo, lo que pasa es que **éste** no puede —no está en el andén, está
 * roto, no es el que dice—. Y hacía falta porque sin esto el que no podía con una tarea no
 * tenía salida ninguna: mientras la tenga en mano no le cae otra, así que o cerraba el turno o
 * buscaba al jefe para que se la quitara desde Disponibilidad.
 *
 * `devolver_tarea` no se la vuelve a dar a quien la devolvió (migración 0126).
 */
export async function devolverGuardado(datos: z.input<typeof Devolucion>) {
  await requirePermission('inventario:mover')

  const parsed = Devolucion.safeParse(datos)
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.issues[0]?.message ?? 'Revisa los datos.' }
  }

  const supabase = await createSupabaseServerClient()
  const { error } = await supabase.rpc('devolver_tarea', {
    p_task_id: parsed.data.taskId,
    p_razon: parsed.data.razon,
  })
  return error ? fallo(error) : { ok: true as const }
}

export async function completePutaway(taskId: string, code: string) {
  await requirePermission('inventario:mover')
  const parsed = Scan.safeParse({ taskId, code })
  if (!parsed.success) return { ok: false as const, error: 'Código inválido.' }

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase
    .rpc('complete_putaway', {
      p_task_id: parsed.data.taskId,
      p_location_code: parsed.data.code,
    })
    .single()

  if (error) return fallo(error)
  return { ok: true as const, locationCode: data?.location_code ?? parsed.data.code }
}
