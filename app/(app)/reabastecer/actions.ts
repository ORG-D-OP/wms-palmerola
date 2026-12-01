'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { requireDeBodega, requirePermission } from '@/lib/auth/session'
import { toErrorResponse } from '@/lib/errors'

/** El área no se teclea: la pone la pantalla. Si falta, lo que se perdió es la pantalla. */
const AREA = 'No sé de qué área es el aviso: vuelve a entrar a la pantalla.'

/** Un porcentaje y nada más: lo que se escriba fuera de ahí se contesta igual. */
const RANGO = 'El aviso va de 1 a 100.'

type Fail = { ok: false; error: string }

function fallo(error: { code?: string; message: string }): Fail {
  if (error.code === 'P0001' || error.code === '23514') return { ok: false, error: error.message }
  return { ok: false, error: toErrorResponse(error).body.error }
}

const Umbral = z.object({
  area: z.string().trim().min(1, AREA).max(32, AREA),
  pct: z.coerce
    .number({ message: RANGO })
    .int(RANGO)
    .min(1, RANGO)
    .max(100, RANGO),
})

const Codigo = z
  .string()
  .trim()
  .min(3, 'Ese código viene a medias: escanéalo otra vez.')
  .max(32, 'Eso es muy largo para ser un código: escanéalo otra vez.')

const Tarea = z.string().uuid('Esa tarea no es de aquí: vuelve a entrar a la pantalla.')

export type Lanzado = { tareas: number; personas: number; repartidas: number; enCola: number }

export type Origen = {
  /** Null cuando lo que hay son cajas sueltas: sin matrícula que escanear ni que mandar. */
  pallet: string | null
  sku: string
  nombre: string
  cantidad: number
  lote: string | null
  vence: string | null
  de: string
  a: string
}

export type Hecho = { pallet: string; sku: string; nombre: string; de: string; a: string }

async function ajustar(rpc: 'ajustar_aviso_reabastecimiento' | 'ajustar_consolidacion', datos: FormData) {
  await requirePermission('reabastecimiento:lanzar')

  const parsed = Umbral.safeParse({ area: datos.get('area'), pct: datos.get('pct') })
  if (!parsed.success) {
    return { ok: false as const, error: parsed.error.issues[0]?.message ?? 'Revisa los datos.' }
  }

  const supabase = await createSupabaseServerClient()
  const { error } = await supabase.rpc(rpc, {
    p_area_code: parsed.data.area,
    p_pct: parsed.data.pct,
  })

  if (error) return fallo(error)

  revalidatePath('/reabastecer')
  return { ok: true as const, pct: parsed.data.pct }
}

export async function ajustarAviso(_: unknown, datos: FormData) {
  return ajustar('ajustar_aviso_reabastecimiento', datos)
}

/** Hasta cuánto cabe encima del pallet nuevo. Por encima de ahí no hay tarea, sólo aviso. */
export async function ajustarConsolidacion(_: unknown, datos: FormData) {
  return ajustar('ajustar_consolidacion', datos)
}

/** El jefe lanza; el reparto lo hace la base, que es la que sabe quién está trabajando. */
export async function lanzar(
  _previo: { ok: true; lanzado: Lanzado } | Fail | null,
  datos: FormData,
): Promise<{ ok: true; lanzado: Lanzado } | Fail> {
  await requirePermission('reabastecimiento:lanzar')

  const zona = z.string().trim().max(40).safeParse(datos.get('zona') ?? '')
  if (!zona.success) return { ok: false, error: 'Esa zona no es de aquí.' }

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase
    .rpc('lanzar_reabastecimiento', { p_zona: zona.data || undefined })
    .single()

  if (error) return fallo(error)
  if (!data) return { ok: false, error: 'No se pudo lanzar el reabastecimiento.' }

  revalidatePath('/reabastecer')

  return {
    ok: true,
    lanzado: {
      tareas: Number(data.tareas ?? 0),
      personas: Number(data.personas ?? 0),
      repartidas: Number(data.repartidas ?? 0),
      enCola: Number(data.en_cola ?? 0),
    },
  }
}

/** Lo que quedó en la cola se lo puede llevar el que esté libre. */
export async function tomar(): Promise<{ ok: true; tarea: string | null } | Fail> {
  await requireDeBodega('reabastecimiento:ejecutar')

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase.rpc('claim_next_task', { p_types: ['REPLENISH'] })

  if (error) return fallo(error)

  revalidatePath('/reabastecer')
  return { ok: true, tarea: data?.id ?? null }
}

/** Escanear de dónde sale: enseña lo que hay ahí y deja la tarea empezada. */
export async function verOrigen(entrada: {
  tarea: string
  codigo: string
  pallet?: string
}): Promise<{ ok: true; origen: Origen } | Fail> {
  await requireDeBodega('reabastecimiento:ejecutar')

  const tarea = Tarea.safeParse(entrada.tarea)
  if (!tarea.success) return { ok: false, error: tarea.error.issues[0]?.message ?? '' }
  const codigo = Codigo.safeParse(entrada.codigo)
  if (!codigo.success) return { ok: false, error: codigo.error.issues[0]?.message ?? '' }

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase
    .rpc('empezar_reabastecimiento', {
      p_task_id: tarea.data,
      p_origen: codigo.data,
      p_pallet: entrada.pallet,
    })
    .single()

  if (error) return fallo(error)
  if (!data) return { ok: false, error: 'Ahí no hay nada de ese producto.' }

  revalidatePath('/reabastecer')

  return {
    ok: true,
    origen: {
      pallet: data.pallet,
      sku: data.sku ?? '',
      nombre: data.nombre ?? '',
      cantidad: Number(data.cantidad ?? 0),
      lote: data.lote,
      vence: data.vence,
      de: data.de ?? codigo.data,
      a: data.a ?? '',
    },
  }
}

/** Y escanear a dónde va, que es lo que cierra la tarea. */
export async function terminar(entrada: {
  tarea: string
  origen: string
  destino: string
  pallet?: string
}): Promise<{ ok: true; hecho: Hecho } | Fail> {
  await requireDeBodega('reabastecimiento:ejecutar')

  const tarea = Tarea.safeParse(entrada.tarea)
  if (!tarea.success) return { ok: false, error: tarea.error.issues[0]?.message ?? '' }
  const origen = Codigo.safeParse(entrada.origen)
  const destino = Codigo.safeParse(entrada.destino)
  if (!origen.success || !destino.success) {
    return { ok: false, error: 'Escanea la posición a donde lo vas a dejar.' }
  }

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase
    .rpc('completar_reabastecimiento', {
      p_task_id: tarea.data,
      p_origen: origen.data,
      p_destino: destino.data,
      p_pallet: entrada.pallet,
    })
    .single()

  if (error) return fallo(error)
  if (!data) return { ok: false, error: 'No se pudo cerrar la tarea.' }

  revalidatePath('/reabastecer')

  return {
    ok: true,
    hecho: {
      pallet: data.pallet,
      sku: data.sku ?? '',
      nombre: data.nombre ?? '',
      de: data.de ?? origen.data,
      a: data.a ?? destino.data,
    },
  }
}

/** La salida: si no está el pallet y no hay otro, vuelve a la cola con su razón. */
export async function devolver(entrada: {
  tarea: string
  razon: string
}): Promise<{ ok: true } | Fail> {
  await requireDeBodega('reabastecimiento:ejecutar')

  const tarea = Tarea.safeParse(entrada.tarea)
  if (!tarea.success) return { ok: false, error: tarea.error.issues[0]?.message ?? '' }
  const razon = z
    .string()
    .trim()
    .min(4, 'Escribe por qué no se puede, aunque sean dos palabras.')
    .max(200, 'Dilo más corto: no caben más de 200 letras.')
    .safeParse(entrada.razon)
  if (!razon.success) return { ok: false, error: razon.error.issues[0]?.message ?? '' }

  const supabase = await createSupabaseServerClient()
  const { error } = await supabase.rpc('devolver_tarea', {
    p_task_id: tarea.data,
    p_razon: razon.data,
  })

  if (error) return fallo(error)

  revalidatePath('/reabastecer')
  return { ok: true }
}
