'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/auth/session'
import type { Marchamo } from '@/components/marchamos'
import { toErrorResponse } from '@/lib/errors'

export type Linea = {
  palletCode: string
  sku: string
  name: string
  cases: number
  /** Las cajas que se contaron en el andén. Nula mientras el pallet no se haya bajado. */
  contadas: number | null
  lot: string | null
  expiry: string | null
  tipoCaja: string | null
  recibido: boolean
  /** Dónde queda el pallet: el hueco que el sistema reservó al recibirlo. */
  destino: string | null
}

/** Lo que SAP dice que trae el camión, cuando nadie mandó la lista de pallets. */
export type Esperado = { sku: string; name: string; cases: number }

export type Documento = {
  /** Hace falta para los marchamos, que se anotan contra el documento y no contra el pedido. */
  id: string
  pedido: string
  /** En true no hay lista de pallets contra la que recibir: se escanea producto por producto. */
  sinAviso: boolean
  nota: string | null
  estado: string
  fecha: string | null
  pallets: number
  recibidos: number
  materiales: number
  cajas: number
  /** Las cajas del 641 de SAP. Manda la etiqueta, pero si no cuadran hay que decirlo. */
  cajasSap: number | null
  /** El andén donde se está descargando. Se sabe desde el primer pallet recibido. */
  anden: string | null
  lineas: Linea[]
  esperado: Esperado[]
  /** Los productos del camión que todavía no dicen qué son: sin eso se guardan con la comida. */
  sinClase: Producto[]
  /** Los marchamos con que llegó. Aquí no son obligatorios: el de entrada lo puso quien cargó. */
  marchamos: Marchamo[]
}

type Fail = { ok: false; error: string }

/** Los mensajes que lanzan las funciones estan escritos para el operario: van tal cual. */
function fallo(error: { code?: string; message: string }): Fail {
  if (error.code === 'P0001' || error.code === '23514') return { ok: false, error: error.message }
  return { ok: false, error: toErrorResponse(error).body.error }
}

/**
 * El pedido de SAP son dígitos. Los ingresos que la bodega abre al ver un camión sin aviso
 * llevan un código propio —`SA-261109-01`— que se ve distinto a propósito.
 */
const Pedido = z
  .string()
  .trim()
  .regex(/^(\d{4,20}|SA-\d{6}-\d{2})$/, 'Ese no es un número de camión ni un código de ingreso.')

/**
 * El andén donde se está descargando, que es donde queda el producto que baje.
 *
 * Lleva mensaje propio porque sin él sale el de zod en inglés —«Invalid UUID»— en la pantalla
 * del andén: eso le pasó a un pallet que se escaneó con el andén en blanco, y lo que leyó el
 * que recibía no decía nada de andenes. La pantalla ya no deja llegar hasta aquí sin andén;
 * esto es lo que se lee si alguna vez vuelve a pasar.
 */
const AndenDeDescarga = z.uuid('Escoge el andén donde estás parado antes de recibir.')

/**
 * La matrícula del pallet, la de Nest o la que imprime el WMS.
 *
 * Los mensajes son para quien está en el andén con el lector en la mano: el campo de escaneo
 * manda con Enter lo que haya dentro, así que una lectura a medias llega hasta aquí, y lo que
 * salía era el texto de zod en inglés.
 */
const Matricula = z
  .string()
  .trim()
  .min(4, 'La matrícula viene a medias: escanéala otra vez.')
  .max(32, 'Eso es muy largo para ser una matrícula: escanéala otra vez.')

/** El código de barras de una caja, que es lo que dice qué producto trae el pallet. */
const CodigoDeCaja = z
  .string()
  .trim()
  .min(3, 'Ese código viene a medias: escanéalo otra vez.')
  .max(48, 'Eso es muy largo para ser un código de barras: escanéalo otra vez.')

/** Las cajas que bajaron, contadas por quien las tiene delante. */
const Cajas = z.coerce.number({ message: 'Escribe cuántas cajas hay, en números.' })

export async function buscarIngreso(
  pedido: string,
): Promise<{ ok: true; doc: Documento } | Fail> {
  await requirePermission('inventario:mover')

  const parsed = Pedido.safeParse(pedido)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Pedido inválido.' }
  }

  const supabase = await createSupabaseServerClient()
  const { data: docs, error } = await supabase.rpc('buscar_ingreso', { p_pedido: parsed.data })
  if (error) return fallo(error)

  // Las vistas devuelven todo como anulable: Postgres no promete lo contrario.
  const doc = docs?.[0]
  if (!doc?.id || !doc.pedido) {
    // Ni pedido ni documento: el papel trae a veces uno y a veces el otro, y decir «pedido»
    // mandaba a buscar un número que esa hoja no tiene.
    return { ok: false, error: `No hay ningún ingreso con el número ${parsed.data}.` }
  }

  const { data: detalle } = await supabase
    .from('inbound_detail')
    .select('pallet_code, sku, name, qty_cases, lot, expiry_date, tipo_caja, received_at, destino')
    .eq('doc_id', doc.id)
    .order('pallet_code')

  // Sin lista de pallets, lo único que se sabe del camión es el resumen del 641. Se enseña
  // para que el que descarga sepa qué espera, aunque no pueda ir tachando etiquetas.
  const { data: esperado } = doc.pallets
    ? { data: null }
    : await supabase
        .from('inbound_line')
        .select('qty_cases, product(sku, name)')
        .eq('doc_id', doc.id)
        .order('line_no')

  // Las cajas contadas van en su propia consulta a propósito. La columna es nueva (0144) y el
  // despliegue no espera a la migración: si todavía no está, esto falla solo y la lista sigue
  // enseñando lo que dice la hoja, que es lo que enseñaba antes.
  const { data: contadas } = await supabase
    .from('inbound_detail')
    .select('pallet_code, received_cases')
    .eq('doc_id', doc.id)
  const porPallet = new Map(
    (contadas ?? []).flatMap((c) =>
      c.pallet_code && c.received_cases !== null
        ? [[c.pallet_code, Number(c.received_cases)] as const]
        : [],
    ),
  )

  // Un producto sin clase se guarda como alimento por omisión. El que recibe es el único que
  // lo tiene delante, así que es el que lo dice.
  const { data: sinClase } = await supabase.rpc('productos_sin_clase', { p_doc_id: doc.id })
  const { data: marchamos } = await supabase.rpc('marchamos_del_ingreso', { p_doc_id: doc.id })

  return {
    ok: true,
    doc: {
      id: doc.id,
      pedido: doc.pedido,
      sinAviso: doc.sin_aviso ?? false,
      nota: doc.nota ?? doc.origin_plant ?? null,
      estado: doc.status ?? 'EXPECTED',
      fecha: doc.planned_at,
      pallets: doc.pallets ?? 0,
      recibidos: doc.recibidos ?? 0,
      materiales: doc.materiales ?? 0,
      cajas: Number(doc.cajas ?? 0),
      cajasSap: doc.cajas_sap === null ? null : Number(doc.cajas_sap),
      anden: doc.anden,
      marchamos: marchamos ?? [],
      sinClase: (sinClase ?? []).map((p) => ({
        id: p.product_id ?? '',
        sku: p.sku ?? '',
        name: p.name ?? '',
        clase: null,
      })),
      esperado: (esperado ?? []).map((l) => ({
        sku: l.product?.sku ?? '',
        name: l.product?.name ?? '',
        cases: Number(l.qty_cases),
      })),
      lineas: (detalle ?? []).map((l) => ({
        palletCode: l.pallet_code ?? '',
        sku: l.sku ?? '',
        name: l.name ?? '',
        cases: Number(l.qty_cases),
        contadas: porPallet.get(l.pallet_code ?? '') ?? null,
        lot: l.lot,
        expiry: l.expiry_date,
        tipoCaja: l.tipo_caja,
        recibido: l.received_at !== null,
        destino: l.destino,
      })),
    },
  }
}

/** Un camión que está abierto ahora mismo, de quien sea. */
export type Abierto = {
  pedido: string
  anden: string | null
  pallets: number
  recibidos: number
  sinAviso: boolean
}

/** El código del andén, tal como lo da `anden_de_recibo`. No es el uuid de su posición. */
const CodigoDeAnden = z
  .string()
  .trim()
  .regex(/^AND-\d{2}$/, 'Ese no es un andén.')

/**
 * Los camiones abiertos del andén, y nada más.
 *
 * El filtro es del servidor. Antes venían los de toda la bodega y la pantalla se quedaba con
 * los suyos: hoy son pocos y daba igual, pero el día que no lo sean el que corta es PostgREST
 * —mil filas, sin avisar— y nadie se entera de lo que se quedó fuera. El tope de aquí es
 * nuestro y es de sobra: en un andén caben varios camiones a la vez, no cincuenta.
 *
 * Los de andén nulo entran también: son los ingresos a ciegas que se abrieron sin decir dónde
 * estaban, antes de que el andén fuera obligatorio. No están en ningún andén, así que salen
 * en todos hasta que alguien los cierre.
 */
export async function camionesDelAnden(anden: string): Promise<Abierto[]> {
  await requirePermission('inventario:mover')

  const parsed = CodigoDeAnden.safeParse(anden)
  if (!parsed.success) return []

  const supabase = await createSupabaseServerClient()
  const { data } = await supabase
    .from('ingresos_abiertos')
    .select('pedido, anden, pallets, recibidos, sin_aviso')
    .or(`anden.eq.${parsed.data},anden.is.null`)
    .order('ultimo', { ascending: false, nullsFirst: false })
    .limit(50)

  return (data ?? []).map((m) => ({
    pedido: m.pedido ?? '',
    anden: m.anden,
    pallets: m.pallets ?? 0,
    recibidos: m.recibidos ?? 0,
    sinAviso: m.sin_aviso ?? false,
  }))
}

const Recibo = z.object({
  pedido: Pedido,
  palletCode: Matricula,
  dockLocationId: AndenDeDescarga,
  barcode: z.string().trim().max(48, 'Eso no es un código de barras.').optional(),
})

export type Recibido = {
  lpnCode: string
  /** La matricula escaneada: con ella se corrige la cantidad si el papel no acerto. */
  palletCode: string | null
  locationCode: string | null
  sku: string
  name: string
  cases: number
  recibidos: number
  pallets: number
}

export async function recibirPallet(
  datos: z.input<typeof Recibo>,
): Promise<{ ok: true; recibido: Recibido } | Fail> {
  await requirePermission('inventario:mover')

  const parsed = Recibo.safeParse(datos)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Revisa los datos.' }
  }

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase
    .rpc('recibir_del_documento', {
      p_pedido: parsed.data.pedido,
      p_pallet_code: parsed.data.palletCode,
      p_dock_location_id: parsed.data.dockLocationId,
      p_barcode: parsed.data.barcode || undefined,
    })
    .single()

  if (error) return fallo(error)
  if (!data) return { ok: false, error: 'No se pudo registrar la recepción.' }

  return {
    ok: true,
    recibido: {
      lpnCode: data.lpn_code,
      palletCode: parsed.data.palletCode.toUpperCase(),
      locationCode: data.to_location_code,
      sku: data.sku,
      name: data.product_name,
      cases: Number(data.cases),
      recibidos: data.recibidos,
      pallets: data.pallets,
    },
  }
}

/**
 * Las cajas que bajaron de verdad, cuando el papel no acerto.
 *
 * Es la mitad de ingreso de lo que el despacho ya hace con «Corregir la cantidad»: el escaneo
 * da por buena la cantidad de la hoja, que es el caso normal, y esto la cambia mientras el
 * pallet siga en el anden y nadie se lo haya llevado a guardar.
 */
const Correccion = z.object({
  pedido: Pedido,
  palletCode: Matricula,
  cajas: Cajas.positive('Si no bajo ninguna caja, avisa al jefe de bodega.').max(
    100_000,
    'Son demasiadas cajas para un pallet: revisa el número.',
  ),
})

export async function corregirRecibo(
  datos: z.input<typeof Correccion>,
): Promise<{ ok: true; cajas: number } | Fail> {
  await requirePermission('inventario:mover')

  const parsed = Correccion.safeParse(datos)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Revisa la cantidad.' }
  }

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase.rpc('corregir_recibo', {
    p_pedido: parsed.data.pedido,
    p_pallet_code: parsed.data.palletCode,
    p_cajas: parsed.data.cajas,
  })

  if (error) return fallo(error)
  return { ok: true, cajas: Number(data) }
}

// ---------------------------------------------------------------------------------------
// El camión que nadie anunció
// ---------------------------------------------------------------------------------------

/**
 * El andén va en la apertura, no se espera al primer pallet.
 *
 * Un ingreso sin aviso nace en `ARRIVED` y sin pallets, así que hasta que baje el primero no
 * hay nada que lo ate a un sitio: antes de esto el camión recién abierto no salía en ninguna
 * lista y sólo se recuperaba tecleando su `SA-…`, que no está escrito en ningún papel.
 */
const Apertura = z.object({
  origen: z.string().trim().max(60, 'El origen es de dónde viene, no el cuento entero.').optional(),
  nota: z.string().trim().max(500, 'La nota es una línea, no un informe.').optional(),
  dockLocationId: AndenDeDescarga,
})

export async function abrirSinAviso(
  datos: z.input<typeof Apertura>,
): Promise<{ ok: true; pedido: string } | Fail> {
  await requirePermission('ingresos:administrar')

  const parsed = Apertura.safeParse(datos)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Revisa los datos.' }
  }

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase.rpc('abrir_ingreso_sin_aviso', {
    p_origen: parsed.data.origen || undefined,
    p_nota: parsed.data.nota || undefined,
    p_dock_location_id: parsed.data.dockLocationId,
  })

  if (error) return fallo(error)
  if (!data?.pedido) return { ok: false, error: 'No se pudo abrir el ingreso.' }

  return { ok: true, pedido: data.pedido }
}

export type Producto = {
  id: string
  sku: string
  name: string
  /** Null cuando nadie ha dicho todavía si es alimento, químico, aromático o ninguno. */
  clase: string | null
}

/** Qué producto es el que el chequeador tiene en la mano, antes de preguntarle cuántas cajas. */
export async function buscarProducto(
  codigo: string,
): Promise<{ ok: true; producto: Producto } | Fail> {
  await requirePermission('inventario:mover')

  const parsed = z.string().trim().min(3).max(48).safeParse(codigo)
  if (!parsed.success) return { ok: false, error: 'Escanea la caja o escribe el SKU.' }

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase
    .rpc('producto_para_recibir', { p_codigo: parsed.data })
    .single()

  if (error) return fallo(error)
  if (!data?.sku) return { ok: false, error: 'No existe ese SKU ni ese código de barras.' }

  return {
    ok: true,
    producto: {
      id: data.product_id,
      sku: data.sku,
      name: data.name,
      clase: data.clase,
    },
  }
}

const CLASES = ['ALIMENTO', 'QUIMICO', 'AROMATICO', 'NO_ALIMENTO'] as const

/**
 * Qué es el producto, dicho por el que lo recibe.
 *
 * Decide dónde se guarda: lo que no es alimento no duerme al lado de la comida. Un producto
 * que llegó en un camión sin estar en el maestro no trae ninguna, y el andén es el único sitio
 * donde alguien lo tiene delante. Sólo se pone la que falta.
 */
export async function ponerClase(productId: string, clase: string): Promise<{ ok: true } | Fail> {
  await requirePermission('inventario:mover')

  const parsed = z
    .object({ productId: z.uuid(), clase: z.enum(CLASES) })
    .safeParse({ productId, clase })
  if (!parsed.success) return { ok: false, error: 'Elige qué es el producto.' }

  const supabase = await createSupabaseServerClient()
  const { error } = await supabase.rpc('poner_clase', {
    p_product_id: parsed.data.productId,
    p_clase: parsed.data.clase,
  })
  if (error) return fallo(error)
  return { ok: true }
}

const ReciboCiego = z.object({
  pedido: Pedido,
  codigo: CodigoDeCaja,
  cases: Cajas.positive('Escribe cuántas cajas hay.').max(
    9999,
    'Son demasiadas cajas para un pallet: revisa el número.',
  ),
  dockLocationId: AndenDeDescarga,
  // Lo único que nadie puede reconstruir después es el vencimiento, y de ahí sale el FEFO.
  // El lote y la etiqueta del pallet van vacíos cuando no vienen impresos: un lote inventado
  // miente en una trazabilidad que después se usa de verdad, y muchos pallets llegan sin
  // etiqueta Nest legible.
  lot: z.string().trim().max(40, 'Ese lote es demasiado largo: revísalo.').optional(),
  expiry: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Escribe el vencimiento.'),
  palletCode: z.union([z.literal(''), Matricula]).optional(),
})

export async function recibirSinAviso(
  datos: z.input<typeof ReciboCiego>,
): Promise<{ ok: true; recibido: Recibido } | Fail> {
  await requirePermission('inventario:mover')

  const parsed = ReciboCiego.safeParse(datos)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Revisa los datos.' }
  }

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase
    .rpc('recibir_sin_aviso', {
      p_pedido: parsed.data.pedido,
      p_codigo: parsed.data.codigo,
      p_qty_cases: parsed.data.cases,
      p_dock_location_id: parsed.data.dockLocationId,
      p_lot: parsed.data.lot || undefined,
      p_expiry: parsed.data.expiry || undefined,
      p_pallet_code: parsed.data.palletCode || undefined,
    })
    .single()

  if (error) return fallo(error)
  if (!data) return { ok: false, error: 'No se pudo registrar la recepción.' }

  return {
    ok: true,
    recibido: {
      lpnCode: data.lpn_code,
      palletCode: parsed.data.palletCode?.toUpperCase() || null,
      locationCode: data.to_location_code,
      sku: data.sku,
      name: data.product_name,
      cases: Number(data.cases),
      recibidos: data.recibidos,
      pallets: data.pallets,
    },
  }
}

/**
 * Cerrar el camión. Con razón escrita se cierra aunque le falte lista: ése es el camión corto.
 *
 * Esto se llamaba `cerrarSinAviso` y sólo valía para los camiones a ciegas. El que llegaba
 * corto con papeles no lo podía cerrar nadie, ni el administrador, y se quedaba en RECEIVING
 * ocupando su andén para siempre.
 */
export type Acta = {
  pedido: string
  sinAviso: boolean
  nota: string | null
  pallets: number
  recibidos: number
  noLlegaron: number
  cajasHoja: number
  cajasContadas: number
}

export async function cerrarIngreso(
  pedido: string,
  nota?: string,
): Promise<{ ok: true; acta: Acta | null } | Fail> {
  await requirePermission('ingresos:administrar')

  const parsed = Pedido.safeParse(pedido)
  if (!parsed.success) return { ok: false, error: 'Código de ingreso inválido.' }

  const razon = z.string().trim().max(200).safeParse(nota ?? '')
  if (!razon.success) return { ok: false, error: 'La razón es muy larga.' }

  const supabase = await createSupabaseServerClient()
  const { error } = await supabase.rpc('cerrar_ingreso', {
    p_pedido: parsed.data,
    p_forzar: razon.data !== '',
    p_nota: razon.data || undefined,
  })
  if (error) return fallo(error)

  // La lista de camiones a medio descargar la pinta el servidor. Sin esto el que acaba de
  // cerrar seguía en la lista, y abrirlo otra vez contestaba «ya está cerrado».
  revalidatePath('/ingreso')

  // El acta es lo que se enseña después, y es lo único que queda del camión en la pantalla.
  // Si no se puede leer el cierre ya está hecho: se dice que se cerró y nada más.
  const { data: acta } = await supabase.rpc('acta_de_ingreso', { p_pedido: parsed.data })
  const fila = acta?.[0]

  return {
    ok: true,
    acta: fila
      ? {
          pedido: fila.pedido ?? parsed.data,
          sinAviso: fila.sin_aviso ?? false,
          nota: fila.nota,
          pallets: fila.pallets ?? 0,
          recibidos: fila.recibidos ?? 0,
          noLlegaron: fila.no_llegaron ?? 0,
          cajasHoja: Number(fila.cajas_hoja ?? 0),
          cajasContadas: Number(fila.cajas_contadas ?? 0),
        }
      : null,
  }
}

/**
 * El pallet mixto, que es la excepción: se descubre en el andén y se desarma ahí mismo, así
 * que cada producto sale como su propio pallet con su matrícula y su posición.
 */
const ProductoMixto = z.object({
  codigo: CodigoDeCaja,
  cases: Cajas.positive('Escribe cuántas cajas hay.').max(
    9999,
    'Son demasiadas cajas para un pallet: revisa el número.',
  ),
  lot: z.string().trim().max(40, 'Ese lote es demasiado largo: revísalo.').optional(),
  expiry: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Escribe el vencimiento.'),
})

const ReciboMixto = z.object({
  pedido: Pedido,
  dockLocationId: AndenDeDescarga,
  palletCode: z.union([z.literal(''), Matricula]).optional(),
  productos: z
    .array(ProductoMixto)
    .min(2, 'Un pallet mixto lleva al menos dos productos.')
    .max(20, 'Son demasiados productos para un pallet.'),
})

export type Pieza = {
  lpnCode: string
  locationCode: string | null
  sku: string
  name: string
  cases: number
}

export async function recibirMixto(
  datos: z.input<typeof ReciboMixto>,
): Promise<{ ok: true; madre: string; piezas: Pieza[] } | Fail> {
  await requirePermission('inventario:mover')

  const parsed = ReciboMixto.safeParse(datos)
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? 'Revisa los datos.' }
  }

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase.rpc('recibir_mixto', {
    p_pedido: parsed.data.pedido,
    p_productos: parsed.data.productos,
    p_dock_location_id: parsed.data.dockLocationId,
    p_pallet_code: parsed.data.palletCode || undefined,
  })

  if (error) return fallo(error)
  const [primera] = data ?? []
  if (!primera) return { ok: false, error: 'No se pudo registrar el pallet.' }

  return {
    ok: true,
    madre: primera.madre,
    piezas: data.map((p) => ({
      lpnCode: p.lpn_code,
      locationCode: p.to_location_code,
      sku: p.sku,
      name: p.product_name,
      cases: Number(p.cases),
    })),
  }
}

/**
 * Anotar el marchamo con que llegó el camión.
 *
 * Aquí no es obligatorio y el camión se cierra sin él: el marchamo de entrada lo puso quien
 * cargó, y todavía no sabemos si todos los camiones traen. El aviso de «ese número ya se usó»
 * mira los dos lados —entradas y salidas—, porque los plastiquitos son los mismos.
 */
export async function ponerMarchamoDeIngreso(
  docId: string,
  pedido: string,
  codigo: string,
): Promise<{ ok: true; doc: Documento; aviso: string } | Fail> {
  await requirePermission('ingresos:administrar')

  const texto = codigo.trim()
  if (!texto) return { ok: false, error: 'Escribe o escanea el número del marchamo.' }

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase.rpc('poner_marchamo_de_ingreso', {
    p_doc_id: docId,
    p_codigo: texto,
  })
  if (error) return fallo(error)

  const puesto = data?.[0]
  const recargado = await buscarIngreso(pedido)
  if (!recargado.ok) return recargado

  return {
    ...recargado,
    aviso: puesto?.repetido
      ? `Ojo: el marchamo ${texto} ya se usó en el camión ${puesto.en_el_camion}. Queda anotado, pero revísalo.`
      : `Marchamo ${texto} anotado.`,
  }
}

/**
 * Corregir el número de uno, mientras el camión no se haya cerrado.
 *
 * Se cambia en su renglón, que es el orden en que se fueron leyendo, y queda escrito quién lo
 * corrigió.
 */
export async function cambiarMarchamoDeIngreso(
  docId: string,
  pedido: string,
  viejo: string,
  nuevo: string,
): Promise<{ ok: true; doc: Documento; aviso: string | null } | Fail> {
  await requirePermission('ingresos:administrar')

  const texto = nuevo.trim()
  if (!texto) return { ok: false, error: 'Escribe el número del marchamo.' }

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase.rpc('cambiar_marchamo_de_ingreso', {
    p_doc_id: docId,
    p_viejo: viejo,
    p_nuevo: texto,
  })
  if (error) return fallo(error)

  const puesto = data?.[0]
  const recargado = await buscarIngreso(pedido)
  if (!recargado.ok) return recargado

  return {
    ...recargado,
    aviso: puesto?.repetido
      ? `Ojo: el marchamo ${texto} ya se usó en el camión ${puesto.en_el_camion}. Queda corregido, pero revísalo.`
      : null,
  }
}

/** Quitar uno mal tecleado, mientras el camión no se haya cerrado. */
export async function quitarMarchamoDeIngreso(
  docId: string,
  pedido: string,
  codigo: string,
): Promise<{ ok: true; doc: Documento } | Fail> {
  await requirePermission('ingresos:administrar')

  const supabase = await createSupabaseServerClient()
  const { error } = await supabase.rpc('quitar_marchamo_de_ingreso', {
    p_doc_id: docId,
    p_codigo: codigo,
  })
  if (error) return fallo(error)

  return buscarIngreso(pedido)
}
