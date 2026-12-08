import { bootDb, check } from './lib/boot-db.mjs'

/**
 * Los marchamos del camion que llega.
 *
 * Al reves que en despacho, aqui **no son obligatorios**: el marchamo del camion que entra lo
 * puso quien cargo, y nadie sabe todavia si todos los camiones traen. La caja esta en
 * pantalla para anotarlos y el camion se cierra con ellos o sin ellos.
 *
 * Y son los mismos plastiquitos que en despacho: la tira blanca que se teclea y el perno
 * verde que se escanea. Por eso el numero se guarda tal como viene, con sus ceros delante.
 */
const db = await bootDb()
const one = async (sql, params) => (await db.query(sql, params)).rows[0]
const todas = async (sql, params) => (await db.query(sql, params)).rows
const falla = async (sql, params) =>
  db.query(sql, params).then(
    () => null,
    (e) => e.message,
  )

const gente = async (email, rol) => {
  const { id } = await one(`insert into auth.users (email) values ($1) returning id`, [email])
  await db.query(
    `update profile set is_active = true, approved_at = now(), role = $2, full_name = $3
     where id = $1`,
    [id, rol, email.split('@')[0]],
  )
  return id
}
const como = (id) => db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [id])

const ana = await gente('ana@ejemplo.test', 'chequeador')
const operario = await gente('aux@ejemplo.test', 'auxiliar')
await como(ana)

const { id: doc } = await one(
  `insert into inbound_doc (pedido, status) values ('PED-700', 'RECEIVING') returning id`,
)

// --- los dos formatos, tal como vienen impresos -----------------------------------------

const tira = await one(`select * from poner_marchamo_de_ingreso($1, '105907')`, [doc])
check(tira.repetido === false, 'la tira blanca se anota tecleada')

const perno = await one(`select * from poner_marchamo_de_ingreso($1, '000441')`, [doc])
check(perno.repetido === false, 'y el perno verde, escaneado')

const guardados = await todas(`select * from marchamos_del_ingreso($1)`, [doc])
check(
  guardados.map((m) => m.codigo).join(' ') === '105907 000441',
  'se guardan tal como vienen, con los ceros delante y en el orden en que se pusieron',
)
check(guardados[0].puso === 'ana', 'con quien los anoto')
check(
  /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/.test(guardados[0].cuando),
  'y la hora del reloj de la bodega',
)

// Los ceros importan: 000441 y 441 son dos plastiquitos distintos.
const sinCeros = await one(`select * from poner_marchamo_de_ingreso($1, '441')`, [doc])
check(sinCeros.repetido === false, '441 no es el mismo marchamo que 000441')

// --- hasta tres, igual que en despacho ---------------------------------------------------

const cuarto = await falla(`select * from poner_marchamo_de_ingreso($1, '105908')`, [doc])
check(cuarto?.includes('hasta 3 marchamos'), 'y no pasa de tres')

const repetido = await falla(`select * from poner_marchamo_de_ingreso($1, '105907')`, [doc])
check(repetido?.includes('ya está anotado'), 'el mismo no se cuenta dos veces')

// --- no es obligatorio: el camion se cierra sin ninguno ---------------------------------

const { id: pelado } = await one(
  `insert into inbound_doc (pedido, status) values ('PED-701', 'RECEIVING') returning id`,
)
await db.query(`update inbound_doc set status = 'CLOSED' where id = $1`, [pelado])
check(
  (await one(`select status from inbound_doc where id = $1`, [pelado])).status === 'CLOSED',
  'un camion sin marchamos se cierra igual: aqui no son obligatorios',
)

// --- y una vez cerrado, no se tocan -----------------------------------------------------

await db.query(`update inbound_doc set status = 'CLOSED' where id = $1`, [doc])
const tarde = await falla(`select * from poner_marchamo_de_ingreso($1, '105909')`, [doc])
check(tarde?.includes('ya se cerró'), 'al camion cerrado no se le añaden marchamos')
const noQuita = await falla(`select quitar_marchamo_de_ingreso($1, '105907')`, [doc])
check(noQuita?.includes('ya se cerró'), 'ni se le quitan')

// --- el mismo numero en otro camion avisa, mirando los dos lados ------------------------

const { id: otro } = await one(
  `insert into inbound_doc (pedido, status) values ('PED-702', 'RECEIVING') returning id`,
)
const aviso = await one(`select * from poner_marchamo_de_ingreso($1, '105907')`, [otro])
check(aviso.repetido === true, 'un numero que ya entro en otro camion avisa')
check(aviso.en_el_camion === 'PED-700', 'y dice en cual')

// Y tambien mira los de despacho, porque los plastiquitos son los mismos.
const { id: anden } = await one(`select id from dock_door where code = 'AND-05'`)
const { id: salida } = await one(
  `insert into sales_order (code, transporte, status, dock_door_id)
   values ('T-777', 'T-777', 'RELEASED', $1) returning id`,
  [anden],
)
await one(`select * from poner_marchamo($1, '999111')`, [salida])
const { id: tercero } = await one(
  `insert into inbound_doc (pedido, status) values ('PED-703', 'RECEIVING') returning id`,
)
const cruzado = await one(`select * from poner_marchamo_de_ingreso($1, '999111')`, [tercero])
check(
  cruzado.repetido === true && cruzado.en_el_camion === 'T-777',
  'y avisa aunque el numero se haya usado en un despacho: son los mismos plastiquitos',
)

// --- quitar uno mal tecleado ------------------------------------------------------------

await one(`select quitar_marchamo_de_ingreso($1, '999111')`, [tercero])
check(
  (await todas(`select * from marchamos_del_ingreso($1)`, [tercero])).length === 0,
  'un numero mal tecleado se quita mientras el camion este abierto',
)

// --- permisos ---------------------------------------------------------------------------

await como(operario)
const sinPermiso = await falla(`select * from poner_marchamo_de_ingreso($1, 'X-1')`, [otro])
check(sinPermiso?.includes('chequeador'), 'el marchamo lo anota el chequeador, no el auxiliar')

check(
  (
    await one(
      `select has_table_privilege('authenticated', 'ingreso_marchamo', 'update') as puede`,
    )
  ).puede === false,
  'y por la API no se puede reescribir un marchamo anotado',
)

await db.close()
