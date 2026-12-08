'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/auth/session'
import { toErrorResponse } from '@/lib/errors'

export type Recibida = {
  sku: string
  nombre: string
  cantidad: number
  motivo: string
  jaula: string
  /** De qué camión se cree que vino. Vacío cuando no hay ninguno que lo explique. */
  camion: string
  /** Cuánto de ese producto subió a ese camión, y cuánto ha vuelto ya contando ésta. */
  salieron: number
  yaVolvieron: number
  /** Si ya ha vuelto más de lo que salió. Se avisa, no se rechaza. */
  deMas: boolean
}

/** Un despacho del que pudo haber salido esto. */
export type Candidato = {
  orderId: string
  camion: string
  cliente: string
  dias: number
  salieron: number
  yaVolvieron: number
}

export type Resuelta = {
  sku: string
  nombre: string
  cantidad: number
  destino: string
  /** A dónde fue, o «fuera del inventario» cuando se desguazó. */
  a: string
  /** Lo que sigue en la jaula de esa misma devolución: cero cuando se fue entera. */
  queda: number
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
  .max(64, 'Eso es muy largo para ser un código de producto.')

/**
 * Cajas y sueltas por separado, como en todo el resto del sistema.
 *
 * Enteras las dos: media caja son unidades sueltas, y media bolsa no existe. Cualquiera de
 * las dos puede ir vacía —vuelven seis cajas y nada más, o nueve bolsas y nada más—, pero no
 * las dos, y eso se mira ya juntas.
 */
const Enteras = (que: string) =>
  z.coerce
    .number({ message: `Di cuántas ${que} volvieron.` })
    .int(`Las ${que} van en números enteros.`)
    .min(0, `Las ${que} no pueden ser menos de cero.`)
    .max(99999, `Eso son demasiadas ${que} para una devolución.`)
    .default(0)

const Cajas = Enteras('cajas')
const Sueltas = Enteras('sueltas')

const Motivo = z
  .string()
  .trim()
  .min(1, 'Escoge por qué vuelve ese producto.')
  .max(40, 'Ese no es un motivo de la lista.')

const Lote = z.string().trim().max(32, 'El lote no es tan largo.').optional()

/**
 * El vencimiento no es opcional: es lo que decide si eso se vuelve a vender, y leerlo es
 * mirar la caja que ya se tiene en la mano. El lote sí, que no siempre está legible.
 */
const Vence = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Léele el vencimiento a la caja: año, mes y día.')

const Nota = z.string().trim().max(500, 'Más corto: con una línea se entiende.').optional()

export type Producto = {
  sku: string
  nombre: string
  porCaja: number
  /**
   * De dónde pudo haber vuelto, el más probable primero.
   *
   * Se trae al escanear y no al guardar porque es lo que deja ver la comparación —de ese
   * producto salieron 15 cajas y ya volvieron 2— mientras se teclea la cantidad, y porque el
   * que recibe tiene que poder cambiarlo antes de mandar nada.
   */
  candidatos: Candidato[]
}

/**
 * Qué producto es ese código, antes de preguntar nada más.
 *
 * Hace falta porque el que está en el andén escanea un código de barras y no lo sabe leer:
 * sin esto la pantalla enseñaba trece dígitos, le pedía las cajas, el motivo, el lote y el
 * vencimiento, y sólo al final le decía que ese producto no existe. Y hay 81 códigos
 * repetidos en el maestro, así que ver el nombre no es un lujo.
 */
export async function verProducto(codigo: string): Promise<{ ok: true; producto: Producto } | Fail> {
  await requirePermission('devoluciones:registrar')

  const parsed = Codigo.safeParse(codigo)
  if (!parsed.success) return { ok: false, error: 'Escanea el código de la caja.' }

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase
    .rpc('producto_para_recibir', { p_codigo: parsed.data })
    .single()

  if (error) return fallo(error)
  if (!data) return { ok: false, error: `${parsed.data} no es ningún producto.` }

  const [{ data: caja }, { data: candidatos }] = await Promise.all([
    supabase
      .from('packaging_level')
      .select('qty_base_units')
      .eq('id', data.case_id ?? '')
      .maybeSingle(),
    supabase.rpc('de_donde_pudo_volver', { p_product_id: data.product_id ?? '' }),
  ])

  return {
    ok: true,
    producto: {
      sku: data.sku ?? '',
      nombre: data.name ?? '',
      porCaja: Number(caja?.qty_base_units ?? 0),
      candidatos: (candidatos ?? []).map((c) => ({
        orderId: c.order_id,
        camion: c.camion,
        cliente: c.cliente,
        dias: Number(c.dias ?? 0),
        salieron: Number(c.salieron ?? 0),
        yaVolvieron: Number(c.ya_volvieron ?? 0),
      })),
    },
  }
}

const Vuelta = z
  .object({
    codigo: Codigo,
    cajas: Cajas,
    sueltas: Sueltas,
    motivo: Motivo,
    lote: Lote,
    vence: Vence,
    nota: Nota,
    /** El despacho del que vino, si el que recibe escogió uno. Sin esto lo adivina la base. */
    orderId: z.string().uuid().optional(),
  })
  .refine((v) => v.cajas + v.sueltas > 0, {
    message: 'Di cuántas cajas o cuántas sueltas volvieron.',
    path: ['cajas'],
  })

/** Recibirla en el andén: entra a la jaula y se queda ahí hasta que alguien la mire. */
export async function registrar(
  datos: z.input<typeof Vuelta>,
): Promise<{ ok: true; recibida: Recibida } | Fail> {
  await requirePermission('devoluciones:registrar')

  const parsed = Vuelta.safeParse(datos)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Revisa los datos.' }
  }

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase
    .rpc('registrar_devolucion', {
      p_codigo: parsed.data.codigo,
      p_cajas: parsed.data.cajas,
      p_sueltas: parsed.data.sueltas,
      p_motivo: parsed.data.motivo,
      p_lote: parsed.data.lote || undefined,
      p_vence: parsed.data.vence,
      p_order_id: parsed.data.orderId || undefined,
      p_nota: parsed.data.nota || undefined,
    })
    .single()

  if (error) return fallo(error)
  if (!data) return { ok: false, error: 'No se pudo recibir esa devolución.' }

  revalidatePath('/devoluciones')

  return {
    ok: true,
    recibida: {
      sku: data.sku ?? '',
      nombre: data.nombre ?? '',
      cantidad: Number(data.cantidad ?? 0),
      motivo: data.motivo ?? '',
      jaula: data.jaula ?? '',
      camion: data.camion ?? '',
      salieron: Number(data.salieron ?? 0),
      yaVolvieron: Number(data.ya_volvieron ?? 0),
      deMas: data.de_mas ?? false,
    },
  }
}

/**
 * A dónde se manda al evaluarla. Van sueltos y no como enum de zod porque en la base son un
 * `check` sobre texto, no un tipo: así el error lo da esta línea y no un 500 de Postgres.
 */
const Destino = z
  .string()
  .trim()
  .refine(
    (d) => ['PICKING', 'ALMACEN', 'CALIDAD', 'DESGUACE'].includes(d),
    'Ese no es un destino de la lista.',
  )

const Evaluacion = z
  .object({
    id: z.string().uuid('Esa devolución ya no está en la jaula.'),
    posicion: Codigo.optional(),
    destino: Destino.optional(),
    nota: Nota,
    /** Cuánto de esa devolución va a ese destino. Sin decir nada, va todo lo que queda. */
    cajas: Cajas,
    sueltas: Sueltas,
  })
  .refine((v) => v.cajas + v.sueltas > 0, {
    message: 'Di cuánto de esa devolución va a ese destino.',
    path: ['cajas'],
  })

/**
 * Sacarla de la jaula: a picking, al almacén, a calidad o al desguace.
 *
 * Puede ir entera o a pedazos, porque de diez cajas que vuelven tres se desguazan y siete se
 * recuperan. Lo que no se saca se queda en la jaula y vuelve a salir en la lista.
 */
export async function resolver(
  datos: z.input<typeof Evaluacion>,
): Promise<{ ok: true; resuelta: Resuelta } | Fail> {
  await requirePermission('devoluciones:resolver')

  const parsed = Evaluacion.safeParse(datos)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Revisa los datos.' }
  }

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase
    .rpc('resolver_devolucion', {
      p_id: parsed.data.id,
      p_posicion: parsed.data.posicion || undefined,
      p_cambiar_a: parsed.data.destino || undefined,
      p_nota: parsed.data.nota || undefined,
      p_cajas: parsed.data.cajas,
      p_sueltas: parsed.data.sueltas,
    })
    .single()

  if (error) return fallo(error)
  if (!data) return { ok: false, error: 'No se pudo resolver esa devolución.' }

  revalidatePath('/devoluciones')

  return {
    ok: true,
    resuelta: {
      sku: data.sku ?? '',
      nombre: data.nombre ?? '',
      cantidad: Number(data.cantidad ?? 0),
      destino: data.destino ?? '',
      a: data.a ?? '',
      queda: Number(data.queda ?? 0),
    },
  }
}
