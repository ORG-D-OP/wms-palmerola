import { bootDb, check } from './lib/boot-db.mjs'

/**
 * La bodega que arranca de cero, de punta a punta.
 *
 * El 8 de diciembre de 2026 se vació la bodega para probar con camiones de verdad y salió un
 * fallo que ninguna prueba veía: **picking no se llenaba nunca**. Todas las pruebas de surtido
 * y de reabastecimiento empiezan poniendo producto en una cara, así que ninguna recorría el
 * camino del primer día, que es el que de verdad se hace: el camión entra, todo va a almacén,
 * y el despacho pide cajas sueltas de una cara que no existe.
 *
 * Esto recorre ese camino entero y fija cada paso. Lo que se prueba no es una función: es que
 * las seis encajen cuando no hay nada de donde agarrarse.
 */
const db = await bootDb()
const one = async (sql, params) => (await db.query(sql, params)).rows[0]
const todas = async (sql, params) => (await db.query(sql, params)).rows
/** Lo apartado para una linea, haya salido ya o no: es lo que dice si el camion va cubierto. */
const apartado = async (id) =>
  Number(
    (
      await one(
        `select coalesce(sum(a.qty_base), 0) as n
         from allocation a join task t on t.id = a.task_id
         where a.order_line_id = $1 and t.status <> 'CANCELLED'`,
        [id],
      )
    ).n,
  )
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

const jefe = await usuario('jefe-vacia@ejemplo.test', 'supervisor')
const aux = await usuario('aux-vacia@ejemplo.test', 'auxiliar')
const como = (id) => db.query(`select set_config('request.jwt.claim.sub', '${id}', false)`)

// Un pallet son 20 cajas de 24 unidades: 480 unidades, y una cara llena son esas 480.
const { id: producto } = await one(
  `insert into product (sku, name, base_uom) values ('VAC-1', 'Galleta de prueba', 'ST')
   returning id`,
)
const { id: caja } = await one(
  `insert into packaging_level (product_id, code, qty_base_units, is_pick_unit)
   values ($1, 'CASE', 24, true) returning id`,
  [producto],
)
await one(
  `insert into pallet_config (product_id, pallet_type_code, cases_per_layer, layers,
                              cases_per_pallet, allows_stacking, max_stack)
   values ($1, (select code from pallet_type limit 1), 10, 2, 20, false, 1) returning id`,
  [producto],
)

await como(jefe)

// ---------------------------------------------------------------------------------------
// 1. Con la bodega en cero, nada revienta y nada miente
// ---------------------------------------------------------------------------------------

check(
  (await todas(`select * from posiciones_a_reabastecer()`)).length === 0,
  'sin una caja en toda la bodega no hay nada que reabastecer',
)
check(
  (await todas(`select * from picking_bajo`)).length === 0,
  'y el aviso del jefe sale vacio, no a medio pintar',
)
const sinNada = await falla(`select * from lanzar_reabastecimiento()`)
check(
  sinNada?.includes('No hay nada que mandar'),
  'lanzar con la bodega vacia lo dice con palabras, no con un error de base',
)

// ---------------------------------------------------------------------------------------
// 2. Entra el primer camion: todo va a almacen, nunca a picking
// ---------------------------------------------------------------------------------------

// La boca del carril se declara cara de picking. Sin esto no hay ni una posicion de picking
// en la bodega, que es como estaba de verdad al arrancar. Y tiene que ser boca de carril de
// alimento: `reasignar_area` manda lo de adentro al almacen, y una posicion marcada de no
// alimento rechaza una galleta al escanearla (0097).
const [cara, otraCara, terceraCara] = await todas(
  `select distinct on (l.carril) l.carril, l.id, l.code
   from location l
   where l.kind = 'floor_stack' and coalesce(l.grupo, 'ALIMENTO') = 'ALIMENTO'
     and l.retired_at is null
   order by l.carril, l.dist_despacho_m nulls last, l.code
   limit 3`,
)
await one(`select reasignar_area(array[$1::uuid], 'PICKING')`, [cara.id])

const { id: donde } = await one(`select suggest_putaway_location($1) as id`, [producto])
check(donde !== null, 'la colocacion encuentra hueco en una bodega vacia')
check(
  (await one(`select (area_de($1)).code as area`, [donde])).area === 'ALMACEN',
  'y lo manda a almacen, nunca a picking: picking se llena solo por reabastecimiento',
)
check(donde !== cara.id, 'o sea que la cara recien declarada sigue vacia despues de guardar')

// Un pallet entero, con su matricula, donde dijo la colocacion.
const { id: matricula } = await one(
  `insert into lpn (code, source) values ('PAL-VACIA-1', 'INTERNO') returning id`,
)
await one(
  `select post_movement('RECEIPT'::movement_type, $1::uuid, 480::numeric, null, $2::uuid,
     $3::uuid, 'L-VAC'::text, '2027-12-31'::date)`,
  [producto, donde, matricula],
)

// ---------------------------------------------------------------------------------------
// 3. El despacho pide dos cajas y se va corto, teniendo el producto a la vista
// ---------------------------------------------------------------------------------------

const { id: anden } = await one(`select id from dock_door where code = 'AND-03'`)
const { id: pedido } = await one(
  `insert into sales_order (code, customer, dock_door_id) values ('VAC-PED-1', 'Cliente', $1)
   returning id`,
  [anden],
)
const { id: linea } = await one(
  `insert into order_line (order_id, line_no, product_id, packaging_level_id, qty_base)
   values ($1, 1, $2, $3, 48) returning id`,
  [pedido, producto, caja],
)

const repartoInicial = await one(`select release_order($1) as n`, [pedido])
check(
  repartoInicial.n === 0,
  'dos cajas sueltas y un pallet de veinte: del almacen no sale nada y de picking tampoco, porque picking no existe',
)
check(
  (await apartado(linea)) === 0,
  'no se aparta ni una caja: esto es el camion que sale corto con el producto a veinte metros',
)

// ---------------------------------------------------------------------------------------
// 4. El reabastecimiento estrena la cara
// ---------------------------------------------------------------------------------------

const porEstrenar = await todas(`select * from posiciones_a_reabastecer()`)
check(porEstrenar.length === 1, 'ahora si hay algo que reabastecer: el producto sin cara')
check(porEstrenar[0]?.location_id === cara.id, 'y la cara que le toca es la que se declaro')

await one(`select * from lanzar_reabastecimiento()`)
check(
  (await todas(`select * from picking_bajo`)).length === 0,
  'y el aviso deja de ensenarla: la lista del jefe es lo que el boton va a hacer',
)
const tarea = await one(
  `select id, assigned_to, from_location_id, to_location_id from task
   where type = 'REPLENISH'`,
)
check(tarea.to_location_id === cara.id, 'nace la tarea de llevar el pallet a la cara')
check(tarea.from_location_id === donde, 'y sale de donde se guardo, que es el unico pallet que hay')
check(
  Number((await one(`select hay_en_destino from reabastecimientos_pendientes where task_id = $1`,
    [tarea.id])).hay_en_destino) === 0,
  'la cara esta vacia, asi que el pallet va al piso y no encima de nada',
)

// Y se hace: los dos escaneos.
// Sin nadie trabajando la tarea queda en la cola; aqui se le da al auxiliar a mano para
// seguir el recorrido. El reparto tiene sus propias pruebas en check-reabastecer.
await db.query(
  `update task set assigned_to = $1, assigned_at = now(), status = 'ASSIGNED' where id = $2`,
  [aux, tarea.id],
)
await como(aux)
await one(`select * from empezar_reabastecimiento($1, (select code from location where id = $2))`,
  [tarea.id, donde])
await one(
  `select * from completar_reabastecimiento($1, (select code from location where id = $2), $3)`,
  [tarea.id, donde, cara.code],
)
check(
  Number(
    (await one(`select coalesce(sum(qty_base), 0) as hay from stock where location_id = $1`,
      [cara.id])).hay,
  ) === 480,
  'el pallet entero quedo en la cara de picking',
)

// ---------------------------------------------------------------------------------------
// 5. Y ahora el camion si se puede surtir
// ---------------------------------------------------------------------------------------

await como(jefe)
const segundoReparto = await one(`select apartar_lo_que_falta($1) as n`, [pedido])
check(Number(segundoReparto.n) === 1, 'volver a repartir saca la tarea que antes no habia')
check(
  (await apartado(linea)) === 48,
  'y la linea queda cubierta: las dos cajas salen de la cara que se acaba de estrenar',
)

// ---------------------------------------------------------------------------------------
// 6. Media bodega: al que ya tiene cara no se le estrena otra
// ---------------------------------------------------------------------------------------

check(
  (await todas(`select * from posiciones_a_reabastecer()`)).length === 0,
  'con la cara llena y sin mas pallets, no queda nada que reabastecer',
)

await one(`select reasignar_area(array[$1::uuid], 'PICKING')`, [otraCara.id])
check(
  (await todas(`select * from caras_por_estrenar where product_id = $1`, [producto])).length === 0,
  'declarar otra cara no le estrena una segunda al que ya tiene la suya',
)

// ---------------------------------------------------------------------------------------
// 7. Y una cara por producto, aunque el reparto de varias vueltas
// ---------------------------------------------------------------------------------------

// El 10/12 el aviso decia ocho caras y el reparto creo veinte tareas. El reparto va en vueltas
// porque un pallet sirve para una cara sola, y en la segunda vuelta el producto seguia sin una
// caja en picking —la tarea no mueve nada hasta que se hace—, asi que se le daba otra cara. Con
// dos caras libres y cinco vueltas, esto salian dos tareas.
await one(`select reasignar_area(array[$1::uuid], 'PICKING')`, [terceraCara.id])

const { id: otro } = await one(
  `insert into product (sku, name, base_uom) values ('VAC-2', 'Galleta de prueba 2', 'ST')
   returning id`,
)
await one(
  `insert into packaging_level (product_id, code, qty_base_units, is_pick_unit)
   values ($1, 'CASE', 24, true) returning id`,
  [otro],
)
await one(
  `insert into pallet_config (product_id, pallet_type_code, cases_per_layer, layers,
                              cases_per_pallet, allows_stacking, max_stack)
   values ($1, (select code from pallet_type limit 1), 10, 2, 20, false, 1) returning id`,
  [otro],
)
const { id: dondeOtro } = await one(`select suggest_putaway_location($1) as id`, [otro])
const { id: matriculaOtro } = await one(
  `insert into lpn (code, source) values ('PAL-VACIA-2', 'INTERNO') returning id`,
)
await one(
  `select post_movement('RECEIPT'::movement_type, $1::uuid, 480::numeric, null, $2::uuid,
     $3::uuid, 'L-VAC2'::text, '2027-12-31'::date)`,
  [otro, dondeOtro, matriculaOtro],
)

// Dos pallets, que es lo que habia en bodega: con uno solo la segunda vuelta se queda sin
// origen y el fallo no se ve.
const { id: matriculaOtro2 } = await one(
  `insert into lpn (code, source) values ('PAL-VACIA-3', 'INTERNO') returning id`,
)
await one(
  `select post_movement('RECEIPT'::movement_type, $1::uuid, 480::numeric, null, $2::uuid,
     $3::uuid, 'L-VAC2'::text, '2027-12-31'::date)`,
  [otro, dondeOtro, matriculaOtro2],
)

check(
  (await todas(`select * from caras_por_estrenar where product_id = $1`, [otro])).length === 1,
  'con dos caras libres se le ofrece una sola',
)

await one(`select * from lanzar_reabastecimiento()`)
check(
  (
    await todas(
      `select id from task where type = 'REPLENISH' and status <> 'CANCELLED'
         and product_id = $1`,
      [otro],
    )
  ).length === 1,
  'y el reparto crea una tarea, no una por vuelta',
)
check(
  (await todas(`select * from caras_por_estrenar where product_id = $1`, [otro])).length === 0,
  'con el pallet ya en camino no se le ofrece otra cara',
)

check(
  (await todas(`select * from verify_ledger()`)).length === 0,
  'y el libro mayor cuadra despues de todo el recorrido',
)

await db.close()
