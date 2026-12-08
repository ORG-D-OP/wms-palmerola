import { bootDb, check } from './lib/boot-db.mjs'

/**
 * El despacho se abre escaneando el transporte, y un transporte es un solo camion aunque
 * venga impreso en tres hojas. Lo que aqui se fija: que el transporte no se repita, que el
 * escaneo encuentre, que el pedido se cierre solo cuando ya no queda tarea viva, y que
 * nadie saque un camion con surtido a medias.
 */
const db = await bootDb()
const one = async (sql, params) => (await db.query(sql, params)).rows[0]
const falla = async (sql, params) =>
  db.query(sql, params).then(
    () => null,
    (e) => e.message,
  )

/**
 * Ponerle un marchamo al camion, que desde la 0157 es lo que le falta para poder cerrarse.
 *
 * Va en un ayudante y no copiado en cada sitio porque es lo que de verdad pasa en el anden: el
 * chequeador termina, pone el plastiquito y entonces cierra. Que el camion sin marchamo no
 * salga, y por que, lo prueba `check-marchamos`.
 */
let marchamos = 0
const marchamar = (camion) =>
  one(`select * from poner_marchamo($1, $2)`, [camion, String(900000 + ++marchamos)])

const { id: jefe } = await one(
  `insert into auth.users (email) values ('jefe@ejemplo.test') returning id`,
)
const { id: operario } = await one(
  `insert into auth.users (email) values ('aux@ejemplo.test') returning id`,
)
// El que chequea es un rol aparte: el auxiliar sube el producto, el chequeador lo comprueba.
const { id: chequeador } = await one(
  `insert into auth.users (email) values ('chequeador@ejemplo.test') returning id`,
)
await db.query(`update profile set is_active = true, approved_at = now(), role = 'supervisor' where id = '${jefe}'`)
await db.query(`update profile set is_active = true, approved_at = now(), role = 'auxiliar' where id = '${operario}'`)
await db.query(`update profile set is_active = true, approved_at = now(), role = 'chequeador' where id = '${chequeador}'`)
const como = (id) => db.query(`select set_config('request.jwt.claim.sub', '${id}', false)`)

await como(jefe)

const { id: producto } = await one(
  `insert into product (sku, name, base_uom) values ('P-1', 'Galleta', 'ST') returning id`,
)
const { id: caja } = await one(
  `insert into packaging_level (product_id, code, qty_base_units) values ($1, 'CASE', 24)
   returning id`,
  [producto],
)
// La primera columna de F1 se declara area de picking, que es de donde salen las cajas y las
// unidades sueltas. Del almacen solo salen pallets completos, asi que una linea que no llena
// pallet tiene que encontrar producto aqui o queda como faltante.
await one(`select reasignar_area_por_codigo('F1-001-11', 'PICKING') as n`)
const { id: posicion } = await one(`select id from location where code = 'F1-001-11'`)
await one(
  `select post_movement('RECEIPT'::movement_type, $1::uuid, 100::numeric, null, $2::uuid)`,
  [producto, posicion],
)

const { id: anden } = await one(`select id from dock_door where code = 'AND-03'`)
const { id: camion } = await one(
  `insert into sales_order (code, customer, dock_door_id, transporte, entregas)
   values ('PED-001', 'Walmart', $1, '3916464', array['0314014533','0314015681']) returning id`,
  [anden],
)
await one(
  `insert into order_line (order_id, line_no, product_id, packaging_level_id, qty_base)
   values ($1, 1, $2, $3, 40)`,
  [camion, producto, caja],
)

// --- el pedido se carga en un anden de despacho -----------------------------------------

const enRecibo = await falla(
  `insert into sales_order (code, dock_door_id)
   values ('PED-MAL', (select dock_door_id from anden_de_recibo order by anden limit 1))`,
)
check(
  enRecibo !== null && /andén de despacho/.test(enRecibo),
  'un pedido no se puede poner en un anden de recepcion',
)

const enApagado = await falla(
  `insert into sales_order (code, dock_door_id)
   values ('PED-MAL2', (select id from dock_door where not is_active order by code limit 1))`,
)
check(enApagado !== null, 'ni en un anden apagado')

const movido = await falla(
  `update sales_order set dock_door_id = (select dock_door_id from anden_de_recibo order by anden limit 1)
   where code = 'PED-001'`,
)
check(movido !== null, 'ni moviendolo despues de creado')

// --- el transporte identifica, y es uno solo -------------------------------------------

const repetido = await falla(
  `insert into sales_order (code, dock_door_id, transporte) values ('PED-002', $1, '3916464')`,
  [anden],
)
check(repetido !== null, 'dos pedidos no pueden tener el mismo transporte')

await one(
  `insert into sales_order (code, dock_door_id, transporte) values ('PED-003', $1, null)`,
  [anden],
)
await one(
  `insert into sales_order (code, dock_door_id, transporte) values ('PED-004', $1, null)`,
  [anden],
)
check(true, 'pero varios pedidos pueden no tener transporte todavia')

const porTransporte = await one(`select buscar_despacho('3916464') as id`)
check(porTransporte.id === camion, 'el escaneo del transporte encuentra el camion')

const conEspacios = await one(`select buscar_despacho('  3916464 ') as id`)
check(conEspacios.id === camion, 'y aguanta los espacios que mete el lector')

const porCodigo = await one(`select buscar_despacho('PED-003') as id`)
check(porCodigo.id !== null, 'tecleando el codigo del pedido tambien encuentra')

const inventado = await one(`select buscar_despacho('9999999') as id`)
check(inventado.id === null, 'un codigo que no existe no devuelve nada')

// --- lo que ve el chequeador ------------------------------------------------------------

const antes = await one(`select * from despacho_progreso where id = $1`, [camion])
check(antes.lineas === 1 && Number(antes.pedido) === 40, 'el resumen cuenta la linea y lo pedido')
check(Number(antes.surtido) === 0, 'y arranca sin nada surtido')
check(antes.transporte === '3916464', 'el resumen trae el transporte')
check(antes.entregas.length === 2, 'y los documentos de la hoja, para cruzar contra el papel')

// --- no se saca un camion a medias ------------------------------------------------------

const sinLiberar = await falla(`select despachar($1)`, [camion])
check(
  sinLiberar?.includes('no se ha abierto'),
  'un borrador no sale: sin tareas, la cuenta de pendientes da cero y pasaria de largo',
)

await one(`select release_order($1)`, [camion])
const conTareas = await one(`select * from despacho_progreso where id = $1`, [camion])
check(conTareas.pendientes > 0, 'al liberar quedan tareas de surtido abiertas')

const aMedias = await falla(`select despachar($1)`, [camion])
check(aMedias?.includes('Faltan'), 'con tareas abiertas el camion no sale')

// --- cerrar -----------------------------------------------------------------------------

// Surtido de verdad, con su movimiento: marcar la tarea DONE a mano dejaria la linea sin un
// solo PICK apuntado, y entonces el camion sale vacio por mucho que la tarea diga «hecha».
const { id: tareaUno } = await one(
  `select a.task_id as id from order_line l join allocation a on a.order_line_id = l.id
   where l.order_id = $1`,
  [camion],
)
await db.query(`update task set status = 'IN_PROGRESS', assigned_to = '${jefe}' where id = $1`, [
  tareaUno,
])
await one(`select * from complete_pick($1, 'P-1', 1::numeric, 16::numeric)`, [tareaUno])

const surtido = await one(`select status from sales_order where id = $1`, [camion])
check(surtido.status === 'PICKED', 'cuando la ultima tarea termina, el pedido queda surtido')

await como(operario)
const sinPermiso = await falla(`select despachar($1)`, [camion])
check(sinPermiso?.includes('permiso'), 'un auxiliar no despacha camiones')

await como(jefe)

// Un camion surtido entero y sin chequear una sola linea no sale: la regla vivia en la
// pantalla, que apaga el boton, y la API estaba abierta.
const sinChequear = await falla(`select despachar($1)`, [camion])
check(
  sinChequear?.includes('falta chequear'),
  'un camion sin chequear no sale, aunque este todo surtido',
)
const sinChequearConNota = await falla(`select despachar($1, false, 'el cliente lo recibe asi')`, [
  camion,
])
check(
  sinChequearConNota?.includes('falta chequear'),
  'y una nota suelta no lo arregla: la nota va con el forzado',
)

await one(`select * from verificar_linea($1, 'P-1')`, [camion])
await marchamar(camion)
await one(`select despachar($1)`, [camion])
const salido = await one(`select status, shipped_at from sales_order where id = $1`, [camion])
check(salido.status === 'SHIPPED', 'el jefe cierra el camion')
check(salido.shipped_at !== null, 'y queda la hora de salida')

const dosVeces = await falla(`select despachar($1)`, [camion])
check(dosVeces?.includes('ya salió'), 'un camion no sale dos veces')


// --- la hoja es una lista de chequeo ----------------------------------------------------

await como(jefe)
await one(
  `insert into barcode (packaging_level_id, code, symbology, is_primary)
   values ($1, '17802225689141', 'GTIN14', true)`,
  [caja],
)

const { id: otro } = await one(
  `insert into product (sku, name, base_uom) values ('P-2', 'Jugo', 'ST') returning id`,
)
const { id: cajaOtro } = await one(
  `insert into packaging_level (product_id, code, qty_base_units) values ($1, 'CASE', 12)
   returning id`,
  [otro],
)
await one(
  `insert into barcode (packaging_level_id, code, symbology, is_primary)
   values ($1, '17802225689158', 'GTIN14', true)`,
  [cajaOtro],
)

const { id: anden2 } = await one(`select id from dock_door where code = 'AND-04'`)
const { id: segundo } = await one(
  `insert into sales_order (code, customer, dock_door_id, transporte)
   values ('PED-010', 'Pricesmart', $1, '3916470') returning id`,
  [anden2],
)
// Una linea con existencia y otra sin nada: el camion tiene que abrirse igual.
await one(
  `insert into order_line (order_id, line_no, product_id, packaging_level_id, qty_base)
   values ($1, 1, $2, $3, 24)`,
  [segundo, producto, caja],
)
await one(
  `insert into order_line (order_id, line_no, product_id, packaging_level_id, qty_base)
   values ($1, 2, $2, $3, 60)`,
  [segundo, otro, cajaOtro],
)

const abierto = await one(`select release_order($1) as n`, [segundo])
check(abierto.n >= 1, 'el camion se abre aunque una linea no tenga existencia')
const estado2 = await one(`select status from sales_order where id = $1`, [segundo])
check(estado2.status === 'RELEASED', 'y queda abierto, no en borrador')

const faltante = await one(
  `select l.qty_base - coalesce(sum(a.qty_base), 0) as falta
   from order_line l left join allocation a on a.order_line_id = l.id
   where l.order_id = $1 and l.line_no = 2 group by l.qty_base`,
  [segundo],
)
check(Number(faltante.falta) === 60, 'la linea sin existencia queda entera por apartar: eso es el rojo')

// --- chequear escaneando ----------------------------------------------------------------

await como(chequeador)

// Chequear una linea de la que no ha bajado nada se para: la hoja mira la carga, no el codigo.
const sinBajar = await falla(`select verificar_linea($1, '17802225689141')`, [segundo])
check(
  sinBajar?.includes('no hay nada surtido'),
  'no se puede marcar una linea de la que no ha bajado una sola caja',
)

const { id: tareaSegundo } = await one(
  `select a.task_id as id from order_line l join allocation a on a.order_line_id = l.id
   where l.order_id = $1 and l.line_no = 1`,
  [segundo],
)
await db.query(
  `update task set status = 'IN_PROGRESS', assigned_to = '${operario}' where id = $1`,
  [tareaSegundo],
)
await como(operario)
await one(`select * from complete_pick($1, '17802225689141', 1)`, [tareaSegundo])

// El que acaba de subir la caja no es el que la comprueba: chequear es comparar contra el
// papel, y eso lo firma el chequeador del anden.
const noLeToca = await falla(`select verificar_linea($1, '17802225689141')`, [segundo])
check(noLeToca?.includes('lo chequea el chequeador'), 'el auxiliar que subio la caja no chequea')

await como(chequeador)
const marcada = await one(`select * from verificar_linea($1, '17802225689141')`, [segundo])
check(marcada.linea === 1, 'el chequeador marca la linea escaneando la caja que sube')
check(marcada.ya_estaba === false, 'y la primera vez no estaba marcada')

const repetida = await one(`select * from verificar_linea($1, '17802225689141')`, [segundo])
check(repetida.ya_estaba === true, 'escanear dos veces lo mismo avisa, no rompe')

const sellada = await one(
  `select count(*)::int as n from order_line where order_id = $1 and checked_at is not null`,
  [segundo],
)
check(sellada.n === 1, 'y la marca queda en la linea, no en la pantalla')

const desconocido = await falla(`select verificar_linea($1, '99999999999999')`, [segundo])
check(desconocido?.includes('No conozco'), 'un codigo que no existe lo dice')

// De los 690 niveles CASE del maestro hay 49 sin codigo de barras. Si el SKU no sirviera, el
// chequeador se quedaria sin ninguna salida con esos productos.
const porSku = await one(`select * from verificar_linea($1, (select sku from product where id = $2))`, [
  segundo,
  producto,
])
check(porSku.ya_estaba === true, 'el SKU vale como codigo: hay productos sin codigo de barras')

const { id: ajeno } = await one(
  `insert into product (sku, name, base_uom) values ('P-3', 'Aceite', 'ST') returning id`,
)
const { id: cajaAjena } = await one(
  `insert into packaging_level (product_id, code, qty_base_units) values ($1, 'CASE', 6)
   returning id`,
  [ajeno],
)
await one(
  `insert into barcode (packaging_level_id, code, symbology, is_primary)
   values ($1, '17802225689165', 'GTIN14', true)`,
  [cajaAjena],
)
const noVa = await falla(`select verificar_linea($1, '17802225689165')`, [segundo])
check(noVa?.includes('no va en este camión'), 'y un producto que no va en el camion, tambien')

// --- el codigo repetido se resuelve dentro del camion (0078) ------------------------------

/**
 * En el maestro de verdad hay 81 codigos de barras repetidos entre 175 productos, y 60 de
 * ellos juntan variantes con **distinta cantidad por caja**. `producto_por_codigo` los
 * resolvia con un `limit 1` sin orden, asi que escanear la caja del producto que si va en el
 * camion contestaba «ese producto no va en este camion».
 */
await como(jefe)
const gemelo = async (sku, nombre, porCaja) => {
  const { id } = await one(
    `insert into product (sku, name, base_uom) values ($1, $2, 'ST') returning id`,
    [sku, nombre],
  )
  const { id: nivel } = await one(
    `insert into packaging_level (product_id, code, qty_base_units) values ($1, 'CASE', $2)
     returning id`,
    [id, porCaja],
  )
  await one(
    `insert into barcode (packaging_level_id, code, symbology, is_primary)
     values ($1, '17802225689172', 'GTIN14', true)`,
    [nivel],
  )
  return { id, nivel }
}
// El mismo codigo en dos productos, y con distinto tamano de caja, que es el caso de verdad.
const vaEnElCamion = await gemelo('60127.1', 'Zambos Platano Picositas 192s', 192)
await gemelo('60127C1', 'Zambos Platano Picositas 240s', 240)

await one(`select reasignar_area_por_codigo('F1-004-11', 'PICKING') as n`)
const { id: posGemelo } = await one(`select id from location where code = 'F1-004-11'`)
await one(
  `select post_movement('RECEIPT'::movement_type, $1::uuid, 384::numeric, null, $2::uuid)`,
  [vaEnElCamion.id, posGemelo],
)

const { id: anden3 } = await one(`select id from dock_door where code = 'AND-06'`)
const { id: camionG } = await one(
  `insert into sales_order (code, dock_door_id, transporte) values ('PED-020', $1, '4000010')
   returning id`,
  [anden3],
)
await one(
  `insert into order_line (order_id, line_no, product_id, packaging_level_id, qty_base)
   values ($1, 1, $2, $3, 192)`,
  [camionG, vaEnElCamion.id, vaEnElCamion.nivel],
)
await one(`select release_order($1) as n`, [camionG])

const { id: tareaG } = await one(
  `select a.task_id as id from order_line l join allocation a on a.order_line_id = l.id
   where l.order_id = $1`,
  [camionG],
)
await db.query(
  `update task set status = 'IN_PROGRESS', assigned_to = '${jefe}' where id = $1`,
  [tareaG],
)
const surtidoGemelo = await one(`select * from complete_pick($1, '17802225689172', 1)`, [tareaG])
check(
  Number(surtidoGemelo.surtido) === 192,
  'el codigo repetido vale para surtir: se compara contra el producto de la tarea',
)

const marcadaGemela = await one(`select * from verificar_linea($1, '17802225689172')`, [camionG])
check(
  marcadaGemela.sku === '60127.1',
  'y al chequear marca la linea de este camion, no la del gemelo que no va',
)

// --- cerrar sin todo --------------------------------------------------------------------

await como(jefe)
const sinRazon = await falla(`select despachar($1, true, null)`, [segundo])
check(sinRazon?.includes('por qué'), 'cerrar un camion incompleto pide una razon')

// Llega jugo a picking y la linea 2 se aparta: ahora el camion tiene un viaje de verdad sin
// hacer, que es lo que el cierre forzado tiene que soltar. Sin esto, la prueba medía el
// apartado que el surtido de la linea 1 ya habia consumido.
await one(`select reasignar_area_por_codigo('F1-003-11', 'PICKING') as n`)
const { id: posJugo } = await one(`select id from location where code = 'F1-003-11'`)
await one(
  `select post_movement('RECEIPT'::movement_type, $1::uuid, 60::numeric, null, $2::uuid)`,
  [otro, posJugo],
)
const apartadas = await one(`select apartar_lo_que_falta($1) as n`, [segundo])
check(Number(apartadas.n) > 0, 'cuando llega el producto, lo que faltaba se aparta')

await db.query(
  `update task set status = 'IN_PROGRESS', assigned_to = '${jefe}' where id in (
     select a.task_id from order_line l join allocation a on a.order_line_id = l.id
     where l.order_id = $1 and l.line_no = 2
   )`,
  [segundo],
)
const enCurso = await falla(`select despachar($1, true, 'el cliente lo recibe asi')`, [segundo])
check(
  enCurso?.includes('surtiendo'),
  'y no se cierra mientras alguien anda con un pallet de ese camion',
)

await db.query(
  `update task set status = 'READY', assigned_to = null where id in (
     select a.task_id from order_line l join allocation a on a.order_line_id = l.id
     where l.order_id = $1 and l.line_no = 2
   )`,
  [segundo],
)
const apartadoAntes = await one(
  `select sum(qty_allocated) as n from stock where product_id = $1`,
  [otro],
)
check(Number(apartadoAntes.n) === 60, 'antes de cerrar, lo del camion esta apartado')

await marchamar(segundo)
await one(`select despachar($1, true, 'no habia producto y el cliente lo recibe asi')`, [segundo])
const cerrado = await one(`select status, ship_note from sales_order where id = $1`, [segundo])
check(cerrado.status === 'SHIPPED', 'el camion sale incompleto cuando se decide que salga')
check(cerrado.ship_note?.includes('no habia producto'), 'y la razon queda escrita en la hoja')

const apartadoDespues = await one(
  `select coalesce(sum(qty_allocated), 0) as n from stock where product_id = $1`,
  [otro],
)
check(
  Number(apartadoAntes.n) - Number(apartadoDespues.n) === 60,
  'lo que quedo sin surtir se suelta: no se queda apartado para un camion que ya se fue',
)

const canceladas = await one(
  `select count(*)::int as n from task where type = 'PICK' and status = 'CANCELLED'`,
)
check(canceladas.n > 0, 'y sus tareas quedan canceladas, no vivas para siempre')

// --- de donde sale el producto, y que pasa cuando no alcanza (0051) ----------------------

/**
 * La regla de la bodega: del area almacen solo salen pallets completos; las cajas y las
 * unidades salen de picking. Y si no alcanza, el camion se abre igual y marca lo que falta, porque la
 * persona que escaneo la hoja no se puede quedar mirando un error.
 */
const { id: churro } = await one(
  `insert into product (sku, name, base_uom) values ('P-4', 'Churro', 'ST') returning id`,
)
const { id: cajaChurro } = await one(
  `insert into packaging_level (product_id, code, qty_base_units) values ($1, 'CASE', 10)
   returning id`,
  [churro],
)

// Un pallet completo de 60 en el almacen, y nada en picking.
const { id: enRack } = await one(
  `select l.id from location l join lane la on la.id = l.lane_id
   join zone z on z.id = la.zone_id where z.kind = 'rack' limit 1`,
)
const { id: matricula } = await one(
  `insert into lpn (code, level, source) values ('PAL-TEST-1', 'PALLET', 'NEST') returning id`,
)
await one(
  `select post_movement('RECEIPT'::movement_type, $1::uuid, 60::numeric, null, $2::uuid, $3::uuid)`,
  [churro, enRack, matricula],
)

const areaDelPallet = await one(
  `select a.code from location_area la join area a on a.id = la.area_id
   where la.location_id = $1 and la.valid_to is null`,
  [enRack],
)
check(areaDelPallet.code === 'ALMACEN', 'el pallet de prueba esta en el area almacen')

// Se piden 75: caben 1 pallet completo (60) y sobran 15 que tendrian que salir de picking.
const { id: camionC } = await one(
  `insert into sales_order (code, dock_door_id, transporte) values ('PED-005', $1, '4000001')
   returning id`,
  [anden],
)
await one(
  `insert into order_line (order_id, line_no, product_id, packaging_level_id, qty_base)
   values ($1, 1, $2, $3, 75)`,
  [camionC, churro, cajaChurro],
)

const tareasC = await one(`select release_order($1) as n`, [camionC])
const estadoC = await one(`select status from sales_order where id = $1`, [camionC])
check(estadoC.status === 'RELEASED', 'sin producto suficiente el camion se abre igual')
check(tareasC.n === 1, 'y se arma solo la tarea del pallet completo')

const partido = await one(
  `select count(*)::int as n from stock st
   join location_area la on la.location_id = st.location_id and la.valid_to is null
   join area a on a.id = la.area_id
   where st.product_id = $1 and a.code = 'ALMACEN'
     and st.qty_allocated > 0 and st.qty_allocated < st.qty_base`,
  [churro],
)
check(partido.n === 0, 'y no se abre ningun pallet del almacen para completar')

const faltaC = await one(
  `select l.qty_base - coalesce(sum(a.qty_base), 0) as falta
   from order_line l left join allocation a on a.order_line_id = l.id
   where l.order_id = $1 group by l.id, l.qty_base`,
  [camionC],
)
check(Number(faltaC.falta) === 15, 'lo que no salio de picking queda como faltante: 15')

const lista = await db.query(`select * from faltante_de_despachos()`)
const esteFalta = lista.rows.find((f) => f.sku === 'P-4')
check(Number(esteFalta?.falta) === 15, 'y el faltante sale en la lista de lo que hay que reabastecer')

// Con producto en picking, lo que sobra si sale de ahi.
await one(`select reasignar_area_por_codigo('F1-002-11', 'PICKING') as n`)
const { id: enPicking } = await one(`select id from location where code = 'F1-002-11'`)
await one(
  `select post_movement('RECEIPT'::movement_type, $1::uuid, 40::numeric, null, $2::uuid)`,
  [churro, enPicking],
)

const { id: camionD } = await one(
  `insert into sales_order (code, dock_door_id, transporte) values ('PED-006', $1, '4000002')
   returning id`,
  [anden],
)
await one(
  `insert into order_line (order_id, line_no, product_id, packaging_level_id, qty_base)
   values ($1, 1, $2, $3, 15)`,
  [camionD, churro, cajaChurro],
)
await one(`select release_order($1) as n`, [camionD])

const deDonde = await one(
  `select a.code from allocation al
   join stock st on st.id = al.stock_id
   join location_area la on la.location_id = st.location_id and la.valid_to is null
   join area a on a.id = la.area_id
   join order_line l on l.id = al.order_line_id
   where l.order_id = $1`,
  [camionD],
)
check(deDonde.code === 'PICKING', 'con producto en picking, las cajas sueltas salen de ahi')

// --- el camion corto no se queda pegado (0052) --------------------------------------------

// El camion C sigue corto por 15, y su unica tarea —el pallet entero— ya se puede terminar.
const surtirPendientes = async (pedido, cajas, sueltas = 0) => {
  const { rows } = await db.query(
    `select a.task_id as id from order_line l join allocation a on a.order_line_id = l.id
     join task t on t.id = a.task_id
     where l.order_id = $1 and t.status <> 'DONE'`,
    [pedido],
  )
  for (const { id } of rows) {
    await db.query(`update task set status = 'IN_PROGRESS', assigned_to = '${jefe}' where id = $1`, [
      id,
    ])
    await one(`select * from complete_pick($1, 'P-4', $2::numeric, $3::numeric)`, [
      id,
      cajas,
      sueltas,
    ])
  }
}
await surtirPendientes(camionC, 6)

const cortoAun = await one(`select status from sales_order where id = $1`, [camionC])
check(
  cortoAun.status !== 'PICKED',
  'con producto faltante el camion no se da por surtido, aunque sus tareas esten hechas',
)

const noSale = await falla(`select despachar($1)`, [camionC])
check(
  noSale?.includes('faltan'),
  'y no sale sin que alguien decida: un faltante pesa igual que una tarea a medias',
)

// En picking quedan 25 de las 40 que entraron: 15 se fueron en el camion D.
const recuperadas = await one(`select apartar_lo_que_falta() as n`)
check(Number(recuperadas.n) === 1, 'al reabastecer picking, lo que faltaba se aparta solo')

const yaCompleto = await one(`select falta_del_camion($1) as falta`, [camionC])
check(Number(yaCompleto.falta) === 0, 'y el camion queda completo, sin volver a abrirlo')

const noDuplica = await one(`select apartar_lo_que_falta($1) as n`, [camionC])
check(Number(noDuplica.n) === 0, 'pasar de nuevo sobre un camion completo no aparta de mas')

const yaSalio = await falla(`select apartar_lo_que_falta($1)`, [camion])
check(yaSalio?.includes('no está abierto'), 'y un camion que ya salio no se toca')

await surtirPendientes(camionC, 1, 5)
const surtidoC = await one(`select status from sales_order where id = $1`, [camionC])
check(surtidoC.status === 'PICKED', 'con la ultima caja surtida si queda surtido')

await one(`select * from verificar_linea($1, 'P-4')`, [camionC])
await marchamar(camionC)
await one(`select despachar($1)`, [camionC])
const salioC = await one(`select status from sales_order where id = $1`, [camionC])
check(salioC.status === 'SHIPPED', 'y sale completo, sin nota de excepcion')

// --- el camion sale aunque el pallet no se haya vaciado (0076) ----------------------------

/**
 * Lo que faltaba por probar, y por eso el fallo llego hasta la prueba a clic: surtir **cajas
 * de un pallet que no se vacia** y cerrar el camion. Lo de arriba despacha los dos casos
 * buenos —tareas cerradas a mano, sin movimiento, y pallets completos— y ninguno del malo.
 *
 * Cuando queda algo en el pallet, lo surtido entra al anden **sin matricula**, y la salida se
 * armaba con la matricula del movimiento: pedia descontar una combinacion que en el anden no
 * existe. El camion no salia nunca.
 *
 * Los dos camiones de aqui son el caso que no se arregla mirando la existencia: del mismo
 * pallet sale primero una parte —que se desprende— y despues el resto —que se lo lleva
 * entero—, los dos al mismo anden. El anden acaba con dos renglones, uno con matricula y otro
 * sin ella, y los dos movimientos dicen lo mismo. Sin el dato apuntado, uno de los dos sobra.
 */
const { id: tostada } = await one(
  `insert into product (sku, name, base_uom) values ('P-5', 'Tostada', 'ST') returning id`,
)
await one(
  `insert into packaging_level (product_id, code, qty_base_units) values ($1, 'CASE', 24)`,
  [tostada],
)
const { id: palletD } = await one(
  `insert into lpn (code, level, source) values ('PAL-TEST-2', 'PALLET', 'NEST') returning id`,
)
await one(`select reasignar_area_por_codigo('F1-005-11', 'PICKING') as n`)
const { id: enPicking2 } = await one(`select id from location where code = 'F1-005-11'`)
await one(
  `select post_movement('RECEIPT'::movement_type, $1::uuid, 240::numeric, null, $2::uuid, $3::uuid)`,
  [tostada, enPicking2, palletD],
)

const surtirDe = async (pedido, cajas) => {
  const { id: tarea } = await one(
    `select a.task_id as id from order_line l join allocation a on a.order_line_id = l.id
     where l.order_id = $1`,
    [pedido],
  )
  await db.query(
    `update task set status = 'IN_PROGRESS', assigned_to = '${jefe}' where id = $1`,
    [tarea],
  )
  return one(`select * from complete_pick($1, 'P-5', $2)`, [tarea, cajas])
}

const nuevoCamion = async (codigo, transporte, cajas) => {
  const { id } = await one(
    `insert into sales_order (code, dock_door_id, transporte) values ($1, $2, $3) returning id`,
    [codigo, anden, transporte],
  )
  await one(
    `insert into order_line (order_id, line_no, product_id, packaging_level_id, qty_base)
     values ($1, 1, $2, (select id from packaging_level where product_id = $2 and code = 'CASE'), $3)`,
    [id, tostada, cajas * 24],
  )
  await one(`select release_order($1) as n`, [id])
  return id
}

const camionE = await nuevoCamion('PED-007', '4000003', 1)
const suelto = await surtirDe(camionE, 1)
check(Number(suelto.surtido) === 24, 'se surte una caja del pallet y el pallet no se vacia')

const camionF = await nuevoCamion('PED-008', '4000004', 9)
const resto = await surtirDe(camionF, 9)
check(Number(resto.surtido) === 216, 'y despues sale el resto del mismo pallet, entero')

const enAnden = await db.query(
  `select s.lpn_id, s.qty_base from stock s join location l on l.id = s.location_id
   where l.code = 'STG-AND-03' and s.product_id = $1 and s.qty_base > 0
   order by s.lpn_id nulls first`,
  [tostada],
)
check(
  enAnden.rows.length === 2 &&
    enAnden.rows[0].lpn_id === null &&
    enAnden.rows[1].lpn_id === palletD,
  'en el anden quedan los dos renglones: lo desprendido sin matricula y el resto con ella',
)

await one(`select * from verificar_linea($1, 'P-5')`, [camionE])
await marchamar(camionE)
await one(`select despachar($1)`, [camionE])
const salioE = await one(`select status from sales_order where id = $1`, [camionE])
check(salioE.status === 'SHIPPED', 'el camion de la caja desprendida sale')

await one(`select * from verificar_linea($1, 'P-5')`, [camionF])
await marchamar(camionF)
await one(`select despachar($1)`, [camionF])
const salioF = await one(`select status from sales_order where id = $1`, [camionF])
check(salioF.status === 'SHIPPED', 'y el del resto del pallet tambien')

const andenVacio = await one(
  `select coalesce(sum(s.qty_base), 0) as q from stock s join location l on l.id = s.location_id
   where l.code = 'STG-AND-03' and s.product_id = $1`,
  [tostada],
)
check(Number(andenVacio.q) === 0, 'y el anden queda vacio de ese producto: nada se quedo atras')

const detalle = await db.query(
  `select sm.detached from stock_movement sm
   where sm.type = 'PICK' and sm.product_id = $1 order by sm.id`,
  [tostada],
)
check(
  detalle.rows[0].detached === true && detalle.rows[1].detached === false,
  'y el movimiento apunta cual se desprendio, en vez de dejarlo a adivinar',
)

// --- el chequeador dice cuantas subieron (0080) -------------------------------------------

/**
 * Chequear era decir «si», no decir «cuantas»: un escaneo marcaba la linea entera. El oficio
 * del chequeador es comprobar la cantidad, asi que confirma el numero o lo corrige, y el
 * camion sale con lo que dijo que subio. Lo que no subio se queda en el anden, con su
 * existencia intacta.
 */
const { id: palletE } = await one(
  `insert into lpn (code, level, source) values ('PAL-TEST-3', 'PALLET', 'NEST') returning id`,
)
await one(
  `select post_movement('RECEIPT'::movement_type, $1::uuid, 240::numeric, null, $2::uuid, $3::uuid)`,
  [tostada, enPicking2, palletE],
)

const camionPorCantidad = await nuevoCamion('PED-009', '4000005', 10)
await surtirDe(camionPorCantidad, 10)

const marcadaCantidad = await one(`select * from verificar_linea($1, 'P-5')`, [camionPorCantidad])
check(
  Number(marcadaCantidad.cajas) === 240,
  `al marcar la linea se da por buena toda la cantidad que bajo (${marcadaCantidad.cajas})`,
)
check(
  (await one(`select checked_qty_base from order_line where order_id = $1`, [camionPorCantidad]))
    .checked_qty_base === null,
  'y el escaneo no congela ninguna cifra: lo que falte por bajar todavia cuenta',
)

const masDeLoQueBajo = await falla(
  `select corregir_chequeo((select id from order_line where order_id = $1), 11::numeric)`,
  [camionPorCantidad],
)
check(
  masDeLoQueBajo?.includes('no se puede cargar mas de lo que hay') ||
    masDeLoQueBajo?.includes('no se puede cargar más de lo que hay'),
  'mas cajas de las que bajaron no se pueden cargar: eso seria inventar producto',
)

await como(operario)
const noLeTocaCorregir = await falla(
  `select corregir_chequeo((select id from order_line where order_id = $1), 8::numeric)`,
  [camionPorCantidad],
)
check(noLeTocaCorregir?.includes('corrige el chequeador'), 'y la cantidad del chequeo no la cambia cualquiera')
await como(jefe)

const corregidoCantidad = await one(
  `select corregir_chequeo((select id from order_line where order_id = $1), 8::numeric) as base`,
  [camionPorCantidad],
)
check(Number(corregidoCantidad.base) === 192, 'ocho cajas son 192 unidades, no ocho')

// Y en sueltas (0145). La pantalla preguntaba solo cajas, y una linea que bajo en sueltas no
// tenia respuesta posible: con 20 sueltas de una caja de 24, 1 decia 24 y 0 decia nada.
const enSueltas = await one(
  `select corregir_chequeo_en_unidades((select id from order_line where order_id = $1), 175)
     as base`,
  [camionPorCantidad],
)
check(Number(enSueltas.base) === 175, 'y se puede corregir en unidades: 175 no es ni 7 cajas ni 8')

const media = await falla(
  `select corregir_chequeo_en_unidades((select id from order_line where order_id = $1), 7.5)`,
  [camionPorCantidad],
)
check(media?.includes('enteras'), 'media unidad no se acepta: media bolsa no existe')

const demasiadas = await falla(
  `select corregir_chequeo_en_unidades((select id from order_line where order_id = $1), 9999)`,
  [camionPorCantidad],
)
check(
  demasiadas?.includes('no se puede cargar mas de lo que hay') ||
    demasiadas?.includes('no se puede cargar más de lo que hay'),
  'y en unidades tampoco se carga mas de lo que bajo',
)

// La de cajas sigue valiendo y da lo mismo: es la misma cuenta pasada por la nueva.
const porCajasOtraVez = await one(
  `select corregir_chequeo((select id from order_line where order_id = $1), 8::numeric) as base`,
  [camionPorCantidad],
)
check(
  Number(porCajasOtraVez.base) === 192,
  'y la correccion en cajas sigue dando lo mismo, ahora pasando por la de unidades',
)

const yaSalido = await one(
  `select coalesce(sum(qty_base), 0) as q from stock_movement
   where type = 'SHIP' and product_id = $1`,
  [tostada],
)
// Bajar la cantidad chequeada deja el camion corto sin pasar por el `p_forzar`, y corto es
// corto: pide razon igual. Antes salia sin que nadie preguntara nada.
const cortoPorCantidad = await falla(`select despachar($1)`, [camionPorCantidad])
check(
  cortoPorCantidad?.includes('hace falta decir por qué'),
  'el camion al que le bajaron la cantidad pide razon aunque nadie lo fuerce',
)
const noCompleto = await one(`select camion_completo($1) as c`, [camionPorCantidad])
check(noCompleto?.c === false, 'y no cuenta como completo en la precision del dia')

await marchamar(camionPorCantidad)
await one(`select despachar($1, false, 'bajaron ocho cajas, no diez')`, [camionPorCantidad])
const salioPorCantidad = await one(
  `select (select status from sales_order where id = $1) as status,
          (select coalesce(sum(qty_base), 0) from stock_movement
            where type = 'SHIP' and product_id = $2) - $3::numeric as salio`,
  [camionPorCantidad, tostada, yaSalido.q],
)
check(salioPorCantidad.status === 'SHIPPED', 'el camion sale')
check(
  Number(salioPorCantidad.salio) === 192,
  `y sale con las ocho cajas que el chequeador dijo, no con las diez (${salioPorCantidad.salio})`,
)

const quedoEnAnden = await one(
  `select coalesce(sum(s.qty_base), 0) as q from stock s join location l on l.id = s.location_id
   where l.code = 'STG-AND-03' and s.product_id = $1`,
  [tostada],
)
check(
  Number(quedoEnAnden.q) === 48,
  `y las dos cajas que no subieron se quedan en el anden (${quedoEnAnden.q} unidades)`,
)

const yaSalioElCamion = await falla(
  `select corregir_chequeo((select id from order_line where order_id = $1), 5::numeric)`,
  [camionPorCantidad],
)
check(yaSalioElCamion?.includes('ya salio') || yaSalioElCamion?.includes('ya salió'),
  'y con el camion afuera la cantidad ya no se toca')

/**
 * Y el caso de verdad: una linea se surte en **varios viajes** —el reparto hace una tarea por
 * pallet entero y otra por el resto— y el chequeador escanea cuando llega el primero, no
 * cuando ha llegado todo. Si el escaneo congelara la cantidad de ese momento, el camion
 * saldria con el primer pallet y el resto se quedaria en el anden sin que nadie lo dijera.
 */
const { id: palletF } = await one(
  `insert into lpn (code, level, source) values ('PAL-TEST-4', 'PALLET', 'NEST') returning id`,
)
await one(
  `select post_movement('RECEIPT'::movement_type, $1::uuid, 120::numeric, null, $2::uuid, $3::uuid)`,
  [tostada, enPicking2, palletF],
)
const { id: palletG } = await one(
  `insert into lpn (code, level, source) values ('PAL-TEST-5', 'PALLET', 'NEST') returning id`,
)
await one(
  `select post_movement('RECEIPT'::movement_type, $1::uuid, 120::numeric, null, $2::uuid, $3::uuid)`,
  [tostada, enPicking2, palletG],
)

const camionEnDosViajes = await nuevoCamion('PED-030', '4000030', 10)
const viajes = await db.query(
  `select a.task_id as id, t.qty_base from order_line l
   join allocation a on a.order_line_id = l.id join task t on t.id = a.task_id
   where l.order_id = $1 order by t.qty_base`,
  [camionEnDosViajes],
)
check(viajes.rows.length === 2, `la linea se parte en dos viajes (${viajes.rows.length})`)

const surtirTarea = async (tarea, cajas) => {
  await db.query(
    `update task set status = 'IN_PROGRESS', assigned_to = '${jefe}' where id = $1`,
    [tarea],
  )
  return one(`select * from complete_pick($1, 'P-5', $2)`, [tarea, cajas])
}

await surtirTarea(viajes.rows[0].id, Number(viajes.rows[0].qty_base) / 24)
await one(`select * from verificar_linea($1, 'P-5')`, [camionEnDosViajes])
await surtirTarea(viajes.rows[1].id, Number(viajes.rows[1].qty_base) / 24)

const antesDelSegundo = await one(
  `select coalesce(sum(qty_base), 0) as q from stock_movement
   where type = 'SHIP' and product_id = $1`,
  [tostada],
)
await marchamar(camionEnDosViajes)
await one(`select despachar($1)`, [camionEnDosViajes])
const salioEnteroEnDos = await one(
  `select (select coalesce(sum(qty_base), 0) from stock_movement
            where type = 'SHIP' and product_id = $1) - $2::numeric as salio`,
  [tostada, antesDelSegundo.q],
)
check(
  Number(salioEnteroEnDos.salio) === 240,
  `y sale con los dos viajes, no con el que habia bajado cuando escaneo (${salioEnteroEnDos.salio})`,
)

// --- un viaje por pallet, no uno por linea -------------------------------------------------

/*
  El ZRDT trae una linea por cliente, asi que un camion puede pedir veintiuna veces el mismo
  producto. Medido en produccion, el camion 3946128: 244 tareas de surtido para 106 pallets.
  Si las lineas salen del mismo pallet de picking tienen que ser un viaje, no veintiuno.
*/
await como(jefe)

const { id: andenJuntas } = await one(`select id from dock_door where code = 'AND-05'`)
const { id: camionJuntas } = await one(
  `insert into sales_order (code, dock_door_id, transporte)
   values ('PED-JUNTAS', $1, '3946128') returning id`,
  [andenJuntas],
)
// Tres clientes, tres lineas, el mismo producto. Cabe todo en el pallet de picking.
for (const [n, cuanto] of [
  [1, 48],
  [2, 72],
  [3, 24],
]) {
  await one(
    `insert into order_line (order_id, line_no, product_id, packaging_level_id, qty_base)
     values ($1, $2, $3, $4, $5)`,
    [camionJuntas, n, producto, caja, cuanto],
  )
}
await one(
  `select post_movement('RECEIPT'::movement_type, $1::uuid, 300::numeric, null, $2::uuid)`,
  [producto, posicion],
)
await one(`select release_order($1)`, [camionJuntas])

const juntas = await one(
  `select count(distinct t.id)::int as tareas,
          count(*)::int as apartados,
          max(t.qty_base) as pide
   from order_line l
   join allocation a on a.order_line_id = l.id
   join task t on t.id = a.task_id
   where l.order_id = $1`,
  [camionJuntas],
)
check(
  juntas.tareas === 1,
  `tres lineas del mismo pallet de picking son una sola tarea (salieron ${juntas.tareas})`,
)
check(juntas.apartados === 3, 'y cada linea conserva su apartado, que es lo que ve el chequeador')
check(Number(juntas.pide) === 144, 'la tarea pide el total de las tres, junto')

// Y lo que se toma se reparte entre las tres, no se le apunta entero a cada una.
const tareaJuntas = await one(
  `select distinct a.task_id as id from order_line l join allocation a on a.order_line_id = l.id
   where l.order_id = $1`,
  [camionJuntas],
)
await db.query(`update task set status = 'IN_PROGRESS', assigned_to = '${jefe}' where id = $1`, [
  tareaJuntas.id,
])
await one(`select * from complete_pick($1, 'P-1', 6::numeric)`, [tareaJuntas.id])
const repartido = await one(
  `select l.line_no, surtido_de_linea(l.id) as surtido
   from order_line l where l.order_id = $1 order by l.line_no`,
  [camionJuntas],
)
const todas = (
  await db.query(
    `select l.line_no, surtido_de_linea(l.id) as surtido
     from order_line l where l.order_id = $1 order by l.line_no`,
    [camionJuntas],
  )
).rows
check(
  Number(repartido.surtido) === 48,
  `a la primera linea se le apunta lo suyo, no el total (${repartido.surtido})`,
)
check(
  todas.reduce((suma, f) => suma + Number(f.surtido), 0) === 144,
  'y entre las tres suman lo que salio de la bodega, ni mas ni menos',
)

// La vista del camion contaba la tarea entera una vez por linea: 432 surtidas de 144 pedidas.
const progresoJuntas = await one(
  `select pedido, surtido, pendientes from despacho_progreso where id = $1`,
  [camionJuntas],
)
check(
  Number(progresoJuntas.surtido) === 144,
  `el camion dice lo que salio, no la tarea una vez por linea (${progresoJuntas.surtido})`,
)
check(
  Number(progresoJuntas.pendientes) === 0,
  `y las tareas vivas se cuentan por tarea, no por apartado (${progresoJuntas.pendientes})`,
)

// --- el camion se busca por la entrega -----------------------------------------------------

// El chequeador trae la hoja de una parada con su numero de entrega, no el del transporte.
const porEntrega = await one(`select buscar_despacho('0314015681') as id`)
check(porEntrega.id === camion, 'el camion se encuentra por cualquiera de sus entregas')
const conCeros = await one(`select buscar_despacho('0003916464') as id`)
check(conCeros.id === camion, 'y los ceros de la izquierda no lo esconden')
const transporteManda = await one(`select buscar_despacho('3916464') as id`)
check(transporteManda.id === camion, 'y el transporte sigue mandando sobre los demas')

// --- un escaneo marca el producto, no una linea de las veintiuna ---------------------------

// El ZRDT trae una linea por parada, asi que el mismo producto viene repetido. En el anden eso
// no existe: lo que sube es producto, y el chequeador no sabe a que parada va cada caja.
await como(chequeador)
const marcadaJuntas = await one(`select * from verificar_linea($1, 'P-1')`, [camionJuntas])
const chequeadasJuntas = await one(
  `select count(*) filter (where checked_at is not null) as marcadas, count(*) as total
   from order_line where order_id = $1`,
  [camionJuntas],
)
check(
  Number(chequeadasJuntas.marcadas) === 3 && Number(chequeadasJuntas.total) === 3,
  `un escaneo marca las tres lineas del mismo producto (${chequeadasJuntas.marcadas})`,
)
check(
  Number(marcadaJuntas.cajas) === 144,
  `y canta lo que subio de ese producto, no lo de una linea suelta (${marcadaJuntas.cajas})`,
)
const repetidaJuntas = await one(`select * from verificar_linea($1, 'P-1')`, [camionJuntas])
check(repetidaJuntas.ya_estaba === true, 'y el segundo escaneo avisa de que ya estaba')

// --- corregir la cantidad del producto, no la de una parada --------------------------------

/*
  Al chequeador le suben las 144 unidades de un viaje y la hoja le ensena un solo renglon, asi
  que corrige el total. Las paradas se llenan en orden y la ultima se queda corta: de 144 a 120,
  las de 48 y 72 quedan enteras y la de 24 en cero.
*/
await one(`select corregir_chequeo_de_producto($1, 'P-1', 120::numeric)`, [camionJuntas])
const repartoCorregido = (
  await db.query(
    `select line_no, checked_qty_base as subio from order_line
     where order_id = $1 order by line_no`,
    [camionJuntas],
  )
).rows.map((f) => Number(f.subio))
check(
  repartoCorregido.join(',') === '48,72,0',
  `lo que falta se le quita a la ultima parada (${repartoCorregido.join(',')})`,
)
check(
  repartoCorregido.reduce((a, b) => a + b, 0) === 120,
  'y entre las paradas suman lo que el chequeador dijo',
)

// Partir una parada por el medio es normal: de 120 a 100, la de 72 se queda en 52.
await one(`select corregir_chequeo_de_producto($1, 'P-1', 100::numeric)`, [camionJuntas])
const partida = (
  await db.query(
    `select line_no, checked_qty_base as subio from order_line
     where order_id = $1 order by line_no`,
    [camionJuntas],
  )
).rows.map((f) => Number(f.subio))
check(partida.join(',') === '48,52,0', `la parada de en medio se parte (${partida.join(',')})`)

// Y volver a ponerlo todo las deja enteras otra vez: corregir no es un camino de una sola via.
await one(`select corregir_chequeo_de_producto($1, 'P-1', 144::numeric)`, [camionJuntas])
const enteras = (
  await db.query(
    `select checked_qty_base as subio from order_line where order_id = $1 order by line_no`,
    [camionJuntas],
  )
).rows.map((f) => Number(f.subio))
check(enteras.join(',') === '48,72,24', `y se puede devolver al total (${enteras.join(',')})`)

const masDelProducto = await falla(
  `select corregir_chequeo_de_producto($1, 'P-1', 145::numeric)`,
  [camionJuntas],
)
check(
  /no se puede cargar m/i.test(masDelProducto),
  `no se puede cargar mas de lo que bajo al anden (${masDelProducto})`,
)

const mediaUnidad = await falla(`select corregir_chequeo_de_producto($1, 'P-1', 1.5::numeric)`, [
  camionJuntas,
])
check(/entera/i.test(mediaUnidad), `ni media unidad (${mediaUnidad})`)

// --- las dos cosas de las que vive el escaneo rapido (0152) --------------------------------

// Sin este indice, releer la hoja recorre `allocation` entera una vez por linea: 2.5 s en un
// camion de 418. No se nota hasta que la bodega lleva un mes andando, y entonces no se sabe
// por que. Un indice que nadie vigila es un indice que la proxima migracion se lleva.
const porLinea = await one(
  `select count(*)::int as hay from pg_indexes
   where tablename = 'allocation' and indexdef like '%(order_line_id%'`,
)
check(porLinea.hay === 1, 'allocation tiene su indice por linea de pedido')

// Y `surtido_de_linea` cuenta por `task.status = 'DONE'` en vez de preguntarle al libro mayor.
// Eso vale porque cerrar un surtido apunta el movimiento y cierra la tarea en la misma
// transaccion. El dia que alguien cierre una tarea sin apuntar el movimiento, la hoja del
// chequeador empieza a mentir, y eso se ve aqui antes que en el anden.
const cerrada = await one(
  `select t.status::text as estado,
          exists (select 1 from stock_movement sm
                  where sm.task_id = t.id and sm.type = 'PICK') as con_movimiento
   from task t where t.id = $1`,
  [tareaJuntas.id],
)
check(
  cerrada.estado === 'DONE' && cerrada.con_movimiento === true,
  'cerrar un surtido deja el movimiento y el DONE juntos, que es lo que hace valido contar por la tarea',
)

await db.close()
