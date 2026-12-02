'use server'

import { z } from 'zod'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/auth/session'
import { toErrorResponse } from '@/lib/errors'

export type Cosa = {
  posicion: string
  pallet: string | null
  sku: string
  nombre: string
  cajas: number
  sueltas: number
  apartada: number
  lote: string | null
  vence: string | null
  /** Si ya está retenido: entonces lo que toca es soltarlo o sacarlo, no retenerlo otra vez. */
  enCalidad: boolean
}

export type Hecho = {
  pallet: string
  sku: string
  nombre: string
  de: string
  /** A dónde fue, o nada cuando salió del inventario. */
  a: string | null
  motivo: string | null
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
  .max(32, 'Eso es muy largo para ser una posición o una matrícula.')

const Nota = z
  .string()
  .trim()
  .min(3, 'Escribe qué tiene ese producto: eso es lo que va a leer calidad.')
  .max(500, 'Más corto: con una línea se entiende.')

/**
 * Cuántas cajas salen, cuando no sale el pallet entero.
 *
 * Sin esto era todo o nada: de un pallet vienen dos cajas golpeadas y el jefe tenía que
 * escoger entre retener mil buenas o no retener ninguna. Nulo quiere decir «todo», que es lo
 * que manda la pantalla cuando nadie tocó los números.
 */
const Parte = z.coerce
  .number({ message: 'Escribe un número.' })
  .int('Las cajas van de una en una: escribe un número entero.')
  .min(0, 'No puede ser menos de cero.')
  .optional()

const Motivo = z
  .string()
  .trim()
  .min(1, 'Escoge por qué sale ese producto del almacén.')
  .max(40, 'Ese no es un motivo de la lista.')

/** Lo que hay en la posición o en el pallet que acaban de escanear. */
export async function verLugar(codigo: string): Promise<{ ok: true; cosas: Cosa[] } | Fail> {
  await requirePermission('inventario:ajustar')

  const parsed = Codigo.safeParse(codigo)
  if (!parsed.success) return { ok: false, error: 'Escanea la posición o la matrícula del pallet.' }
  const texto = parsed.data.toUpperCase()

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase
    .from('inventario')
    .select('location_code, lpn_code, sku, name, cajas, sueltas, qty_allocated, lot, expiry_date, area_code')
    .or(`location_code.eq.${texto},lpn_code.eq.${texto}`)
    .order('lpn_code')

  if (error) return fallo(error)

  const cosas = (data ?? []).map((c) => ({
    posicion: c.location_code ?? '',
    pallet: c.lpn_code,
    sku: c.sku ?? '',
    nombre: c.name ?? '',
    cajas: Number(c.cajas ?? 0),
    sueltas: Number(c.sueltas ?? 0),
    apartada: Number(c.qty_allocated ?? 0),
    lote: c.lot,
    vence: c.expiry_date,
    enCalidad: c.area_code === 'CALIDAD',
  }))

  if (cosas.length === 0) return { ok: false, error: `En ${texto} no hay producto.` }

  return { ok: true, cosas }
}

const Retencion = z.object({
  codigo: Codigo,
  nota: Nota,
  pallet: Codigo.optional(),
  cajas: Parte,
  sueltas: Parte,
})

/** Retener: el pallet sale de su posición y se va a un espacio de calidad. */
export async function retener(
  datos: z.input<typeof Retencion>,
): Promise<{ ok: true; hecho: Hecho } | Fail> {
  await requirePermission('inventario:ajustar')

  const parsed = Retencion.safeParse(datos)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Revisa los datos.' }
  }

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase
    .rpc('mandar_a_calidad', {
      p_codigo: parsed.data.codigo,
      p_nota: parsed.data.nota,
      p_pallet: parsed.data.pallet ?? undefined,
      p_cajas: parsed.data.cajas ?? undefined,
      p_sueltas: parsed.data.sueltas ?? undefined,
    })
    .single()

  if (error) return fallo(error)
  if (!data) return { ok: false, error: 'No se pudo retener ese pallet.' }

  return {
    ok: true,
    hecho: {
      pallet: data.matricula ?? '',
      sku: data.sku ?? '',
      nombre: data.nombre ?? '',
      de: data.de ?? '',
      a: data.a ?? '',
      motivo: null,
    },
  }
}

const Vuelta = z.object({ codigo: Codigo, pallet: Codigo.optional() })

/** Soltarlo: pallet entero al almacén, medio pallet a la cara de picking. */
export async function soltar(
  datos: z.input<typeof Vuelta>,
): Promise<{ ok: true; hecho: Hecho } | Fail> {
  await requirePermission('inventario:ajustar')

  const parsed = Vuelta.safeParse(datos)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Revisa los datos.' }
  }

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase
    .rpc('devolver_de_calidad', {
      p_codigo: parsed.data.codigo,
      p_pallet: parsed.data.pallet ?? undefined,
    })
    .single()

  if (error) return fallo(error)
  if (!data) return { ok: false, error: 'No se pudo soltar ese pallet.' }

  return {
    ok: true,
    hecho: {
      pallet: data.matricula ?? '',
      sku: data.sku ?? '',
      nombre: data.nombre ?? '',
      de: data.de ?? '',
      a: data.a ?? '',
      motivo: null,
    },
  }
}

const Salida = z.object({
  codigo: Codigo,
  motivo: Motivo,
  nota: Nota.optional(),
  pallet: Codigo.optional(),
  cajas: Parte,
  sueltas: Parte,
})

/** Al desguace: sale del inventario y no vuelve. */
export async function desguazar(
  datos: z.input<typeof Salida>,
): Promise<{ ok: true; hecho: Hecho } | Fail> {
  await requirePermission('inventario:ajustar')

  const parsed = Salida.safeParse(datos)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Revisa los datos.' }
  }

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase
    .rpc('mandar_al_desguace', {
      p_codigo: parsed.data.codigo,
      p_motivo: parsed.data.motivo,
      p_nota: parsed.data.nota ?? undefined,
      p_pallet: parsed.data.pallet ?? undefined,
      p_cajas: parsed.data.cajas ?? undefined,
      p_sueltas: parsed.data.sueltas ?? undefined,
    })
    .single()

  if (error) return fallo(error)
  if (!data) return { ok: false, error: 'No se pudo sacar ese pallet.' }

  return {
    ok: true,
    hecho: {
      pallet: data.matricula ?? '',
      sku: data.sku ?? '',
      nombre: data.nombre ?? '',
      de: data.de ?? '',
      a: null,
      motivo: data.motivo ?? '',
    },
  }
}
