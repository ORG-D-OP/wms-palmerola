import { bootDb, check } from './lib/boot-db.mjs'

/**
 * Un camion que empieza un chequeador y termina otro.
 *
 * Pasa todos los dias: Ana chequea medio camion, se va, y Beto lo termina. Lo que no puede
 * pasar es que el camion entero quede a nombre de Ana. Cuando manana aparezca un faltante en
 * la linea que chequeo Beto, el que va a tener que explicarlo es Beto, y el sistema tiene que
 * decir que fue el.
 *
 * Aqui se fija linea por linea quien queda, y tambien el caso que no estaba cubierto: que
 * pasa cuando el segundo corrige la cantidad de una linea que marco el primero.
 */
const db = await bootDb()
const one = async (sql, params) => (await db.query(sql, params)).rows[0]
const todas = async (sql, params) => (await db.query(sql, params)).rows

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
const beto = await gente('beto@ejemplo.test', 'chequeador')
const jefe = await gente('jefe@ejemplo.test', 'supervisor')

await como(jefe)

const { id: anden } = await one(`select id from dock_door where code = 'AND-05'`)
await one(`select reasignar_area_por_codigo('F1-001-11', 'PICKING') as n`)
const { id: posicion } = await one(`select id from location where code = 'F1-001-11'`)

const productos = {}
for (const [sku, nombre] of [
  ['P-1', 'Galleta'],
  ['P-2', 'Tostada'],
  ['P-3', 'Sopa'],
]) {
  const { id } = await one(
    `insert into product (sku, name, base_uom) values ($1, $2, 'ST') returning id`,
    [sku, nombre],
  )
  await one(
    `insert into packaging_level (product_id, code, qty_base_units) values ($1, 'CASE', 24)`,
    [id],
  )
  await one(
    `select post_movement('RECEIPT'::movement_type, $1::uuid, 480::numeric, null, $2::uuid)`,
    [id, posicion],
  )
  productos[sku] = id
}

const { id: camion } = await one(
  `insert into sales_order (code, customer, transporte, status, dock_door_id)
   values ('T-900', 'Pulperia', 'T-900', 'DRAFT', $1) returning id`,
  [anden],
)
let linea = 0
for (const sku of ['P-1', 'P-2', 'P-3']) {
  linea += 1
  await one(
    `insert into order_line (order_id, line_no, product_id, qty_base) values ($1, $2, $3, 48)`,
    [camion, linea, productos[sku]],
  )
}
await one(`select release_order($1)`, [camion])

for (const t of await todas(
  `select t.id from task t
   join allocation a on a.task_id = t.id
   join order_line l on l.id = a.order_line_id
   where l.order_id = $1 and t.status <> 'DONE'`,
  [camion],
)) {
  await db.query(`update task set status = 'IN_PROGRESS', assigned_to = $2 where id = $1`, [t.id, jefe])
  const { sku } = await one(
    `select p.sku from task t
     join allocation a on a.task_id = t.id
     join order_line l on l.id = a.order_line_id
     join product p on p.id = l.product_id
     where t.id = $1`,
    [t.id],
  )
  await one(`select * from complete_pick($1, $2, 2::numeric)`, [t.id, sku])
}

const quienes = async () =>
  Object.fromEntries(
    (
      await todas(
        `select l.line_no, coalesce(p.full_name, '-') as quien
         from order_line l left join profile p on p.id = l.checked_by
         where l.order_id = $1 order by l.line_no`,
        [camion],
      )
    ).map((f) => [f.line_no, f.quien]),
  )

// --- Ana chequea las dos primeras y se va ------------------------------------------------

await como(ana)
await one(`select * from verificar_linea($1, 'P-1')`, [camion])
await one(`select * from verificar_linea($1, 'P-2')`, [camion])

// --- Beto llega y termina la tercera -----------------------------------------------------

await como(beto)
await one(`select * from verificar_linea($1, 'P-3')`, [camion])

const dueno = await quienes()
check(dueno[1] === 'ana' && dueno[2] === 'ana', 'las dos que chequeo Ana quedan a su nombre')
check(
  dueno[3] === 'beto',
  'y la que termino Beto queda a nombre de Beto, no del que empezo el camion',
)

// --- Volver a escanear algo de Ana no se lo quita --------------------------------------

const repetida = await one(`select * from verificar_linea($1, 'P-1')`, [camion])
check(repetida.ya_estaba === true, 'volver a escanear una linea ya chequeada avisa')
check(
  (await quienes())[1] === 'ana',
  'y no le cambia el dueno: el que la chequeo fue Ana, aunque Beto la escanee despues',
)

// --- Corregir la cantidad de una linea ajena -------------------------------------------

const { id: lineaDeAna } = await one(
  `select id from order_line where order_id = $1 and line_no = 1`,
  [camion],
)
await one(`select corregir_chequeo_en_unidades($1, 24::numeric)`, [lineaDeAna])

check(
  (await quienes())[1] === 'ana',
  'corregir la cantidad no le quita la linea a quien la chequeo',
)
check(
  (await one(`select corregido_by is not null as hay from order_line where id = $1`, [lineaDeAna]))
    .hay === true,
  'pero queda anotado que alguien corrigio esa cantidad',
)
check(
  (
    await one(
      `select p.full_name as quien from order_line l join profile p on p.id = l.corregido_by
       where l.id = $1`,
      [lineaDeAna],
    )
  ).quien === 'beto',
  'y quien fue: el numero que no cuadre manana es de Beto, no de Ana',
)

// --- Y el historico dice los dos nombres ------------------------------------------------

await como(ana)
await one(`select * from poner_marchamo($1, '4418293')`, [camion])
await como(jefe)
await one(`select despachar($1, false, 'una linea bajo a la mitad')`, [camion])

const fila = (await todas(`select * from historico_de_despachos(null, null, null, null)`))[0]
check(
  fila.chequeo.includes('ana') && fila.chequeo.includes('beto'),
  'el historico nombra a los dos chequeadores, no solo al primero',
)

const detalle = await todas(`select * from detalle_de_despacho($1)`, [camion])
check(
  detalle.find((l) => l.linea === 1)?.chequeo === 'ana' &&
    detalle.find((l) => l.linea === 3)?.chequeo === 'beto',
  'y el detalle dice linea por linea quien fue',
)
check(
  detalle.find((l) => l.linea === 1)?.corrigio === 'beto',
  'y quien corrigio la cantidad, que es otra firma distinta',
)

await db.close()
