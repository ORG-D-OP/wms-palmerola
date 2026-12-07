import { bootDb, check } from './lib/boot-db.mjs'

/**
 * Los camiones que hay en un anden.
 *
 * Esto se escribio por una queja concreta: con dos camiones abiertos, uno en el anden 5 y otro
 * en el 7, el chequeador no podia pasar de uno al otro. `despacho_en_curso()` devuelve uno
 * solo, y para llegar al segundo habia que saberse su numero de transporte de memoria.
 *
 * Lo que aqui se fija:
 *
 *  1. Los dos camiones salen, cada uno en su anden.
 *  2. La lista es **del anden y no de la persona**: el camion que abrio otro sale igual, y con
 *     su nombre, porque lo que uno deja a medias lo sigue el que entra.
 *  3. El camion que ya salio no sale, y el borrador tampoco: la lista es de los que cargan.
 *  4. Cada renglon trae con que decidir sin abrirlo: lineas, chequeadas, surtido abierto y
 *     marchamos.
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

const { id: producto } = await one(
  `insert into product (sku, name, base_uom) values ('P-1', 'Galleta', 'ST') returning id`,
)
await one(`insert into packaging_level (product_id, code, qty_base_units) values ($1, 'CASE', 24)`, [
  producto,
])
await one(`select reasignar_area_por_codigo('F1-001-11', 'PICKING') as n`)
const { id: posicion } = await one(`select id from location where code = 'F1-001-11'`)

/** Un camion abierto en un anden, con una linea de dos cajas. */
async function camionEn(code, anden) {
  const { id: puerta } = await one(`select id from dock_door where code = $1`, [anden])
  const { id } = await one(
    `insert into sales_order (code, customer, transporte, status, dock_door_id)
     values ($1, 'Pulperia', $1, 'DRAFT', $2) returning id`,
    [code, puerta],
  )
  await one(`insert into order_line (order_id, line_no, product_id, qty_base) values ($1, 1, $2, 48)`, [
    id,
    producto,
  ])
  await one(
    `select post_movement('RECEIPT'::movement_type, $1::uuid, 480::numeric, null, $2::uuid)`,
    [producto, posicion],
  )
  await one(`select release_order($1)`, [id])
  return id
}

await camionEn('T-500', 'AND-05')
const enSiete = await camionEn('T-700', 'AND-07')

// --- 1. los dos salen, cada uno en su anden ---------------------------------------------

const todos = await todas(`select * from camiones_en_despacho(null)`)
check(todos.length === 2, 'los dos camiones abiertos salen, sin pedir anden')
check(
  todos.find((c) => c.transporte === 'T-500')?.anden === 'AND-05' &&
    todos.find((c) => c.transporte === 'T-700')?.anden === 'AND-07',
  'y cada uno con el anden en el que esta',
)

check(
  (await todas(`select * from camiones_en_despacho('AND-05')`)).length === 1 &&
    (await todas(`select * from camiones_en_despacho('AND-05')`))[0].transporte === 'T-500',
  'pidiendo un anden sale solo el de ese anden',
)
check(
  (await todas(`select * from camiones_en_despacho('AND-01')`)).length === 0,
  'y un anden sin camiones devuelve la lista vacia, no los de los demas',
)

// --- 2. la lista es del anden, no de quien pregunta -------------------------------------

// El camion lo abrio el jefe. Ana entra y tiene que verlo igual: si no, el que llega al turno
// siguiente no puede continuar lo que dejo el anterior, que es justo lo que se pide.
await como(ana)
check(
  (await todas(`select * from camiones_en_despacho(null)`)).length === 2,
  'otro chequeador ve los mismos camiones: el trabajo es del anden y no de quien lo abrio',
)
check(
  (await todas(`select * from camiones_en_despacho('AND-05')`))[0].abrio === 'jefe',
  'y la lista dice quien lo abrio',
)

// Y quien lo esta chequeando, que es lo que avisa de que hay otro metido en esa hoja.
for (const t of await todas(
  `select t.id from task t
   join allocation a on a.task_id = t.id
   join order_line l on l.id = a.order_line_id
   where l.order_id = $1 and t.status <> 'DONE'`,
  [enSiete],
)) {
  await db.query(`update task set status = 'IN_PROGRESS', assigned_to = $2 where id = $1`, [
    t.id,
    ana,
  ])
  await one(`select * from complete_pick($1, 'P-1', 2::numeric)`, [t.id])
}
await one(`select * from verificar_linea($1, 'P-1')`, [enSiete])

await como(beto)
const siete = (await todas(`select * from camiones_en_despacho('AND-07')`))[0]
check(siete.chequeo === 'ana', 'y dice quien lo esta chequeando, para no meterse dos en la misma hoja')
check(
  siete.lineas === 1 && siete.chequeadas === 1,
  'con lo que lleva chequeado, para decidir sin abrirlo',
)
check(siete.pendientes === 0, 'y sin tareas de surtido abiertas, que es que ya esta cargado')
check(siete.estado === 'PICKED', 'y su estado')

const cincoAhora = (await todas(`select * from camiones_en_despacho('AND-05')`))[0]
check(
  cincoAhora.pendientes > 0 && cincoAhora.chequeadas === 0,
  'y el otro sale con su surtido abierto y sin chequear: todavia se esta cargando',
)

// --- 3. los marchamos tambien, que es lo que le falta para cerrarse ---------------------

await como(ana)
await one(`select * from poner_marchamo($1, '4418293')`, [enSiete])
check(
  (await todas(`select * from camiones_en_despacho('AND-07')`))[0].marchamos === 1,
  'la lista dice cuantos marchamos lleva puestos',
)

// --- 4. el que salio no vuelve a la lista, y el borrador no entra -----------------------

await como(jefe)
await one(`select despachar($1)`, [enSiete])
check(
  (await todas(`select * from camiones_en_despacho('AND-07')`)).length === 0,
  'el camion que salio ya no esta en el anden',
)

const { id: puertaOcho } = await one(`select id from dock_door where code = 'AND-08'`)
await one(
  `insert into sales_order (code, transporte, status, dock_door_id)
   values ('T-800', 'T-800', 'DRAFT', $1)`,
  [puertaOcho],
)
check(
  (await todas(`select * from camiones_en_despacho('AND-08')`)).length === 0,
  'y el borrador que nadie ha abierto no es trabajo del anden: no sale',
)

// --- 5. y sin permiso de ejecutar, nadie de fuera --------------------------------------

check(
  (
    await one(
      `select has_function_privilege('public', 'camiones_en_despacho(text)', 'execute') as puede`,
    )
  ).puede === false,
  'la lista no esta abierta a public',
)

await db.close()
