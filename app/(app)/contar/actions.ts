'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/auth/session'
import { toErrorResponse } from '@/lib/errors'

export type Linea = {
  posicion: string
  pallet: string | null
  sku: string
  nombre: string
  cajas: number
  sueltas: number
  porCaja: number
  lote: string | null
  vence: string | null
}

export type Resultado = {
  decia: number
  deciaSueltas: number
  habia: number
  habiaSueltas: number
  diferencia: number
  tareas: number
  deDonde: string | null
  falta: number
}

type Fail = { ok: false; error: string }

function fallo(error: { code?: string; message: string }): Fail {
  if (error.code === 'P0001' || error.code === '23514') return { ok: false, error: error.message }
  return { ok: false, error: toErrorResponse(error).body.error }
}

const Codigo = z
  .string()
  .trim()
  .min(3, 'Ese código viene a medias: escanéalo otra vez.')
  .max(32, 'Eso es muy largo para ser un código: escanéalo otra vez.')

/** Lo que el sistema cree que hay ahí. Es lo que la persona va a desmentir o confirmar. */
export async function verLugar(codigo: string): Promise<{ ok: true; lineas: Linea[] } | Fail> {
  await requirePermission('conteo:ejecutar')

  const parsed = Codigo.safeParse(codigo)
  if (!parsed.success) return { ok: false, error: 'Escanea la posición o la matrícula del pallet.' }
  const texto = parsed.data.toUpperCase()

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase
    .from('inventario')
    .select('location_code, lpn_code, sku, name, cajas, sueltas, por_caja, lot, expiry_date')
    .or(`location_code.eq.${texto},lpn_code.eq.${texto}`)
    .order('lpn_code')

  if (error) return fallo(error)

  const lineas = (data ?? []).map((l) => ({
    posicion: l.location_code ?? '',
    pallet: l.lpn_code,
    sku: l.sku ?? '',
    nombre: l.name ?? '',
    cajas: Number(l.cajas ?? 0),
    sueltas: Number(l.sueltas ?? 0),
    porCaja: Number(l.por_caja ?? 1),
    lote: l.lot,
    vence: l.expiry_date,
  }))

  if (lineas.length === 0) {
    return {
      ok: false,
      error: `El sistema no tiene nada en ${texto}. Si hay producto ahí, va por carga inicial.`,
    }
  }

  return { ok: true, lineas }
}

const Recuento = z.object({
  lugar: Codigo,
  cajas: z.coerce
    .number({ message: 'Escribe cuántas cajas hay, en números.' })
    .min(0, 'Escribe cuántas cajas hay, aunque sean cero.'),
  sueltas: z.coerce
    .number({ message: 'Escribe cuántas unidades sueltas hay, en números.' })
    .min(0, 'Las unidades sueltas no pueden ser menos que cero.'),
  pallet: Codigo.optional(),
  tarea: z.string().uuid('Se perdió el conteo de la pantalla: vuelve a entrar.').optional(),
  /**
   * Por qué no cuadra. Lo exige la base cuando lo contado no es lo que el sistema creía: un
   * ajuste de inventario mueve el saldo igual que un despacho, y despachar corto pide razón
   * desde el primer día. Si cuadra no se pregunta nada.
   */
  motivo: z.string().trim().max(200, 'El motivo es una línea, no un informe.').optional(),
})

export async function recontar(
  datos: z.input<typeof Recuento>,
): Promise<{ ok: true; resultado: Resultado } | Fail> {
  await requirePermission('conteo:ejecutar')

  const parsed = Recuento.safeParse(datos)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Revisa la cantidad.' }
  }

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase
    .rpc('recontar', {
      p_lugar: parsed.data.lugar,
      p_cajas: parsed.data.cajas,
      p_sueltas: parsed.data.sueltas,
      p_pallet: parsed.data.pallet ?? undefined,
      p_nota: parsed.data.motivo || undefined,
      p_task_id: parsed.data.tarea ?? undefined,
    })
    .single()

  if (error) return fallo(error)
  if (!data) return { ok: false, error: 'No se pudo guardar el recuento.' }

  revalidatePath('/contar')

  return {
    ok: true,
    resultado: {
      decia: Number(data.decia ?? 0),
      deciaSueltas: Number(data.decia_sueltas ?? 0),
      habia: Number(data.habia ?? 0),
      habiaSueltas: Number(data.habia_sueltas ?? 0),
      diferencia: Number(data.diferencia ?? 0),
      tareas: Number(data.tareas ?? 0),
      deDonde: data.de_donde,
      falta: Number(data.falta ?? 0),
    },
  }
}

/**
 * La tarea queda empezada cuando la persona llega a la posición y la abre.
 *
 * Sin esto `started_at` nacía en el mismo instante que `completed_at` y el tiempo de la tarea
 * era siempre cero: el KPI de cajas por hora no tenía qué medir. Y una tarea sin empezar no se
 * puede devolver a la cola, así que la salida de «no puedo con esta posición» no existía.
 */
export async function empezarConteo(tarea: string): Promise<{ ok: true } | Fail> {
  await requirePermission('conteo:ejecutar')

  const parsed = z.string().uuid().safeParse(tarea)
  if (!parsed.success) return { ok: false, error: 'Esa tarea no existe.' }

  const supabase = await createSupabaseServerClient()
  const { error } = await supabase.rpc('empezar_conteo', { p_task_id: parsed.data })

  return error ? fallo(error) : { ok: true }
}

/**
 * Soltar la posición que no se puede contar, con el motivo escrito.
 *
 * El mismo camino que Guardar y Surtir: la tarea no se cancela, vuelve a la cola con su razón
 * y se la lleva el siguiente. «Por si por alguna razón se tiene que ir, obvio dejan su motivo.»
 */
export async function devolverConteo(
  tarea: string,
  razon: string,
): Promise<{ ok: true } | Fail> {
  await requirePermission('conteo:ejecutar')

  const parsed = z
    .object({
      tarea: z.string().uuid('Se perdió el conteo de la pantalla: vuelve a entrar.'),
      razon: z
        .string()
        .trim()
        .min(4, 'Escribe qué pasó: es lo que lee el jefe de bodega.')
        .max(200, 'El motivo es una línea, no un informe.'),
    })
    .safeParse({ tarea, razon })
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Revisa el motivo.' }
  }

  const supabase = await createSupabaseServerClient()
  const { error } = await supabase.rpc('devolver_tarea', {
    p_task_id: parsed.data.tarea,
    p_razon: parsed.data.razon,
  })

  if (error) return fallo(error)

  revalidatePath('/contar')
  return { ok: true }
}

export async function cerrarConteo(tarea: string): Promise<{ ok: true } | Fail> {
  await requirePermission('conteo:ejecutar')

  const parsed = z.string().uuid().safeParse(tarea)
  if (!parsed.success) return { ok: false, error: 'Esa tarea no existe.' }

  const supabase = await createSupabaseServerClient()
  const { error } = await supabase.rpc('cerrar_conteo', { p_task_id: parsed.data })

  if (error) return fallo(error)

  revalidatePath('/contar')
  return { ok: true }
}

/**
 * Toma una posición de la cola del conteo.
 *
 * Hace falta porque un conteo lanzado cuando no había nadie trabajando queda sin dueño, y
 * entonces no aparece en la lista de nadie. La cola de siempre lo reparte, con su regla de
 * alcance: a quien anda a pie no le va a tocar un nivel 4.
 */
export async function tomarConteo(): Promise<
  { ok: true; tarea: string | null; posicion: string | null } | Fail
> {
  await requirePermission('conteo:ejecutar')

  const supabase = await createSupabaseServerClient()
  const { data: tarea, error } = await supabase.rpc('claim_next_task', { p_types: ['COUNT'] })
  if (error) return fallo(error)
  if (!tarea?.id) return { ok: true, tarea: null, posicion: null }

  const { data } = await supabase
    .from('conteos_pendientes')
    .select('task_id, posicion')
    .eq('task_id', tarea.id)
    .maybeSingle()

  revalidatePath('/contar')
  return { ok: true, tarea: tarea.id, posicion: data?.posicion ?? null }
}
