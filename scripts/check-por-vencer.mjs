import { bootDb, check } from './lib/boot-db.mjs'

/**
 * Lo que está por vencerse.
 *
 * Lo que aquí se fija es el borde, que es donde duelen las fechas: el que vence **hoy** cuenta
 * como 0 y entra, el que vence justo en el día del horizonte entra, el de un día más no, y lo
 * ya vencido entra con los días en negativo y de primero. Y que el día de «hoy» sea el de la
 * bodega y no el del servidor, que corre en UTC.
 */
const db = await bootDb()
const one = async (sql, params) => (await db.query(sql, params)).rows[0]
const todas = async (sql, params) => (await db.query(sql, params)).rows
const falla = async (sql, params) =>
  db.query(sql, params).then(
    () => null,
    (e) => e.message,
  )

const producto = async (sku, porCaja) => {
  const { id } = await one(
    `insert into product (sku, name, base_uom) values ($1, $1, 'ST') returning id`,
    [sku],
  )
  await db.query(
    `insert into packaging_level (product_id, code, qty_base_units, is_pick_unit)
     values ($1, 'CASE', $2, true)`,
    [id, porCaja],
  )
  return id
}

const huecos = await todas(
  `select id, code from location where retired_at is null order by code limit 4`,
)

/** Deja saldo con fecha de vencimiento a tantos días del día de la bodega. */
const dejar = async (hueco, product, aDias, cantidad, lote = 'L1') =>
  db.query(
    `insert into stock (location_id, product_id, lot, expiry_date, qty_base)
     values ($1, $2, $3, hoy_de_bodega() + $4::integer, $5)`,
    [hueco.id, product, lote, aDias, cantidad],
  )

const galleta = await producto('VEN-1', 12)
const jugo = await producto('VEN-2', 6)

// ---------------------------------------------------------------------------------------
// Los dos parámetros del sitio, que no son el mismo
// ---------------------------------------------------------------------------------------

const sitio = await one(`select expiry_warning_days, expiry_block_days from site`)
check(sitio.expiry_warning_days === 45, 'el horizonte de aviso arranca en 45 días')
check(
  sitio.expiry_block_days === 0,
  'y no se confunde con el margen de salida de la 0077, que sigue en cero',
)

const cero = await falla(`update site set expiry_warning_days = 0`)
check(cero !== null, 'un horizonte de cero días no se guarda: no avisaría de nada')
const demasiado = await falla(`update site set expiry_warning_days = 400`)
check(demasiado !== null, 'ni uno de más de un año')

// ---------------------------------------------------------------------------------------
// El borde: hoy entra, el día 45 entra, el 46 no, y lo vencido va de primero
// ---------------------------------------------------------------------------------------

await dejar(huecos[0], galleta, 0, 120, 'HOY')
await dejar(huecos[1], galleta, 45, 240, 'JUSTO')
await dejar(huecos[2], galleta, 46, 360, 'TARDE')
await dejar(huecos[3], jugo, -1, 60, 'AYER')

const lista = await todas(`select * from por_vencer()`)
const lotes = lista.map((f) => f.lot)

check(lotes.includes('HOY'), 'el que vence hoy sale en la lista')
check(
  lista.find((f) => f.lot === 'HOY')?.dias === 0,
  'y cuenta como 0 días, no como vencido',
)
check(lotes.includes('JUSTO'), 'el que vence justo a los 45 días también: es «menos o igual»')
check(lotes.includes('TARDE') === false, 'el de 46 días no, que está fuera del horizonte')
check(lotes[0] === 'AYER', 'lo ya vencido va de primero, que es lo que corre prisa')
check(lista[0].dias === -1, 'y lleva los días en negativo')

// ---------------------------------------------------------------------------------------
// Un lote en varios huecos es un renglón, no tres
// ---------------------------------------------------------------------------------------

await dejar(huecos[1], galleta, 0, 60, 'HOY')
await dejar(huecos[2], galleta, 0, 24, 'HOY')

const juntos = (await todas(`select * from por_vencer()`)).find((f) => f.lot === 'HOY')
check(Number(juntos.unidades) === 204, 'el mismo lote en tres huecos suma sus unidades')
check(juntos.posiciones.length === 3, 'y trae las tres posiciones en un solo renglón')
check(juntos.por_caja === 12, 'con las unidades por caja, para decirlo en cajas')

check(
  (await todas(`select * from por_vencer()`)).every((f) => f.renglones === 3),
  'cada renglón dice cuántos hay en total, para avisar cuando la pantalla recorte',
)

// ---------------------------------------------------------------------------------------
// El horizonte se puede mover desde la pantalla sin tocar el del sitio
// ---------------------------------------------------------------------------------------

const urgente = await todas(`select * from por_vencer(7)`)
check(
  urgente.map((f) => f.lot).join() === 'AYER,HOY',
  'bajarlo a 7 deja sólo lo urgente, sin cambiar el parámetro del sitio',
)

const planear = await todas(`select * from por_vencer(120)`)
check(planear.length === 4, 'subirlo a 120 trae también el de 46 días')

check(
  (await one(`select expiry_warning_days from site`)).expiry_warning_days === 45,
  'y el sitio se queda en 45: la pantalla filtra, no reconfigura',
)

// ---------------------------------------------------------------------------------------
// El día es el de la bodega, no el del servidor
// ---------------------------------------------------------------------------------------

/**
 * Postgres corre en UTC y en Honduras la medianoche UTC cae el día anterior. Comprobarlo con
 * la zona de la bodega no serviría: la mitad del día coincide con UTC y la prueba pasaría
 * sola. Con dos zonas extremas —26 horas de diferencia— las fechas locales **nunca** son la
 * misma, así que una de las dos es siempre distinta de la de UTC, a cualquier hora que corra.
 */
const diaEn = async (zona) => {
  await db.query(`update site set time_zone = $1`, [zona])
  return one(
    `select hoy_de_bodega() as bodega, (now() at time zone $1)::date as local,
            current_date as servidor`,
    [zona],
  )
}

const adelante = await diaEn('Etc/GMT-14')
const atras = await diaEn('Etc/GMT+12')

check(
  adelante.bodega.getTime() === adelante.local.getTime() &&
    atras.bodega.getTime() === atras.local.getTime(),
  'el día de hoy sale del reloj del sitio',
)
check(
  adelante.bodega.getTime() !== atras.bodega.getTime(),
  'y cambia con él: dos zonas distintas dan días distintos',
)
check(
  adelante.bodega.getTime() !== adelante.servidor.getTime() ||
    atras.bodega.getTime() !== atras.servidor.getTime(),
  'así que no es el día del servidor: con una de las dos zonas no coincide nunca',
)

/** Y el borde se mueve con el reloj: lo que vence el día de la bodega sigue contando 0. */
for (const zona of ['Etc/GMT-14', 'Etc/GMT+12', 'America/Tegucigalpa']) {
  await db.query(`update site set time_zone = $1`, [zona])
  await db.query(`delete from stock`)
  await dejar(huecos[0], galleta, 0, 10, 'BORDE')
  const [fila] = await todas(`select * from por_vencer()`)
  check(fila?.dias === 0, `en ${zona}, lo que vence el día de la bodega cuenta 0 días`)
}
