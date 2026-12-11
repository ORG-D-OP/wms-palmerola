/**
 * El maestro de materiales, traducido.
 *
 * Esto es lo que antes vivía dentro de `scripts/cargar-maestro.mjs`: pasar las columnas del
 * Excel a productos, empaques, códigos de barras y estiba. Vive aquí porque lo usan **los
 * dos** caminos —la consola y la pantalla de Datos—, y porque la única forma de que no se
 * desvíen es que sea el mismo archivo. Guardar ya no se hace aquí: de eso se encarga
 * `cargar_maestro` en la base, en una sola transacción.
 *
 * No toca disco ni red: entran filas de celdas y sale lo que la base espera.
 */

/**
 * Las columnas del maestro, por índice. Los rótulos de unidad del archivo están corridos y
 * no se pueden creer: la columna de peso dice «G» y los valores van de 1.09 a 30.08, que
 * son kilogramos (una caja de 12 litros pesa 12.02). Las medidas sí son milímetros.
 */
const COL = {
  material: 0,
  nombre: 1,
  sector: 5,
  grupoExterno: 9,
  tipoCaja: 18,
  tipoEmbalaje: 20,
  dun14: 21,
  vidaAnaquel: 22,
  pesoBrutoKg: 24,
  altoMm: 26,
  anchoMm: 28,
  largoMm: 30,
  cajasPorPallet: 32,
} as const

/** El sector define con qué no se puede mezclar un producto en el mismo carril. */
const CONTAMINACION: Record<string, string> = {
  Bebidas: 'ALIMENTO',
  Snack: 'ALIMENTO',
  Savoury: 'ALIMENTO',
  'Grasas y Aceites': 'ALIMENTO',
  'Cuidado Del Hogar': 'QUIMICO',
  Ambientales: 'AROMATICO',
  'Cuidado Personal': 'NO_ALIMENTO',
}

const FORMA: Record<string, string> = { Caja: 'CAJA', Charola: 'CHAROLA', Fardo: 'FARDO' }

export const ORIGEN = 'Maestro de materiales WMS'

const limpio = (v: unknown) =>
  String(v ?? '')
    .replace(/\s+/g, ' ')
    .trim()

const entero = (v: unknown) => {
  const n = parseInt(String(v).replace(/[^\d-]/g, ''), 10)
  return Number.isFinite(n) && n > 0 ? n : null
}

const numero = (v: unknown) => {
  const n = Number(String(v).replace(',', '.'))
  return Number.isFinite(n) && n > 0 ? n : null
}

/** Código estable y corto para un catálogo que en el maestro viene como texto libre. */
const slug = (texto: string) =>
  limpio(texto)
    .toUpperCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 24)

/**
 * Cuántas unidades vendibles trae la caja. Viene al final del nombre: «12s», «240s», «30´s»,
 * «20's» y alguna sin la s. Es el único lugar del maestro donde está, y cuadra con el peso
 * bruto: 12 x 1 L pesa 12.02 kg.
 */
const unidadesPorCaja = (nombre: string) =>
  entero(limpio(nombre).match(/(\d+)\s*(?:[´'’]?s)?$/i)?.[1])

/** La etiqueta de unidades tal como la escribe el maestro, para enseñarla igual. */
const etiqueta = (nombre: string) => limpio(nombre).match(/(\d+\s*[´'’]?s)$/i)?.[1] ?? null

/** El DUN-14 llega de dos formas: 14 dígitos seguidos o con guiones. Sólo cuentan dígitos. */
const dun14 = (v: unknown) => {
  const d = String(v ?? '').replace(/\D/g, '')
  return d.length === 14 ? d : null
}

const esOferta = (nombre: string, tipoCaja: string) =>
  /oferta|holiday|promo|weekly\s*pack/i.test(`${nombre} ${tipoCaja}`)

export type Corrugado = { code: string; name: string; is_returnable: boolean }
export type Categoria = { code: string; name: string; parent_code: string | null }

export type ProductoDelMaestro = {
  sku: string
  base_code: string
  variant: string | null
  name: string
  sector: string | null
  units_label: string | null
  categoria_code: string | null
  contamination_class: string | null
  shelf_life_days: number | null
  type_code: string
  packaging_form_code: string | null
  external_barcode_hint: string | null
  box_type_code: string | null
  unidades: number
  largo_mm: number | null
  ancho_mm: number | null
  alto_mm: number | null
  peso_g: number | null
  dun: string | null
  cajas_pallet: number | null
  peso_total_kg: number | null
}

export type ProductoPorVenir = {
  sku: string
  base_code: string
  variant: string | null
  name: string
  units_label: string | null
  unidades: number
}

export type Maestro = {
  corrugados: Corrugado[]
  categorias: Categoria[]
  productos: ProductoDelMaestro[]
  porVenir: ProductoPorVenir[]
  /** Lo que conviene mirar después de cargar. No lo necesita la base. */
  revisar: {
    sinUnidades: string[]
    sinDun: string[]
    compartidosEntreVariantes: number
    conflictosDeVerdad: number
  }
}

/**
 * `filas` es la hoja del maestro con su cabecera; `porVenir`, la hoja de los códigos que la
 * empresa ya usa y SAP todavía no trae.
 */
export function leerMaestro(filas: string[][], porVenirCrudas: string[][] = []): Maestro {
  const datos = filas
    .slice(1)
    .map((r) => ({
      sku: limpio(r[COL.material]),
      nombre: limpio(r[COL.nombre]),
      sector: limpio(r[COL.sector]),
      grupo: limpio(r[COL.grupoExterno]),
      tipoCaja: limpio(r[COL.tipoCaja]),
      embalaje: limpio(r[COL.tipoEmbalaje]),
      dun: dun14(r[COL.dun14]),
      dunCrudo: limpio(r[COL.dun14]),
      vida: entero(r[COL.vidaAnaquel]),
      pesoKg: numero(r[COL.pesoBrutoKg]),
      alto: entero(r[COL.altoMm]),
      ancho: entero(r[COL.anchoMm]),
      largo: entero(r[COL.largoMm]),
      cajasPallet: entero(r[COL.cajasPorPallet]),
    }))
    .filter((f) => f.sku)

  const sinUnidades: string[] = []

  const productos: ProductoDelMaestro[] = datos.map((f) => {
    const unidades = unidadesPorCaja(f.nombre)
    if (!unidades) sinUnidades.push(f.sku)
    return {
      sku: f.sku,
      base_code: f.sku.slice(0, 5),
      variant: f.sku.slice(5) || null,
      name: f.nombre,
      sector: f.sector || null,
      units_label: etiqueta(f.nombre),
      categoria_code: f.grupo ? `${slug(f.sector)}-${slug(f.grupo)}` : slug(f.sector) || null,
      contamination_class: CONTAMINACION[f.sector] ?? null,
      shelf_life_days: f.vida,
      type_code: esOferta(f.nombre, f.tipoCaja) ? 'OFERTA' : 'NORMAL',
      packaging_form_code: FORMA[f.embalaje] ?? null,
      external_barcode_hint: f.dun ? null : f.dunCrudo || null,
      box_type_code: f.tipoCaja ? slug(f.tipoCaja) : null,
      unidades: unidades ?? 1,
      largo_mm: f.largo,
      ancho_mm: f.ancho,
      alto_mm: f.alto,
      // El maestro rotula el peso como gramos y trae kilogramos.
      peso_g: f.pesoKg ? Math.round(f.pesoKg * 1000) : null,
      dun: f.dun,
      cajas_pallet: f.cajasPallet,
      peso_total_kg:
        f.pesoKg && f.cajasPallet ? Number((f.pesoKg * f.cajasPallet).toFixed(2)) : null,
    }
  })

  const nombrePorCaja = new Map(datos.filter((f) => f.tipoCaja).map((f) => [f.tipoCaja, f]))
  const corrugados: Corrugado[] = [...nombrePorCaja.keys()].map((nombre) => ({
    code: slug(nombre),
    name: nombre,
    is_returnable: /retorno|plastico/i.test(nombre),
  }))

  const categorias: Categoria[] = []
  const vistas = new Set<string>()
  for (const f of datos) {
    if (!f.sector) continue
    const padre = slug(f.sector)
    if (!vistas.has(padre)) {
      vistas.add(padre)
      categorias.push({ code: padre, name: f.sector, parent_code: null })
    }
    if (!f.grupo) continue
    const hijo = `${padre}-${slug(f.grupo)}`
    if (!vistas.has(hijo)) {
      vistas.add(hijo)
      categorias.push({ code: hijo, name: f.grupo, parent_code: padre })
    }
  }

  const delMaestro = new Set(productos.map((p) => p.sku))
  const porVenir: ProductoPorVenir[] = porVenirCrudas
    .map((r) => ({ sku: limpio(r[0]), nombre: limpio(r[1]) }))
    .filter((f) => /^\d/.test(f.sku) && f.nombre && !delMaestro.has(f.sku))
    .map((f) => ({
      sku: f.sku,
      base_code: f.sku.slice(0, 5),
      variant: f.sku.slice(5) || null,
      name: f.nombre,
      units_label: etiqueta(f.nombre),
      unidades: unidadesPorCaja(f.nombre) ?? 1,
    }))

  const porDun = new Map<string, ProductoDelMaestro[]>()
  for (const p of productos) {
    if (!p.dun) continue
    if (!porDun.has(p.dun)) porDun.set(p.dun, [])
    porDun.get(p.dun)!.push(p)
  }
  const compartidos = [...porDun.values()].filter((v) => v.length > 1)
  const conflictos = compartidos.filter((v) => new Set(v.map((p) => p.base_code)).size > 1)

  return {
    corrugados,
    categorias,
    productos,
    porVenir,
    revisar: {
      sinUnidades,
      sinDun: productos.filter((p) => !p.dun).map((p) => p.sku),
      compartidosEntreVariantes: compartidos.length - conflictos.length,
      conflictosDeVerdad: conflictos.length,
    },
  }
}
