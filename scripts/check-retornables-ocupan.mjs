import { bootDb, check } from './lib/boot-db.mjs'

/**
 * El corrugado ocupa su posicion, y el tablero lo tiene que decir.
 *
 * El tablero decia «Corrugado y pallet de retorno: 0 de 11» mientras Retornables enseñaba
 * cinco posiciones con cosa adentro. Las dos leian bien su propia fuente: `area_occupancy`
 * cuenta por `stock`, y los retornables viven en `returnable_count` desde la 0037.
 */
const db = await bootDb()
const one = async (sql, params) => (await db.query(sql, params)).rows[0]

const { id: jefe } = await one(
  `insert into auth.users (email) values ('jefe@ejemplo.test') returning id`,
)
await db.query(
  `update profile set is_active = true, approved_at = now(), role = 'admin' where id = $1`,
  [jefe],
)
await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [jefe])

// Una posicion de retornables, como las marca el jefe en Areas.
await one(`select reasignar_area_por_codigo('F1-002-01', 'RETORNABLES') as n`)
await db.query(
  `update location set usage_code = (select code from location_usage where not holds_product limit 1)
   where code = 'F1-002-01'`,
)

const ocupadas = async () =>
  Number((await one(`select ocupadas from area_occupancy where code = 'RETORNABLES'`)).ocupadas)

const antes = await ocupadas()

const { id: posicion } = await one(`select id from location where code = 'F1-002-01'`)
await db.query(
  `insert into returnable_count (location_id, qty) values ($1, 240)
   on conflict (location_id) do update set qty = 240`,
  [posicion],
)

check(
  (await ocupadas()) === antes + 1,
  'la posicion con corrugado cuenta como ocupada en el tablero, aunque no tenga existencia',
)

await db.query(`update returnable_count set qty = 0 where location_id = $1`, [posicion])
check(
  (await ocupadas()) === antes,
  'y en cuanto se vacia deja de contar: cero no es tener algo',
)

// Y lo de siempre no se mueve: una posicion de producto se sigue contando por su existencia.
const almacen = await one(
  `select total, ocupadas from area_occupancy where code = 'ALMACEN'`,
)
check(
  Number(almacen.ocupadas) === 0 && Number(almacen.total) > 0,
  'el almacen sin existencia sigue en cero: esto no infla ninguna otra area',
)

await db.close()
