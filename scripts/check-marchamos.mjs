import { bootDb, check } from './lib/boot-db.mjs'

/**
 * Los marchamos: los plastiquitos con numero que cierran las puertas del camion.
 *
 * Lo que aqui se fija, en orden de importancia:
 *
 *  1. **Un camion no sale sin marchamos, ni forzado.** El camion corto sale escribiendo por
 *     que; el camion sin marchamo no sale de ninguna manera. Esa diferencia es de Jose.
 *  2. **Y el camino no se cierra:** el que sale corto, el que nadie chequeo y el que se fuerza
 *     tienen todos donde poner el marchamo antes de cerrarse. Si alguno no lo tuviera, el
 *     chequeador se queda con un camion que no puede cerrar y un cliente esperando.
 *  3. Lo de antes del 07/12/2026 no se juzga: los camiones que ya salieron sin marchamo se
 *     quedan como estan y un update cualquiera sobre esas filas no se estrella.
 *  4. Quien puso cada uno y a que hora, que es la pregunta de cuando un cliente reclama.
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

const jefe = await gente('jefe@ejemplo.test', 'supervisor')
const chequeador = await gente('ana@ejemplo.test', 'chequeador')
const operario = await gente('aux@ejemplo.test', 'auxiliar')

await como(jefe)

// --- un camion surtido y chequeado, listo para cerrarse ----------------------------------

const { id: producto } = await one(
  `insert into product (sku, name, base_uom) values ('P-1', 'Galleta', 'ST') returning id`,
)
await one(
  `insert into packaging_level (product_id, code, qty_base_units) values ($1, 'CASE', 24)`,
  [producto],
)
await one(`select reasignar_area_por_codigo('F1-001-11', 'PICKING') as n`)
const { id: posicion } = await one(`select id from location where code = 'F1-001-11'`)
const { id: anden } = await one(`select id from dock_door where code = 'AND-01'`)

/** Un camion con una linea, surtido, chequeado y a un paso de salir. */
async function camionListo(code) {
  await como(jefe)
  const { id } = await one(
    `insert into sales_order (code, customer, transporte, status, dock_door_id)
     values ($1, 'Pulperia', $1, 'DRAFT', $2) returning id`,
    [code, anden],
  )
  await one(
    `insert into order_line (order_id, line_no, product_id, qty_base)
     values ($1, 1, $2, 48)`,
    [id, producto],
  )
  await one(
    `select post_movement('RECEIPT'::movement_type, $1::uuid, 480::numeric, null, $2::uuid)`,
    [producto, posicion],
  )
  await one(`select release_order($1)`, [id])
  for (const t of await todas(
    `select t.id from task t
     join allocation a on a.task_id = t.id
     join order_line l on l.id = a.order_line_id
     where l.order_id = $1 and t.status <> 'DONE'`,
    [id],
  )) {
    // La tarea se toma a mano: lo que aqui se prueba son los marchamos, no la cola.
    await db.query(`update task set status = 'IN_PROGRESS', assigned_to = $2 where id = $1`, [
      t.id,
      jefe,
    ])
    await one(`select * from complete_pick($1, 'P-1', 2::numeric)`, [t.id])
  }
  await one(`select * from verificar_linea($1, 'P-1')`, [id])
  return id
}

const camion = await camionListo('T-100')

// --- 1. sin marchamos no sale, y lo dice claro -------------------------------------------

const sinMarchamo = await falla(`select despachar($1)`, [camion])
check(
  sinMarchamo?.includes('marchamos'),
  'un camion chequeado y completo no sale sin marchamos',
)
check(
  sinMarchamo?.includes('antes de cerrarlo'),
  'y el mensaje dice que se anoten, no solo que falta algo',
)

const sigueAbierto = await one(`select status from sales_order where id = $1`, [camion])
check(sigueAbierto.status !== 'SHIPPED', 'y el camion se queda abierto, no a medio cerrar')

// Forzarlo con razon escrita tampoco: el faltante se explica, el marchamo no se inventa.
const forzado = await falla(`select despachar($1, true, 'el cliente lo recibe asi')`, [camion])
check(
  forzado?.includes('marchamos'),
  'ni forzandolo con razon escrita: eso vale para el camion corto, no para esto',
)

// --- 2. con marchamo sale ----------------------------------------------------------------

await como(chequeador)
const puesto = await one(`select * from poner_marchamo($1, '441829')`, [camion])
check(puesto.repetido === false, 'un marchamo nuevo no esta repetido en ningun otro camion')
check(puesto.en_el_camion === '', 'y no hay otro camion que nombrar')

await como(jefe)
await one(`select despachar($1)`, [camion])
const salio = await one(`select status from sales_order where id = $1`, [camion])
check(salio.status === 'SHIPPED', 'con su marchamo, el camion sale')

// --- 3. el camino del camion corto y del que nadie chequeo -------------------------------

// Este es el que pregunto Jose: el bloque de marchamos sale cuando ya esta todo chequeado,
// y un camion puede cerrarse sin estarlo. Si por ahi no se pudiera poner el marchamo, seria
// un camino cerrado.
const aMedias = await one(
  `insert into sales_order (code, customer, transporte, status, dock_door_id)
   values ('T-101', 'Pulperia', 'T-101', 'DRAFT', $1) returning id`,
  [anden],
)
await one(
  `insert into order_line (order_id, line_no, product_id, qty_base) values ($1, 1, $2, 480)`,
  [aMedias.id, producto],
)
await one(`select release_order($1)`, [aMedias.id])

await como(chequeador)
const enCorto = await one(`select * from poner_marchamo($1, '441830')`, [aMedias.id])
check(
  enCorto.repetido === false,
  'al camion sin chequear y sin surtir tambien se le puede poner el marchamo',
)

await como(jefe)
await one(`select despachar($1, true, 'no habia producto y el cliente lo recibe asi')`, [
  aMedias.id,
])
check(
  (await one(`select status from sales_order where id = $1`, [aMedias.id])).status === 'SHIPPED',
  'y asi el camion corto se cierra: no queda ningun camino cerrado',
)

// --- 4. hasta tres, y ni uno repetido ----------------------------------------------------

const tresCamion = await camionListo('T-102')
await como(chequeador)
await one(`select * from poner_marchamo($1, '000001')`, [tresCamion])
await one(`select * from poner_marchamo($1, '000002')`, [tresCamion])
await one(`select * from poner_marchamo($1, '000003')`, [tresCamion])

const cuarto = await falla(`select * from poner_marchamo($1, '000004')`, [tresCamion])
check(cuarto?.includes('hasta 3 marchamos'), 'un camion lleva tres marchamos y no cuatro')

const repetido = await falla(`select * from poner_marchamo($1, '000001')`, [tresCamion])
check(
  repetido?.includes('ya está anotado'),
  'el mismo numero no se cuenta dos veces en el mismo camion, ni con espacios de mas',
)

const vacio = await falla(`select * from poner_marchamo($1, '   ')`, [tresCamion])
check(vacio?.includes('Escribe o escanea'), 'y un marchamo en blanco no es un marchamo')

// Y no se rellenan los ceros que falten. Rellenar daria por bueno cualquier numero corto
// teclado por error, y no se sabria hasta que el papel no cuadrara.
const corto = await falla(`select * from poner_marchamo($1, '441')`, [tresCamion])
check(corto?.includes('trae 3'), 'cinco digitos o tres no se rellenan con ceros: no entran')
check(
  corto?.includes('ceros de adelante'),
  'y se dice por que, que el perno verde lleva ceros y la mano los salta',
)

// El escaneo que se fue al campo de al lado. La caja de los marchamos aparece debajo de la de
// productos y se queda con lo que teclea el lector, asi que esto pasa de verdad: el chequeador
// vuelve a escanear una caja para corregirla y el codigo cae en el marchamo.
await one(
  `insert into barcode (packaging_level_id, code, symbology)
   select id, '7501234567893', 'EAN13' from packaging_level where product_id = $1`,
  [producto],
)
const deProducto = await falla(`select * from poner_marchamo($1, '7501234567893')`, [tresCamion])
check(
  deProducto?.includes('6 dígitos'),
  'el codigo de una caja se para por el largo: trece digitos no son un marchamo',
)
const deSku = await falla(`select * from poner_marchamo($1, 'P-1')`, [tresCamion])
check(deSku?.includes('sin letras'), 'y el SKU se para por las letras')

// Y el control de producto sigue haciendo falta para el caso que el largo no caza: un codigo
// de caja de seis digitos, que pasaria por marchamo sin que nadie lo notara.
await one(
  `insert into barcode (packaging_level_id, code, symbology)
   select id, '123456', 'INTERNO' from packaging_level where product_id = $1`,
  [producto],
)
const seisDeProducto = await falla(`select * from poner_marchamo($1, '123456')`, [tresCamion])
check(
  seisDeProducto?.includes('de un producto'),
  'un codigo de caja de seis digitos si lo caza el control de producto',
)

// El mismo numero en otro camion avisa, pero no se rechaza: un marchamo es de un solo uso,
// asi que repetido es casi siempre un digito mal leido, y el que lo tiene en la mano decide.
const otro = await camionListo('T-103')
const aviso = await one(`select * from poner_marchamo($1, '441829')`, [otro])
check(aviso.repetido === true, 'un numero que ya salio en otro camion avisa')
check(aviso.en_el_camion === 'T-100', 'y dice en cual, para poder ir a mirarlo')
check(
  (await one(`select count(*)::int as n from despacho_marchamo where order_id = $1`, [otro])).n ===
    1,
  'pero se anota igual: avisar no es rechazar',
)

// Y mira los dos lados: el plastiquito que se leyo al recibir un camion es el mismo que
// alguien puede teclear al despachar otro. Hasta la 0169 esto no avisaba nada.
const { id: queLlego } = await one(
  `insert into inbound_doc (pedido, transporte, status)
   values ('PED-800', 'CAM-800', 'RECEIVING') returning id`,
)
await one(`select * from poner_marchamo_de_ingreso($1, '770077')`, [queLlego])
const deEntrada = await one(`select * from poner_marchamo($1, '770077')`, [otro])
check(
  deEntrada.repetido === true && deEntrada.en_el_camion === 'CAM-800',
  'y avisa aunque el numero se haya leido en un ingreso: son los mismos plastiquitos',
)

// --- 5. quien lo puso y a que hora -------------------------------------------------------

// Los tres de un golpe, en una sola transaccion. Asi se metieron al probar la 0157 contra la
// base y volvieron al reves: `now()` es la hora de arranque de la transaccion, asi que las tres
// filas quedaban con la misma hora y el orden no lo decidia nadie. Desde la pantalla cada
// marchamo es su propia llamada, pero una pantalla que deje escribir los tres y guardar los
// meteria asi, y el orden de los marchamos es el orden de las puertas.
const deUnGolpe = await camionListo('T-104')
await db.query(`begin`)
await one(`select * from poner_marchamo($1, '000021')`, [deUnGolpe])
await one(`select * from poner_marchamo($1, '000022')`, [deUnGolpe])
await one(`select * from poner_marchamo($1, '000023')`, [deUnGolpe])
await db.query(`commit`)

// Y con la misma hora a la fuerza, que es lo que fallo en el CI: el reloj no siempre
// distingue tres inserciones seguidas, y una hora no es un orden.
await db.query(
  `update despacho_marchamo set puesto_at = '2026-12-07 20:00:00+00' where order_id = $1`,
  [deUnGolpe],
)
check(
  (await todas(`select * from marchamos_del_camion($1)`, [deUnGolpe]))
    .map((m) => m.codigo)
    .join(' ') === '000021 000022 000023',
  'tres marchamos con la misma hora salen en el orden en que se pusieron, no al azar',
)

const lista = await todas(`select * from marchamos_del_camion($1)`, [tresCamion])
check(lista.length === 3, 'los tres marchamos salen')
check(
  lista.map((m) => m.codigo).join(' ') === '000001 000002 000003',
  'y en el orden en que se pusieron, que es el de las puertas',
)
check(lista[0].puso === 'ana', 'con el nombre de quien lo puso')
check(
  /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/.test(lista[0].cuando),
  'y la hora ya armada con el reloj de la bodega, no cruda',
)

// --- 6. un marchamo mal tecleado se quita, y despues de salir ya no ---------------------

await one(`select quitar_marchamo($1, '000003')`, [tresCamion])
check(
  (await todas(`select * from marchamos_del_camion($1)`, [tresCamion])).length === 2,
  'un numero mal tecleado se quita mientras el camion no haya salido',
)

const yaSalio = await falla(`select * from poner_marchamo($1, '000009')`, [camion])
check(yaSalio?.includes('ya salió'), 'al camion que ya salio no se le añaden marchamos')
const noSeQuita = await falla(`select quitar_marchamo($1, '441829')`, [camion])
check(noSeQuita?.includes('ya salió'), 'ni se le quitan: lo que salio queda congelado')

// --- 6b. y el que esta mal pero cabe en la regla se corrige en su renglon ---------------

// 105908 por 105907 son seis digitos y estan mal: ninguna regla lo ve, asi que se edita.
const beto = await gente('beto@ejemplo.test', 'chequeador')
await como(beto)
await one(`select * from cambiar_marchamo($1, '000002', '000012')`, [tresCamion])

const tras = await todas(`select * from marchamos_del_camion($1)`, [tresCamion])
check(
  tras.map((m) => m.codigo).join(' ') === '000001 000012',
  'el numero corregido se queda en su renglon: el orden de la lista es el de las puertas',
)
check(
  tras[1].puso === 'ana' && tras[1].corrigio === 'beto',
  'y quedan las dos firmas: quien anoto el plastiquito y quien puso el numero que consta',
)
check(tras[0].corrigio === '', 'el que nadie toco no tiene nada que contar')

const aOtroQueEsta = await falla(`select * from cambiar_marchamo($1, '000012', '000001')`, [tresCamion])
check(
  aOtroQueEsta?.includes('ya está anotado'),
  'no se corrige a un numero que ya esta en el mismo camion',
)

const malAlCorregir = await falla(`select * from cambiar_marchamo($1, '000012', 'AB12')`, [tresCamion])
check(malAlCorregir?.includes('sin letras'), 'y la regla del formato vale igual al corregir')

const noEsta = await falla(`select * from cambiar_marchamo($1, '777777', '888888')`, [tresCamion])
check(noEsta?.includes('no está anotado'), 'y corregir uno que no esta en el camion lo dice')

// El aviso del numero repetido vale igual corrigiendo: quien acaba de arreglar un digito y
// cae en el marchamo de otro camion probablemente lo arreglo mal.
const avisoAlCorregir = await one(`select * from cambiar_marchamo($1, '000012', '441829')`, [
  tresCamion,
])
check(
  avisoAlCorregir.repetido === true,
  'corrigiendo tambien se avisa que ese numero ya se uso en otro camion',
)
// Y nombra el ultimo sitio donde se vio el numero, no el ultimo camion que salio: 441829
// esta en T-100, que ya se fue, y en T-103, que sigue en el anden. El que se puede ir a
// mirar es el segundo.
check(
  avisoAlCorregir.en_el_camion === 'T-103',
  'y nombra el camion donde se vio de ultimo, que es el que se puede ir a mirar',
)
const sinAviso = await one(`select * from cambiar_marchamo($1, '441829', '000013')`, [tresCamion])
check(sinAviso.repetido === false, 'y cuando el numero es nuevo no se avisa de nada')

const noSeCorrige = await falla(`select * from cambiar_marchamo($1, '441829', '441820')`, [camion])
check(
  noSeCorrige?.includes('ya salió'),
  'el camion que ya salio no se corrige: lo que salio queda congelado',
)

// --- 7. los permisos --------------------------------------------------------------------

await como(operario)
const sinPermiso = await falla(`select * from poner_marchamo($1, '000011')`, [tresCamion])
check(sinPermiso?.includes('chequeador'), 'el marchamo lo pone el chequeador, no el auxiliar')

// --- 8. y nadie lo edita por la API -----------------------------------------------------

check(
  (
    await todas(
      `select cmd from pg_policies where tablename = 'despacho_marchamo' and cmd <> 'SELECT'`,
    )
  ).length === 0,
  'la tabla no tiene politica de escritura: se entra y se quita por las funciones',
)
check(
  (
    await one(
      `select has_table_privilege('authenticated', 'despacho_marchamo', 'update') as puede`,
    )
  ).puede === false,
  'y por la API no se puede reescribir un marchamo ya anotado',
)

// --- 9. lo de antes no se juzga ---------------------------------------------------------

await como(jefe)
const viejo = await one(
  `insert into sales_order (code, customer, transporte, status, shipped_at, dock_door_id)
   values ('T-VIEJO', 'Despensa', 'T-VIEJO', 'SHIPPED', now() - interval '20 days', $1)
   returning id`,
  [anden],
)
check(viejo.id !== undefined, 'un camion que ya salio sin marchamo se puede cargar al historico')

const tocarlo = await falla(
  `update sales_order set ship_note = 'nota puesta despues' where id = $1`,
  [viejo.id],
)
check(tocarlo === null, 'y tocarle otra cosa a esa fila no se estrella por los marchamos')

// --- 10. en el historico salen, y se busca por ellos ------------------------------------

const enHistorico = await todas(`select * from historico_de_despachos(null, null, null, null)`)
const delCamion = enHistorico.find((c) => c.transporte === 'T-100')
check(
  (delCamion?.marchamos ?? []).join() === '441829',
  'el historico dice con que marchamo salio el camion',
)
check(
  (enHistorico.find((c) => c.transporte === 'T-VIEJO')?.marchamos ?? null) === null,
  'y del camion de antes no dice ninguno, que es la verdad: no se anotaron',
)

const porMarchamo = await todas(
  `select transporte from historico_de_despachos('441829', null, null, null)`,
)
check(
  porMarchamo.length === 1 && porMarchamo[0].transporte === 'T-100',
  'y se puede buscar un camion por su marchamo, que es la pregunta del cliente que reclama',
)
