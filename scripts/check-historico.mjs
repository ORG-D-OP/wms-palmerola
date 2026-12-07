import { bootDb, check } from './lib/boot-db.mjs'

/**
 * El historico de los camiones que entraron y salieron.
 *
 * Lo que aqui se fija: que el historico sea lo que **paso** y no lo que SAP anuncio —un pedido
 * sin un solo pallet bajado no es historia—, que las cantidades que se comparan sean las que
 * se pueden comparar, y que los filtros recorten de verdad: el anden, el producto (que es la
 * pregunta de trazabilidad) y los dos avisos, el camion corto y el descuadre con la hoja.
 */
const db = await bootDb()
const one = async (sql, params) => (await db.query(sql, params)).rows[0]
const todas = async (sql, params) => (await db.query(sql, params)).rows

const { id: jefe } = await one(
  `insert into auth.users (email) values ('jefe@ejemplo.test') returning id`,
)
await db.query(
  `update profile set is_active = true, approved_at = now(), role = 'supervisor',
     full_name = 'Jefa de Bodega' where id = '${jefe}'`,
)
await db.query(`select set_config('request.jwt.claim.sub', '${jefe}', false)`)

const { id: producto } = await one(
  `insert into product (sku, name, base_uom) values ('P-SODA', 'Galleta de soda', 'ST')
   returning id`,
)
await one(
  `insert into packaging_level (product_id, code, qty_base_units) values ($1, 'CASE', 24)
   returning id`,
  [producto],
)
const { id: otro } = await one(
  `insert into product (sku, name, base_uom) values ('P-OTRO', 'Aceite', 'ST') returning id`,
)
const { id: anden } = await one(`select id from dock_door where code = 'AND-03'`)
const { id: anden2 } = await one(`select id from dock_door where code = 'AND-04'`)

// --- ingresos -------------------------------------------------------------------------------

// El camion que descargo: tres pallets, uno contado de menos y uno que no llego.
const { id: cerrado } = await one(
  `insert into inbound_doc (pedido, transporte, entrega, origin_plant, status, cajas_sap,
     dock_door_id, cierre_nota)
   values ('60200001', '3900001', '0314000001', 'PLANTA-SPS', 'CLOSED', 100, $1,
     'Solo venian tres pallets')
   returning id`,
  [anden],
)
await db.query(
  `insert into inbound_pallet (doc_id, pallet_code, product_id, qty_cases, received_at,
     received_cases)
   values ($1, 'SN-0001', $2, 16, now(), 12), ($1, 'SN-0002', $2, 20, now(), 20)`,
  [cerrado, producto],
)
await db.query(
  `insert into inbound_pallet (doc_id, pallet_code, product_id, qty_cases, no_llego_at)
   values ($1, 'SN-0003', $2, 30, now())`,
  [cerrado, producto],
)

// El que SAP anuncio y nadie toco: no es historia, es lista de espera.
await one(
  `insert into inbound_doc (pedido, transporte, status, cajas_sap)
   values ('60200002', '3900002', 'EXPECTED', 50) returning id`,
)

// Y uno viejo, para el filtro de fechas.
const { id: viejo } = await one(
  `insert into inbound_doc (pedido, transporte, status, dock_door_id, updated_at)
   values ('60200003', '3900003', 'CLOSED', $1, now() - interval '60 days') returning id`,
  [anden],
)
await db.query(
  `insert into inbound_pallet (doc_id, pallet_code, product_id, qty_cases, received_at,
     received_cases)
   values ($1, 'SN-0009', $2, 10, now() - interval '60 days', 10)`,
  [viejo, otro],
)

const ingresos = (args = {}) =>
  todas(
    `select * from historico_de_ingresos(
       p_texto => $1, p_anden => $2, p_dias => $3, p_solo => $4)`,
    // `args.dias ?? 30` convertiria en 30 el nulo de «sin limite de fecha», que es justo uno de
    // los casos a probar: aqui el nulo es una respuesta, no la falta de una.
    [args.texto ?? null, args.anden ?? null, 'dias' in args ? args.dias : 30, args.solo ?? null],
  )

const todosLosIngresos = await ingresos()
check(
  todosLosIngresos.length === 1,
  `el pedido anunciado y sin tocar no es historia (salieron ${todosLosIngresos.length})`,
)

const camion = todosLosIngresos[0]
check(camion.pedido === '60200001', 'sale el camion que descargo')
check(camion.pallets === 3, `cuenta los tres pallets de la hoja (${camion.pallets})`)
check(camion.recibidos === 2, `y los que bajaron de verdad: 2 (${camion.recibidos})`)
check(camion.no_llegaron === 1, `y el que no llego: 1 (${camion.no_llegaron})`)
check(
  Number(camion.cajas_hoja) === 36 && Number(camion.cajas_contadas) === 32,
  `compara la hoja con lo contado, 36 contra 32, y deja fuera el que no llego (${camion.cajas_hoja} / ${camion.cajas_contadas})`,
)
check(Number(camion.cajas_sap) === 100, 'y trae lo que decia SAP del pedido entero')
check(camion.productos === 1, 'cuenta los productos que bajaron, no los pallets')
check(camion.anden === 'AND-03', 'dice en que anden se descargo')
check(camion.nota === 'Solo venian tres pallets', 'y por que se cerro corto')
check(camion.renglones === 1, 'y cuantos camiones cumplen, para avisar del tope')

// El de hace 60 dias esta fuera de los 30, y aparece cuando se pide mas atras.
check((await ingresos({ dias: 90 })).length === 2, 'con 90 dias atras sale tambien el viejo')
check((await ingresos({ dias: null })).length === 2, 'y sin limite de fecha salen los dos')

check((await ingresos({ anden: 'AND-03' })).length === 1, 'el filtro de anden deja el suyo')
check((await ingresos({ anden: 'AND-04' })).length === 0, 'y el de otro anden no devuelve nada')

// Trazabilidad: en que camion vino este producto.
check(
  (await ingresos({ texto: 'P-SODA' })).length === 1,
  'se encuentra por el SKU de lo que trajo',
)
check((await ingresos({ texto: 'soda' })).length === 1, 'y por el nombre del producto')
check((await ingresos({ texto: '3900001' })).length === 1, 'y por el transporte')
check((await ingresos({ texto: 'PLANTA-SPS' })).length === 1, 'y por la planta de origen')
check((await ingresos({ texto: 'P-OTRO' })).length === 0, 'y lo que no trajo no lo trae')

check((await ingresos({ solo: 'corto' })).length === 1, '«corto» es el que tuvo un no llego')
check(
  (await ingresos({ solo: 'descuadre' })).length === 1,
  '«descuadre» es el que conto distinto de la hoja',
)
check(
  (await ingresos({ solo: 'descuadre', dias: 90 })).length === 1,
  'y el que conto igual que la hoja no es descuadre',
)

// --- despachos ------------------------------------------------------------------------------

const { id: pos } = await one(`select id from location where code = 'F1-001-11'`)
await one(
  `select post_movement('RECEIPT'::movement_type, $1::uuid, 480::numeric, null, $2::uuid)`,
  [producto, pos],
)
const { id: existencia } = await one(`select id from stock where location_id = $1`, [pos])

const { id: salido } = await one(
  `insert into sales_order (code, customer, transporte, entregas, dock_door_id, status,
     released_at, shipped_at, released_by, ship_note)
   values ('PED-900', 'Walmart', '3946128', array['0314015681'], $1, 'SHIPPED',
     now() - interval '90 minutes', now(), $2, 'Faltaron cajas de soda')
   returning id`,
  [anden, jefe],
)

// Dos lineas: una que el chequeador corrigio a menos, y una que no corrigio nada y vale por lo
// que se surtio, que es la misma cuenta que canta la pantalla del anden.
const { id: linea1 } = await one(
  `insert into order_line (order_id, line_no, product_id, qty_base, checked_at, checked_by,
     checked_qty_base)
   values ($1, 1, $2, 240, now(), $3, 120) returning id`,
  [salido, producto, jefe],
)
const { id: linea2 } = await one(
  `insert into order_line (order_id, line_no, product_id, qty_base, checked_at, checked_by)
   values ($1, 2, $2, 240, now(), $3) returning id`,
  [salido, producto, jefe],
)
const { id: tarea } = await one(
  `insert into task (type, status, product_id, qty_base, completed_at, from_location_id)
   values ('PICK', 'DONE', $1, 240, now(), $2) returning id`,
  [producto, pos],
)
await db.query(
  `insert into allocation (order_line_id, stock_id, qty_base, task_id) values ($1, $2, 240, $3)`,
  [linea2, existencia, tarea],
)

// Y uno que no ha salido: el historico es de los que salieron.
await one(
  `insert into sales_order (code, customer, transporte, dock_door_id, status)
   values ('PED-901', 'Despensa', '3946129', $1, 'PICKING') returning id`,
  [anden2],
)

const despachos = (args = {}) =>
  todas(
    `select * from historico_de_despachos(
       p_texto => $1, p_anden => $2, p_dias => $3, p_solo => $4)`,
    [args.texto ?? null, args.anden ?? null, 'dias' in args ? args.dias : 30, args.solo ?? null],
  )

const salidos = await despachos()
check(salidos.length === 1, `el camion que no ha salido no es historia (${salidos.length})`)

const salida = salidos[0]
check(salida.lineas === 2, `cuenta las lineas de la hoja (${salida.lineas})`)
check(Number(salida.pedidas) === 480, `y lo pedido: 480 (${salida.pedidas})`)
check(
  Number(salida.subieron) === 360,
  `lo que subio es lo corregido mas lo surtido: 120 + 240 (${salida.subieron})`,
)
check(salida.chequeadas === 2, 'y cuantas lineas se chequearon')
check(salida.anden === 'AND-03', 'dice de que anden salio')
check(salida.cliente === 'Walmart', 'y para quien')
check(salida.entregas?.length === 1, 'y las entregas de sus paradas')
check(salida.abrio === 'Jefa de Bodega', 'quien lo abrio, por su nombre')
check(salida.chequeo === 'Jefa de Bodega', 'y quien lo chequeo')
check(
  salida.minutos === 90,
  `cuanto tardo de abrirlo a salir: 90 minutos (${salida.minutos})`,
)
check(salida.nota === 'Faltaron cajas de soda', 'y por que salio corto')

check((await despachos({ anden: 'AND-03' })).length === 1, 'el filtro de anden deja el suyo')
check((await despachos({ anden: 'AND-04' })).length === 0, 'y el de otro anden no trae nada')
check((await despachos({ texto: 'Walmart' })).length === 1, 'se encuentra por el cliente')
check((await despachos({ texto: '0314015681' })).length === 1, 'y por la entrega de una parada')
check((await despachos({ texto: 'soda' })).length === 1, 'y por el producto que se llevo')
check((await despachos({ texto: 'P-OTRO' })).length === 0, 'y por uno que no se llevo, no')
check((await despachos({ solo: 'corto' })).length === 1, '«corto» es el que subio menos de lo pedido')

// Y el que se llevo todo lo pedido no es corto.
await db.query(`update order_line set checked_qty_base = 240 where id = $1`, [linea1])
check(
  (await despachos({ solo: 'corto' })).length === 0,
  'el que subio todo lo pedido deja de ser corto',
)

// --- lo que nadie chequeo no es cero (0155) -------------------------------------------------

/*
  El camion que salio sin que nadie chequeara una sola linea, y cuyos apartados ya no estan: de
  ese no consta que subio. Decir «subio 0» y «faltaron todas» es inventarle un faltante a la
  bodega. Pasa de verdad con cinco de los ocho camiones que han salido, porque el rastro que lo
  contestaba se vacio el 3 de diciembre.
*/
const { id: aCiegas } = await one(
  `insert into sales_order (code, customer, transporte, dock_door_id, status, released_at,
     shipped_at, ship_note)
   values ('PED-902', 'Despensa', '3946130', $1, 'SHIPPED', now() - interval '30 minutes',
     now(), 'Solo subio un pallet') returning id`,
  [anden2],
)
await db.query(
  `insert into order_line (order_id, line_no, product_id, qty_base) values ($1, 1, $2, 960)`,
  [aCiegas, producto],
)

const ciego = (await despachos({ anden: 'AND-04' }))[0]
check(ciego !== undefined, 'el camion que salio sin chequear sigue saliendo en el historico')
check(ciego.sin_dato === 1, `y dice de cuantas lineas no consta nada (${ciego?.sin_dato})`)
check(Number(ciego.subieron) === 0, 'su suma de lo que subio es cero, porque no hay que sumar')
check(
  (await despachos({ solo: 'corto', anden: 'AND-04' })).length === 0,
  'pero «salio corto» no lo señala: de ese no se sabe si fue corto o completo',
)
check(
  (await despachos({ solo: 'sin_chequear', anden: 'AND-04' })).length === 1,
  'y «salio sin chequear» si lo señala, que es lo que de verdad pasó',
)

const sinConstancia = await todas(`select * from detalle_de_despacho($1)`, [aCiegas])
check(
  sinConstancia[0].consta === false,
  'y linea por linea lo dice con una columna, no con un cero',
)

// --- el desglose de cada camion -------------------------------------------------------------

const pallets = await todas(`select * from detalle_de_ingreso($1)`, [cerrado])
check(pallets.length === 3, `el desglose trae los tres pallets de la hoja (${pallets.length})`)
check(
  pallets.filter((p) => p.no_llego).length === 1,
  'y senala el que no llego, en vez de esconderlo',
)
const contado = pallets.find((p) => p.pallet === 'SN-0001')
check(
  Number(contado.cajas_hoja) === 16 && Number(contado.cajas_contadas) === 12,
  `cada pallet dice la hoja y lo contado: 16 contra 12 (${contado?.cajas_hoja} / ${contado?.cajas_contadas})`,
)
check(contado.sku === 'P-SODA', 'y de que producto era')
check(
  /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/.test(contado.recibido ?? ''),
  `la hora viene armada y no en crudo (${contado?.recibido})`,
)

// --- quien recibio y quien chequeo (0156) ---------------------------------------------------

check(
  camion.recibieron === 'Jefa de Bodega',
  `el camion dice quien lo bajo (${camion.recibieron})`,
)
check(
  contado.recibio === 'Jefa de Bodega',
  `y cada pallet dice quien lo conto (${contado?.recibio})`,
)
check(
  pallets.find((p) => p.no_llego).recibio === null,
  'el que no llego no tiene quien lo reciba, y no se le inventa uno',
)

/*
  Corregir las cajas despues no le cambia el dueño al recibo: el que lo bajo y lo conto es el
  que responde por el, aunque el jefe corrija el numero una hora mas tarde.
*/
const { id: otraPersona } = await one(
  `insert into auth.users (email) values ('aux@ejemplo.test') returning id`,
)
await db.query(
  `update profile set is_active = true, approved_at = now(), role = 'auxiliar',
     full_name = 'Auxiliar Dos' where id = '${otraPersona}'`,
)
await db.query(`select set_config('request.jwt.claim.sub', '${otraPersona}', false)`)
await db.query(
  `update inbound_pallet set received_cases = 11 where doc_id = $1 and pallet_code = 'SN-0001'`,
  [cerrado],
)
const trasCorregir = await one(
  `select pr.full_name from inbound_pallet p join profile pr on pr.id = p.received_by
   where p.doc_id = $1 and p.pallet_code = 'SN-0001'`,
  [cerrado],
)
check(
  trasCorregir.full_name === 'Jefa de Bodega',
  `corregir las cajas no le cambia el dueño al recibo (${trasCorregir?.full_name})`,
)
await db.query(`select set_config('request.jwt.claim.sub', '${jefe}', false)`)

const lineas = await todas(`select * from detalle_de_despacho($1)`, [salido])
check(lineas.length === 2, `el desglose del despacho trae sus dos lineas (${lineas.length})`)
check(
  lineas[0].chequeo === 'Jefa de Bodega',
  `y quien firmo cada linea, no solo quien chequeo el camion (${lineas[0]?.chequeo})`,
)
check(
  Number(lineas[0].pedidas) === 240 && Number(lineas[0].subieron) === 240,
  'la linea corregida dice lo pedido y lo que subio',
)
check(
  Number(lineas[1].surtidas) === 240 && Number(lineas[1].subieron) === 240,
  `la que nadie corrigio vale por lo surtido (${lineas[1]?.subieron})`,
)
check(
  lineas[1].desde?.includes('F1-001-11'),
  `y dice de que posicion salio (${lineas[1]?.desde})`,
)
check(lineas[0].desde === null, 'la que no tuvo tarea no inventa una posicion')

await db.close()
