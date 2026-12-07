import { bootDb, check } from './lib/boot-db.mjs'

/**
 * La existencia sumada por producto, con filtros.
 *
 * Lo que aqui se fija: que suma por producto y no por renglon, que las tres cantidades cuadran
 * entre si, y sobre todo que **los filtros se aplican al quant antes de sumar**. Esa es la
 * trampa de este tipo de consulta: filtrar despues de sumar devuelve el total del producto
 * entero por el hecho de tener un lote que cumple, y entonces «lo que vence este mes en F1» es
 * un numero que no significa nada.
 */
const db = await bootDb()
const one = async (sql, params) => (await db.query(sql, params)).rows[0]
const todas = async (sql, params) => (await db.query(sql, params)).rows

const { id: jefe } = await one(
  `insert into auth.users (email) values ('jefe@ejemplo.test') returning id`,
)
await db.query(
  `update profile set is_active = true, approved_at = now(), role = 'supervisor' where id = '${jefe}'`,
)
await db.query(`select set_config('request.jwt.claim.sub', '${jefe}', false)`)

const { hoy } = await one(`select hoy_de_bodega() as hoy`)

const { id: producto } = await one(
  `insert into product (sku, name, base_uom) values ('P-GALLETA', 'Galleta de soda', 'ST')
   returning id`,
)
await one(
  `insert into packaging_level (product_id, code, qty_base_units) values ($1, 'CASE', 24)
   returning id`,
  [producto],
)
const { id: otro } = await one(
  `insert into product (sku, name, base_uom) values ('P-ACEITE', 'Aceite', 'ST') returning id`,
)

// Dos sitios de piso en F1 y uno de rack en R-SNK: con eso se puede comprobar que el filtro de
// zona y el de piso/rack recortan de verdad.
await one(`select reasignar_area_por_codigo('F1-001-11', 'PICKING') as n`)
const { id: piso1 } = await one(`select id from location where code = 'F1-001-11'`)
const { id: piso2 } = await one(`select id from location where code = 'F1-001-10'`)
const { id: rack } = await one(`select id from location where code = 'R-SNK-L01-B01-N1-P1'`)

const poner = (location, qty, lot, vence) =>
  one(
    `select post_movement('RECEIPT'::movement_type, $1::uuid, $2::numeric, null, $3::uuid, null,
       $4::text, $5::date)`,
    [producto, qty, location, lot, vence],
  )

// 240 unidades en dos sitios de piso y 480 en el rack. Un lote ya vencido, uno que vence hoy y
// uno lejano: los tres casos que el filtro de vencimiento tiene que distinguir.
await poner(piso1, 240, 'VIEJO', '2026-01-10')
await poner(piso2, 240, 'HOY', hoy)
await poner(rack, 480, 'LEJANO', '2027-12-31')

const resumen = (args = {}) =>
  todas(
    `select * from existencia_resumen(
       p_texto => $1, p_zona => $2, p_clase => $3, p_donde => $4, p_vence_en => $5, p_solo => $6)`,
    [
      args.texto ?? null,
      args.zona ?? null,
      args.clase ?? null,
      args.donde ?? null,
      args.vence ?? null,
      args.solo ?? null,
    ],
  )

// --- suma por producto ----------------------------------------------------------------------

const todo = await resumen()
check(todo.length === 1, `un producto con existencia es un renglon (salieron ${todo.length})`)

const galleta = todo[0]
check(Number(galleta.unidades) === 960, `suma los tres sitios: 960 (${galleta.unidades})`)
check(galleta.posiciones === 3, `y cuenta sus posiciones: 3 (${galleta.posiciones})`)
check(galleta.lotes === 3, `y sus lotes: 3 (${galleta.lotes})`)
check(Number(galleta.por_caja) === 24, 'trae las unidades por caja, para decirlo en cajas')
check(galleta.clase === 'C', 'sin pronostico la clase es C, no un hueco')
// En fecha, no en texto: por HTTPS la fecha llega como «2026-01-10» y aqui el controlador la
// convierte a Date, asi que comparar cadenas falla por el tipo y no por el dato.
const soloElDia = (valor) => new Date(valor).toISOString().slice(0, 10)
check(
  soloElDia(galleta.proximo) === '2026-01-10',
  `y el vencimiento mas proximo de todos sus lotes (${soloElDia(galleta.proximo)})`,
)

// El producto sin existencia no sale: una lista de inventario con renglones en cero es ruido.
check(
  !todo.some((f) => f.product_id === otro),
  'el producto sin existencia no sale en la lista',
)

// --- las tres cantidades --------------------------------------------------------------------

await db.query(`update stock set qty_allocated = 120 where location_id = $1`, [rack])
const conApartado = (await resumen())[0]
check(Number(conApartado.apartadas) === 120, `lo apartado se suma aparte (${conApartado.apartadas})`)
check(
  Number(conApartado.disponibles) === 840,
  `y el disponible es la existencia menos lo apartado: 840 (${conApartado.disponibles})`,
)

const soloApartado = await resumen({ solo: 'apartado' })
check(
  soloApartado.length === 1 && Number(soloApartado[0].unidades) === 480,
  `«con apartado» deja solo el renglon que lo tiene: 480 (${soloApartado[0]?.unidades})`,
)

// --- el filtro recorta antes de sumar -------------------------------------------------------

const enF1 = await resumen({ zona: 'F1' })
check(
  enF1.length === 1 && Number(enF1[0].unidades) === 480,
  `filtrar por zona suma solo lo de esa zona: 480 en F1 (${enF1[0]?.unidades})`,
)
check(enF1[0].posiciones === 2, `y cuenta solo sus posiciones: 2 (${enF1[0]?.posiciones})`)

const enPiso = await resumen({ donde: 'piso' })
check(
  Number(enPiso[0].unidades) === 480,
  `«piso» deja fuera el rack: 480 (${enPiso[0]?.unidades})`,
)
const enRack = await resumen({ donde: 'rack' })
check(
  Number(enRack[0].unidades) === 480 && enRack[0].posiciones === 1,
  `y «rack» deja fuera el piso: 480 en una posicion (${enRack[0]?.unidades})`,
)

// --- vencimiento, con el reloj de la bodega -------------------------------------------------

const vencido = await resumen({ solo: 'vencido' })
check(
  Number(vencido[0].unidades) === 240 && vencido[0].lotes === 1,
  `«vencido» es solo el lote que ya paso: 240 (${vencido[0]?.unidades})`,
)

// El que vence hoy no esta vencido. Se mide con `hoy_de_bodega()` y no con `current_date`: el
// servidor vive en UTC y de noche en Honduras alla ya es manana, asi que con la fecha cruda un
// lote se declararia vencido medio dia antes.
check(
  Number(vencido[0].unidades) === 240,
  'el lote que vence hoy todavia no esta vencido, que es lo que dice el reloj de la bodega',
)

const en30 = await resumen({ vence: 30 })
check(
  Number(en30[0].unidades) === 480 && en30[0].lotes === 2,
  `«vence en 30 dias» trae el vencido y el de hoy, no el lejano: 480 (${en30[0]?.unidades})`,
)

// --- texto ----------------------------------------------------------------------------------

check((await resumen({ texto: 'galle' })).length === 1, 'se encuentra por un pedazo del nombre')
check((await resumen({ texto: 'P-GALL' })).length === 1, 'y por un pedazo del SKU')
check((await resumen({ texto: 'tornillo' })).length === 0, 'y lo que no existe no devuelve nada')

// --- el total, para avisar del tope --------------------------------------------------------

await poner(piso1, 24, 'VIEJO', '2026-01-10')
const dos = await resumen()
check(
  dos[0].renglones === dos.length,
  `«renglones» dice cuantos productos cumplen (${dos[0]?.renglones} de ${dos.length})`,
)

await db.close()
