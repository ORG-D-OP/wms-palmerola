'use server'

import { z } from 'zod'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/auth/session'
import { toErrorResponse } from '@/lib/errors'
import { textoCajas } from '@/lib/cajas'
import { plural } from '@/lib/plural'
import type { Marchamo } from '@/components/marchamos'

/**
 * Un renglón de la hoja es un producto, no una parada del camión.
 *
 * El ZRDT trae una línea por parada, así que el mismo producto viene repetido: en el 3963698,
 * Taco Barbacoa pedía 3 cajas, luego 2 y luego 1. El surtido ya le llega junto al auxiliar
 * —una sola tarea de 6 cajas— y el escaneo del chequeo ya marca las tres de un golpe. Lo
 * único que seguía partido era lo que el chequeador tiene delante, y con tres renglones le
 * suben las 6 cajas de un viaje, mira el primero y da por buenas 3.
 */
export type Producto = {
  sku: string
  name: string
  porCaja: number
  /** Las paradas que lo piden. Sólo para decir cuántas son: a la bodega no le dicen nada. */
  lineNos: number[]
  /** Todo en unidades base: la pantalla las dice en cajas y sueltas. */
  pedido: number
  apartado: number
  surtido: number
  /** Chequeado es con todas sus paradas chequeadas: media hoja no es un producto chequeado. */
  chequeada: boolean
  /** Lo que el chequeador dijo que subió de verdad. Nulo mientras no lo haya chequeado. */
  arriba: number | null
  /**
   * De dónde sale el producto. Con eso el chequeador puede preguntar de dónde lo trajeron y
   * comprobar si es cierto.
   */
  desde: string[]
}

/**
 * Un camion abierto en un anden, como lo pinta la lista.
 *
 * No es el indice de SAP: son los que estan cargando ahora. Y son del anden, asi que la lista
 * dice quien los abrio y quien los chequea: lo que uno deja a medias lo sigue el que entra.
 */
export type EnDespacho = {
  id: string
  code: string
  transporte: string | null
  cliente: string | null
  anden: string | null
  estado: string
  lineas: number
  chequeadas: number
  pendientes: number
  marchamos: number
  abrio: string | null
  chequeo: string | null
  cuando: string | null
}

export type Camion = {
  id: string
  code: string
  transporte: string | null
  entregas: string[]
  cliente: string | null
  estado: string
  anden: string | null
  lineas: number
  pedido: number
  surtido: number
  pendientes: number
  detalle: Producto[]
  /** Los marchamos con que se va a cerrar. Vacío en los camiones de antes del 07/12/2026. */
  marchamos: Marchamo[]
}

type Fail = { ok: false; error: string }

/** Los mensajes que lanzan las funciones estan escritos para el operario: van tal cual. */
function fallo(error: { code?: string; message: string }): Fail {
  if (error.code === 'P0001' || error.code === '23514') return { ok: false, error: error.message }
  return { ok: false, error: toErrorResponse(error).body.error }
}

const Codigo = z.string().trim().min(1).max(40)

/**
 * Un escaneo abre el camion, y abrirlo es repartir el trabajo.
 *
 * El codigo de barras de la hoja trae el numero de transporte. Si ese transporte viene en
 * varias hojas, aqui sale una sola vez con todo junto: la separacion en tabulados es del
 * cliente y a la bodega no le dice nada.
 *
 * Si el camión todavía no se había abierto, este escaneo arma las tareas de surtido. No hay
 * otro momento ni otra pantalla donde hacerlo: la hoja en la mano es lo que dice que ese
 * camión es trabajo de hoy.
 */
export async function buscarDespacho(codigo: string): Promise<{ ok: true; camion: Camion } | Fail> {
  await requirePermission('inventario:mover')

  const parsed = Codigo.safeParse(codigo)
  if (!parsed.success) return { ok: false, error: 'Código inválido.' }

  const supabase = await createSupabaseServerClient()
  const { data: id, error: errorBusqueda } = await supabase.rpc('buscar_despacho', {
    p_codigo: parsed.data,
  })
  if (errorBusqueda) return fallo(errorBusqueda)
  if (!id) return { ok: false, error: `No hay ningún camión con el código ${parsed.data}.` }

  const abierto = await cargar(supabase, id)
  if (!abierto.ok || abierto.camion.estado !== 'DRAFT') return abierto

  // SAP no dice en qué andén se carga el camión: eso lo sabe quien está ahí parado. Si el
  // camión viene de un Excel y todavía no tiene andén, la pantalla lo pregunta antes de
  // repartir el surtido; sin él `release_order` no abre nada.
  if (!abierto.camion.anden) return abierto

  const { error } = await supabase.rpc('release_order', { p_order_id: id })
  if (error) return fallo(error)

  return cargar(supabase, id)
}

/** Poner el andén y abrir: los dos pasos van juntos porque son un solo gesto en el andén. */
export async function abrirEnAnden(
  id: string,
  anden: string,
): Promise<{ ok: true; camion: Camion } | Fail> {
  await requirePermission('inventario:mover')

  const parsed = Codigo.safeParse(anden)
  if (!parsed.success) return { ok: false, error: 'Andén inválido.' }

  const supabase = await createSupabaseServerClient()
  const { error: errorAnden } = await supabase.rpc('poner_anden', {
    p_order_id: id,
    p_anden: parsed.data,
  })
  if (errorAnden) return fallo(errorAnden)

  const { error } = await supabase.rpc('release_order', { p_order_id: id })
  if (error) return fallo(error)

  return cargar(supabase, id)
}

/**
 * Los camiones abiertos, de todos los andenes: la lista los reparte por andén.
 *
 * **Devuelve el fallo en vez de tragárselo**, y esto costó una pantalla mintiendo. Con la
 * migración sin aplicar, la función no existía, la consulta fallaba y aquí se devolvía una
 * lista vacía: el andén 5, con su camión abierto, decía «no hay ningún camión abierto en
 * Andén 5». Un andén vacío y una consulta rota no se pueden ver igual, porque lo primero se
 * cree y lo segundo se arregla.
 */
export async function camionesEnDespacho(): Promise<{
  camiones: EnDespacho[]
  error: string | null
}> {
  await requirePermission('inventario:mover')
  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase.rpc('camiones_en_despacho', {})
  if (error) return { camiones: [], error: fallo(error).error }
  return { camiones: data ?? [], error: null }
}

/**
 * Abrir un camión de la lista, por su id.
 *
 * No pasa por `buscar_despacho` porque no hay nada que buscar: el camión viene de la lista del
 * andén, ya abierto y con su surtido repartido. Es lo que antes obligaba a teclear el número
 * de transporte de memoria para pasar de un camión al otro.
 */
export async function abrirDeLaLista(id: string): Promise<{ ok: true; camion: Camion } | Fail> {
  await requirePermission('inventario:mover')
  const supabase = await createSupabaseServerClient()
  return cargar(supabase, id)
}

export async function recargarDespacho(id: string): Promise<{ ok: true; camion: Camion } | Fail> {
  await requirePermission('inventario:mover')
  const supabase = await createSupabaseServerClient()
  return cargar(supabase, id)
}

/**
 * Volver a repartir lo que faltó.
 *
 * El reparto corre una sola vez, al abrir el camión: lo que la bodega no tenía en ese momento
 * queda como faltante y ahí se queda, aunque el producto aparezca después —se reabastece la
 * cara, se reordena un pallet, llega otro camión—. `apartar_lo_que_falta` ya sabía
 * reintentarlo, y su propio comentario decía que lo haría «cuando haya»; lo que faltaba era
 * desde dónde pedírselo. Sin esto, mover el producto a picking no servía de nada y el camión
 * salía corto con producto a la vista.
 *
 * Reintentar de más no hace daño: la cuenta es pedido menos apartado, así que una línea
 * completa no vuelve a apartar nada.
 */
export async function volverARepartir(
  id: string,
): Promise<{ ok: true; camion: Camion; aviso: string } | Fail> {
  await requirePermission('inventario:mover')

  const supabase = await createSupabaseServerClient()
  const { data: tareas, error } = await supabase.rpc('apartar_lo_que_falta', { p_order_id: id })
  if (error) return fallo(error)

  const recargado = await cargar(supabase, id)
  if (!recargado.ok) return recargado

  return {
    ...recargado,
    aviso: tareas
      ? `${plural(tareas, 'tarea nueva', 'tareas nuevas')} de surtido.`
      : 'Sigue sin haber producto para lo que falta.',
  }
}

/**
 * Marcar en la hoja lo que subió al camión.
 *
 * Un escaneo marca la línea entera, y por eso el aviso dice **cuántas cajas** acaba de dar por
 * arriba: «Tostada: 25 cajas arriba». Antes decía sólo «Tostada marcado», así que el
 * chequeador confirmaba una cantidad que la pantalla no le ponía delante.
 */
export async function chequear(
  id: string,
  codigo: string,
): Promise<{ ok: true; camion: Camion; aviso: string } | Fail> {
  await requirePermission('despachos:administrar')

  const parsed = Codigo.safeParse(codigo)
  if (!parsed.success) return { ok: false, error: 'Código inválido.' }

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase.rpc('verificar_linea', {
    p_order_id: id,
    p_codigo: parsed.data,
  })
  if (error) return fallo(error)

  const marcada = data?.[0]
  const recargado = await cargar(supabase, id)
  if (!recargado.ok) return recargado

  const linea = recargado.camion.detalle.find((p) =>
    p.lineNos.includes(Number(marcada?.linea)),
  )

  // La cantidad la canta la base: un escaneo marca todas las lineas de ese producto —el ZRDT
  // trae una por parada del camion— y lo que subio es la suma, no lo de una linea suelta.
  const subidas = textoCajas(Number(marcada?.cajas ?? 0), linea?.porCaja ?? 1)

  return {
    ...recargado,
    aviso: marcada?.ya_estaba
      ? `${marcada.nombre} ya estaba marcado.`
      : linea
        ? `${marcada?.nombre ?? 'Línea'}: ${subidas} arriba.`
        : `${marcada?.nombre ?? 'Línea'} marcado.`,
  }
}

/**
 * Corregir la cantidad que subió: el chequeador cuenta y la hoja decía otra cosa.
 *
 * Se corrige el producto entero, que es lo que le suben de un viaje, y la base lo reparte
 * entre las paradas: se llenan en orden y la última se queda corta.
 *
 * Se manda en **unidades**, ya sumadas las cajas y las sueltas. Antes iba en cajas y la base
 * multiplicaba, y así una línea que bajó en sueltas no se podía corregir: 20 de una caja de 24
 * no son ni una caja ni ninguna, y los decimales que harían la cuenta no cuadran (5/24 por 24
 * no es 5). Más de lo que bajó al andén la base no lo acepta, y lo que no subió se queda en el
 * andén cuando el camión sale.
 */
export async function corregirCantidad(
  orderId: string,
  sku: string,
  unidades: number,
): Promise<{ ok: true; camion: Camion } | Fail> {
  await requirePermission('despachos:administrar')

  if (!Number.isInteger(unidades) || unidades < 0) {
    return { ok: false, error: 'Escribe cuánto subió: cajas y sueltas, en números enteros.' }
  }

  const supabase = await createSupabaseServerClient()
  const { error } = await supabase.rpc('corregir_chequeo_de_producto', {
    p_order_id: orderId,
    p_sku: sku,
    p_unidades: unidades,
  })
  if (error) return fallo(error)

  return cargar(supabase, orderId)
}

/**
 * Anotar un marchamo.
 *
 * El aviso de «ese número ya salió en otro camión» se devuelve y no se lanza: un marchamo es
 * de un solo uso, así que repetido es casi siempre un dígito mal leído, pero rechazarlo
 * dejaría al chequeador con un camión que no puede cerrar por un número que tiene en la mano.
 */
export async function ponerMarchamo(
  id: string,
  codigo: string,
): Promise<{ ok: true; camion: Camion; aviso: string } | Fail> {
  await requirePermission('despachos:administrar')

  const parsed = Codigo.safeParse(codigo)
  if (!parsed.success) return { ok: false, error: 'Escribe o escanea el número del marchamo.' }

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase.rpc('poner_marchamo', {
    p_order_id: id,
    p_codigo: parsed.data,
  })
  if (error) return fallo(error)

  const puesto = data?.[0]
  const recargado = await cargar(supabase, id)
  if (!recargado.ok) return recargado

  return {
    ...recargado,
    aviso: puesto?.repetido
      ? `Ojo: el marchamo ${parsed.data} ya salió en el camión ${puesto.en_el_camion}. Queda anotado, pero revísalo.`
      : `Marchamo ${parsed.data} anotado.`,
  }
}

/**
 * Corregir el número de uno, mientras el camión no haya salido.
 *
 * Se cambia en su renglón y no se quita y se vuelve a poner: el orden de la lista es el de las
 * puertas, y moverlo de sitio sería decir que el plastiquito está en otra puerta.
 */
export async function cambiarMarchamo(
  id: string,
  viejo: string,
  nuevo: string,
): Promise<{ ok: true; camion: Camion; aviso: string } | Fail> {
  await requirePermission('despachos:administrar')

  const parsed = Codigo.safeParse(nuevo)
  if (!parsed.success) return { ok: false, error: 'Escribe el número del marchamo.' }

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase.rpc('cambiar_marchamo', {
    p_order_id: id,
    p_viejo: viejo,
    p_nuevo: parsed.data,
  })
  if (error) return fallo(error)

  const puesto = data?.[0]
  const recargado = await cargar(supabase, id)
  if (!recargado.ok) return recargado

  return {
    ...recargado,
    aviso: puesto?.repetido
      ? `Ojo: el marchamo ${parsed.data} ya salió en el camión ${puesto.en_el_camion}. Queda corregido, pero revísalo.`
      : `Marchamo corregido: ${parsed.data}.`,
  }
}

/** Quitar uno mal tecleado, mientras el camión no haya salido. */
export async function quitarMarchamo(
  id: string,
  codigo: string,
): Promise<{ ok: true; camion: Camion } | Fail> {
  await requirePermission('despachos:administrar')

  const supabase = await createSupabaseServerClient()
  const { error } = await supabase.rpc('quitar_marchamo', {
    p_order_id: id,
    p_codigo: codigo,
  })
  if (error) return fallo(error)

  return cargar(supabase, id)
}

export async function despachar(
  id: string,
  nota?: string,
): Promise<{ ok: true; camion: Camion } | Fail> {
  await requirePermission('despachos:administrar')

  const supabase = await createSupabaseServerClient()
  const { error } = await supabase.rpc('despachar', {
    p_order_id: id,
    p_forzar: Boolean(nota),
    p_nota: nota ?? undefined,
  })
  if (error) return fallo(error)

  return cargar(supabase, id)
}

type Supabase = Awaited<ReturnType<typeof createSupabaseServerClient>>

async function cargar(supabase: Supabase, id: string): Promise<{ ok: true; camion: Camion } | Fail> {
  const [
    { data: resumen, error: errorResumen },
    { data: lineas, error: errorLineas },
    { data: marchamos, error: errorMarchamos },
  ] = await Promise.all([
      supabase.from('despacho_progreso').select('*').eq('id', id).maybeSingle(),
      supabase
        .from('order_line')
        .select(
          'id, line_no, qty_base, checked_at, checked_qty_base, product(sku, name, packaging_level(code, qty_base_units)), allocation(qty_base, task(status, from_location:location!task_from_location_id_fkey(code)))',
        )
        .eq('order_id', id)
        .order('line_no'),
      supabase.rpc('marchamos_del_camion', { p_order_id: id }),
    ])

  if (errorResumen) return fallo(errorResumen)
  if (errorLineas) return fallo(errorLineas)
  // Y los marchamos: si esto falla, el camión parecería no llevar ninguno, que es lo que
  // decide si puede cerrarse. Un fallo no se puede leer como «no lleva».
  if (errorMarchamos) return fallo(errorMarchamos)
  if (!resumen) return { ok: false, error: 'Ese camión ya no existe.' }

  /*
    Las paradas se juntan por producto, en el orden en que aparecen. Todo lo que se suma va en
    unidades base, así que sumar es legítimo; `por_caja` es del producto, no de la parada, y
    por eso las tres dicen lo mismo. `arriba` se queda en nulo mientras falte chequear alguna:
    un total a medias es peor que ninguno, porque parece la cuenta buena.
  */
  const porSku = new Map<string, Producto & { chequeadas: number }>()
  for (const l of lineas ?? []) {
    const sku = l.product?.sku ?? ''
    const desde = (l.allocation ?? [])
      .map((a) => a.task?.from_location?.code)
      .filter((c): c is string => Boolean(c))
    const ya = porSku.get(sku)
    const fila = ya ?? {
      sku,
      name: l.product?.name ?? '',
      porCaja:
        Number(
          (l.product?.packaging_level ?? []).find((n) => n.code === 'CASE')?.qty_base_units ?? 1,
        ) || 1,
      lineNos: [],
      pedido: 0,
      apartado: 0,
      surtido: 0,
      chequeada: false,
      arriba: null,
      desde: [],
      chequeadas: 0,
    }

    fila.lineNos.push(l.line_no)
    fila.pedido += Number(l.qty_base)
    fila.apartado += (l.allocation ?? []).reduce((suma, a) => suma + Number(a.qty_base), 0)
    fila.surtido += (l.allocation ?? [])
      .filter((a) => a.task?.status === 'DONE')
      .reduce((suma, a) => suma + Number(a.qty_base), 0)
    if (l.checked_at !== null) fila.chequeadas += 1
    if (l.checked_qty_base !== null) fila.arriba = (fila.arriba ?? 0) + Number(l.checked_qty_base)
    fila.desde = [...new Set([...fila.desde, ...desde])]

    if (!ya) porSku.set(sku, fila)
  }

  const detalle: Producto[] = [...porSku.values()].map(({ chequeadas, ...fila }) => ({
    ...fila,
    chequeada: chequeadas === fila.lineNos.length,
    arriba: chequeadas === fila.lineNos.length ? fila.arriba : null,
    desde: [...fila.desde].sort(),
  }))

  return {
    ok: true,
    camion: {
      id,
      code: resumen.code ?? '',
      transporte: resumen.transporte,
      entregas: resumen.entregas ?? [],
      cliente: resumen.customer,
      estado: resumen.status ?? '',
      anden: resumen.anden,
      lineas: resumen.lineas ?? 0,
      pedido: Number(resumen.pedido ?? 0),
      surtido: Number(resumen.surtido ?? 0),
      pendientes: resumen.pendientes ?? 0,
      detalle,
      marchamos: marchamos ?? [],
    },
  }
}
