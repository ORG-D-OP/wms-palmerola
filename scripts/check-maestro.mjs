import { bootDb, check } from './lib/boot-db.mjs'
import { leerMaestro } from '../lib/maestro.ts'

/**
 * El maestro de materiales, de la celda del Excel a la base.
 *
 * Lo que aqui se fija es que las dos puertas —la consola y la pantalla de Datos— guarden lo
 * mismo, porque las dos traducen con `lib/maestro.ts` y guardan con `cargar_maestro`. Y que
 * se pueda recargar: el maestro se vuelve a cargar cada vez que llega uno nuevo.
 */
const db = await bootDb()
const one = async (sql, params) => (await db.query(sql, params)).rows[0]
const todas = async (sql, params) => (await db.query(sql, params)).rows
const falla = async (sql, params) =>
  db.query(sql, params).then(
    () => null,
    (e) => e.message,
  )

const usuario = async (correo, rol) => {
  const { id } = await one(`insert into auth.users (email) values ($1) returning id`, [correo])
  await db.query(
    `update profile set is_active = true, approved_at = now(), role = $2 where id = $1`,
    [id, rol],
  )
  return id
}

const jefe = await usuario('admin-maestro@ejemplo.test', 'admin')
const supervisor = await usuario('sup-maestro@ejemplo.test', 'supervisor')
const como = (id) => db.query(`select set_config('request.jwt.claim.sub', '${id}', false)`)

/** Una fila del maestro, por indice de columna. Los huecos van vacios, como en el archivo. */
const fila = (d) => {
  const r = new Array(33).fill('')
  r[0] = d.sku
  r[1] = d.nombre
  r[5] = d.sector ?? ''
  r[9] = d.grupo ?? ''
  r[18] = d.tipoCaja ?? ''
  r[20] = d.embalaje ?? ''
  r[21] = d.dun ?? ''
  r[22] = d.vida ?? ''
  r[24] = d.pesoKg ?? ''
  r[26] = d.alto ?? ''
  r[28] = d.ancho ?? ''
  r[30] = d.largo ?? ''
  r[32] = d.cajasPallet ?? ''
  return r
}

const CABECERA = new Array(33).fill('cabecera')

const HOJA = [
  CABECERA,
  fila({
    sku: '60001.1',
    nombre: 'Galleta de prueba 24g 360s',
    sector: 'Snack',
    grupo: 'Galletas',
    tipoCaja: 'Caja Carton',
    embalaje: 'Caja',
    dun: '17501234567890',
    vida: '180',
    pesoKg: '12.5',
    alto: '200',
    ancho: '300',
    largo: '400',
    cajasPallet: '40',
  }),
  fila({
    sku: '60002P1',
    nombre: 'Jabon de prueba 150g 12s',
    sector: 'Cuidado Del Hogar',
    grupo: 'Lavanderia',
    tipoCaja: 'Caja Plastico Retorno',
    embalaje: 'Charola',
    dun: '7501234-567891-2',
    pesoKg: '8',
    cajasPallet: '30',
  }),
  // Sin DUN valido, sin unidades en el nombre y sin estiba: los tres huecos a la vez.
  fila({ sku: '60003.0', nombre: 'Producto raro', sector: 'Snack', tipoCaja: 'Caja Carton' }),
]

const HOJA2 = [
  ['60009.9', 'Lo que SAP no trae todavia 50g 24s'],
  ['no-es-codigo', 'Se descarta'],
]

// ---------------------------------------------------------------------------------------
// 1. La traduccion
// ---------------------------------------------------------------------------------------

const maestro = leerMaestro(HOJA, HOJA2)

check(maestro.productos.length === 3, 'lee los tres materiales y descarta la cabecera')
check(
  maestro.productos[0].unidades === 360 && maestro.productos[0].units_label === '360s',
  'las unidades por caja salen del final del nombre',
)
check(
  maestro.productos[0].contamination_class === 'ALIMENTO' &&
    maestro.productos[1].contamination_class === 'QUIMICO',
  'el sector decide con que no se puede mezclar',
)
check(
  maestro.productos[1].dun === '75012345678912',
  'el DUN-14 con guiones se queda en digitos',
)
check(
  maestro.productos[2].dun === null && maestro.productos[2].external_barcode_hint === null,
  'sin DUN valido no se inventa ninguno',
)
check(
  maestro.productos[2].unidades === 1 && maestro.revisar.sinUnidades.length === 1,
  'el que no dice unidades queda en una, y se avisa',
)
check(
  maestro.productos[0].peso_g === 12500,
  'el peso viene en kilos aunque la columna diga gramos',
)
check(
  maestro.productos[0].peso_total_kg === 500,
  'y el pallet entero son las cajas por el peso de una',
)
check(
  maestro.corrugados.some((c) => c.is_returnable) &&
    maestro.corrugados.filter((c) => c.is_returnable).length === 1,
  'el corrugado de plastico de retorno se marca retornable',
)
check(
  maestro.categorias.filter((c) => c.parent_code === null).length === 2 &&
    maestro.categorias.filter((c) => c.parent_code !== null).length === 2,
  'cada sector es padre y cada grupo su hijo',
)
check(
  maestro.porVenir.length === 1 && maestro.porVenir[0].sku === '60009.9',
  'de la segunda hoja entra lo que es codigo, no lo demas',
)

// ---------------------------------------------------------------------------------------
// 2. Guardarlo
// ---------------------------------------------------------------------------------------

await como(supervisor)
const sinPermiso = await falla(`select cargar_maestro($1::jsonb)`, [JSON.stringify(maestro)])
check(
  sinPermiso?.includes('administrador'),
  'el maestro no lo carga un supervisor: el catalogo es de todas las bodegas',
)

await como(jefe)
const vacio = await falla(`select cargar_maestro($1::jsonb)`, [
  JSON.stringify({ ...maestro, productos: [] }),
])
check(vacio?.includes('ni un material'), 'un archivo sin materiales se rechaza entero')

const resumen = await one(`select cargar_maestro($1::jsonb) as r`, [JSON.stringify(maestro)])
check(resumen.r.productos === 3, 'guarda los tres productos')
check(resumen.r.empaques === 6, 'y sus dos empaques cada uno')
check(resumen.r.codigos === 2, 'los codigos de barras, solo los que son DUN-14')
check(resumen.r.estibas === 2, 'y la estiba solo de los que dicen cuantas cajas van')
check(resumen.r.porVenir === 1, 'mas el que SAP todavia no tiene')

const galleta = await one(
  `select p.sku, p.name, p.sector, p.contamination_class, p.shelf_life_days, p.units_label,
          p.base_code, p.variant, p.type_code, p.packaging_form_code, p.external_source,
          c.code as categoria, padre.code as sector_code
   from product p
   left join product_category c on c.id = p.category_id
   left join product_category padre on padre.id = c.parent_id
   where p.sku = '60001.1'`,
)
check(galleta.base_code === '60001' && galleta.variant === '.1', 'el SKU se parte en base y variante')
check(galleta.categoria === 'SNACK-GALLETAS' && galleta.sector_code === 'SNACK',
  'y cuelga del grupo, que cuelga del sector')
check(galleta.shelf_life_days === 180, 'la vida de anaquel entra')
check(galleta.packaging_form_code === 'CAJA', 'y la forma del empaque')
check(galleta.external_source === 'Maestro de materiales WMS', 'queda dicho de donde salio')

const caja = await one(
  `select pl.qty_base_units, pl.box_type_code, pl.length_mm, pl.width_mm, pl.height_mm,
          pl.gross_weight_g, pl.is_receipt_unit, b.code as dun
   from packaging_level pl
   join product p on p.id = pl.product_id
   left join barcode b on b.packaging_level_id = pl.id
   where p.sku = '60001.1' and pl.code = 'CASE'`,
)
check(Number(caja.qty_base_units) === 360, 'la caja lleva sus 360 unidades')
check(caja.length_mm === 400 && caja.width_mm === 300 && caja.height_mm === 200,
  'y sus medidas, cada una en su lado')
check(Number(caja.gross_weight_g) === 12500, 'y su peso en gramos')
check(caja.dun === '17501234567890', 'el DUN-14 cuelga de la caja, no del producto')

const estiba = await one(
  `select pc.cases_per_pallet, pc.total_weight_kg, pc.is_default
   from pallet_config pc join product p on p.id = pc.product_id where p.sku = '60001.1'`,
)
check(estiba.cases_per_pallet === 40 && Number(estiba.total_weight_kg) === 500,
  'la estiba son las cajas que caben y lo que pesa el pallet')

const raro = await one(
  `select (select count(*) from barcode b join packaging_level pl on pl.id = b.packaging_level_id
           where pl.product_id = p.id) as codigos,
          (select count(*) from pallet_config pc where pc.product_id = p.id) as estibas
   from product p where p.sku = '60003.0'`,
)
check(
  Number(raro.codigos) === 0 && Number(raro.estibas) === 0,
  'el que no trae codigo ni estiba queda sin ellos, no con un cero inventado',
)

const nuevo = await one(
  `select p.external_source,
          (select count(*) from packaging_level pl where pl.product_id = p.id) as empaques
   from product p where p.sku = '60009.9'`,
)
check(
  nuevo.external_source.includes('Hoja2') && Number(nuevo.empaques) === 2,
  'el que SAP no trae entra con sus dos empaques y dicho de donde salio',
)

// ---------------------------------------------------------------------------------------
// 3. Otra vez, que es como se usa
// ---------------------------------------------------------------------------------------

const antes = await one(
  `select (select count(*) from product) as productos,
          (select count(*) from packaging_level) as empaques,
          (select count(*) from barcode) as codigos,
          (select count(*) from pallet_config) as estibas,
          (select count(*) from product_category) as categorias`,
)
await one(`select cargar_maestro($1::jsonb) as r`, [JSON.stringify(maestro)])
const despues = await one(
  `select (select count(*) from product) as productos,
          (select count(*) from packaging_level) as empaques,
          (select count(*) from barcode) as codigos,
          (select count(*) from pallet_config) as estibas,
          (select count(*) from product_category) as categorias`,
)
check(
  JSON.stringify(antes) === JSON.stringify(despues),
  'cargarlo dos veces no duplica nada: es como se usa cuando llega uno nuevo',
)

// Y un maestro corregido pisa lo viejo, que es para lo que se vuelve a cargar.
const corregido = leerMaestro(
  [
    CABECERA,
    fila({
      sku: '60001.1',
      nombre: 'Galleta de prueba 24g 480s',
      sector: 'Snack',
      grupo: 'Galletas',
      tipoCaja: 'Caja Carton',
      embalaje: 'Caja',
      dun: '17501234567890',
      vida: '200',
      pesoKg: '12.5',
      cajasPallet: '45',
    }),
  ],
  [],
)
await one(`select cargar_maestro($1::jsonb) as r`, [JSON.stringify(corregido)])
const actualizado = await one(
  `select p.name, p.shelf_life_days, pl.qty_base_units, pc.cases_per_pallet
   from product p
   join packaging_level pl on pl.product_id = p.id and pl.code = 'CASE'
   join pallet_config pc on pc.product_id = p.id
   where p.sku = '60001.1'`,
)
check(
  Number(actualizado.qty_base_units) === 480 &&
    actualizado.cases_per_pallet === 45 &&
    actualizado.shelf_life_days === 200,
  'un maestro corregido pisa lo viejo: unidades, estiba y vida de anaquel',
)

check(
  (await todas(`select * from verify_ledger()`)).length === 0,
  'y el libro mayor cuadra',
)

await db.close()
