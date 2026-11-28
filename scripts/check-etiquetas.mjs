// La etiqueta de pallet y su cola de impresion.
//
// La 0125 llego sin ninguna comprobacion, y de ahi salieron los dos fallos que arregla la 0128:
// `created_by` no se llenaba nunca, y la politica `for all` dejaba reescribir el ZPL de un
// trabajo ajeno o borrarlo. Aqui tambien queda escrito el invariante del que depende la vista,
// que es de la 0022 y no es evidente leyendo la 0125.

import { bootDb, check } from './lib/boot-db.mjs'

const db = await bootDb()
const one = async (sql, params) => (await db.query(sql, params)).rows[0]
const fails = async (sql, params) =>
  db.query(sql, params).then(
    () => null,
    (e) => e.message,
  )

const { id: yo } = await one(
  `insert into auth.users (email) values ('etiquetas@ejemplo.test') returning id`,
)
const { id: otro } = await one(
  `insert into auth.users (email) values ('etiquetas-otro@ejemplo.test') returning id`,
)
const como = (id) => db.query(`select set_config('request.jwt.claim.sub', '${id}', false)`)

// `is_active` hace falta: `roles_de_la_sesion` no devuelve nada sin el, y de ella cuelga
// `has_role`, que es lo que miran las politicas de la cola.
await db.query(
  `update profile set role = 'auxiliar', is_active = true, approved_at = now()
   where id in ('${yo}', '${otro}')`,
)

// Uno con caja de recibo y otro sin ella, que es la diferencia que decide si la etiqueta
// cuenta en cajas o en unidades.
const { id: conCaja } = await one(
  `insert into product (sku, name, base_uom) values ('E-1', 'Jabon azul', 'ST') returning id`,
)
const { id: sinCaja } = await one(
  `insert into product (sku, name, base_uom) values ('E-2', 'Aceite a granel', 'ST') returning id`,
)
await db.query(
  `insert into packaging_level (product_id, code, qty_base_units, is_receipt_unit)
   values ($1, 'CASE', 24, true)`,
  [conCaja],
)

const { id: posicion } = await one(
  `select l.id from location l
   join location_area la on la.location_id = l.id and la.valid_to is null
   join area a on a.id = la.area_id and a.is_active
   limit 1`,
)

const pallet = async (code) =>
  (await one(`insert into lpn (code) values ($1) returning id`, [code])).id

const saldo = (lpnId, productId, qty, lote) =>
  db.query(
    `insert into stock (lpn_id, product_id, location_id, qty_base, lot, expiry_date)
     values ($1, $2, $3, $4, $5, '2027-04-24')`,
    [lpnId, productId, posicion, qty, lote],
  )

// -----------------------------------------------------------------------------------------
// Lo que la etiqueta ensena de un pallet
// -----------------------------------------------------------------------------------------

const uno = await pallet('WMS-00000001')
await saldo(uno, conCaja, 240, 'L2601')

await como(yo)
const fila = await db.query(
  `select sku, producto, lot, qty_base, por_caja
   from etiqueta_de_pallet where matricula = 'WMS-00000001'`,
)
check(fila.rows.length === 1, 'la etiqueta de un pallet es una fila')
check(fila.rows[0].sku === 'E-1', 'con su producto')
check(fila.rows[0].lot === 'L2601', 'y su lote')
check(Number(fila.rows[0].qty_base) === 240, 'y su saldo')
check(Number(fila.rows[0].por_caja) === 24, 'y cuantas unidades lleva la caja: 240 son 10 cajas')

// El que no tiene unidad de recibo deja `por_caja` nulo, y entonces la etiqueta dice unidades.
// Con el `?? 1` que habia antes, un pallet de 480 unidades imprimia «480 cajas».
const granel = await pallet('WMS-00000002')
await saldo(granel, sinCaja, 480, 'L2608')
const sinFactor = await one(
  `select por_caja, qty_base from etiqueta_de_pallet where matricula = 'WMS-00000002'`,
)
check(
  sinFactor.por_caja === null && Number(sinFactor.qty_base) === 480,
  'el producto sin caja de recibo no trae factor: la etiqueta no puede contar en cajas',
)

// Un pallet sin saldo no se etiqueta: ya se movio o se consumio, y las filas en cero son
// historia, no existencia.
const vacio = await pallet('WMS-00000003')
await saldo(vacio, conCaja, 0, 'L2601')
const sinSaldo = await db.query(
  `select 1 from etiqueta_de_pallet where matricula = 'WMS-00000003'`,
)
check(sinSaldo.rows.length === 0, 'y un pallet sin saldo no sale: no hay nada que etiquetar')

// -----------------------------------------------------------------------------------------
// El invariante del que depende todo esto (0022)
// -----------------------------------------------------------------------------------------
//
// La 0125 dice que suma el saldo «porque el mismo pallet puede tener saldo en mas de una fila
// de stock si paso por varias posiciones», y que un pallet es de un producto, un lote y un
// vencimiento, comprobado en los pallets de planta. Lo primero no puede pasar y lo segundo no
// hace falta comprobarlo: `un_lugar_por_pallet` lo prohibe desde la 0022. Queda escrito aqui
// porque es lo que garantiza que `maybeSingle()` nunca se cae por dos filas, y leyendo la 0125
// no se sabe.

const dosLotes = await fails(
  `insert into stock (lpn_id, product_id, location_id, qty_base, lot, expiry_date)
   values ($1, $2, $3, 96, 'L2699', '2027-02-10')`,
  [uno, conCaja, posicion],
)
check(
  dosLotes?.includes('un_lugar_por_pallet'),
  'un pallet con saldo no puede tener dos filas: la base lo prohibe, no la vista',
)

const { id: otraPos } = await one(
  `select l.id from location l
   join location_area la on la.location_id = l.id and la.valid_to is null
   join area a on a.id = la.area_id and a.is_active
   where l.id <> $1
   limit 1`,
  [posicion],
)
const dosPosiciones = await fails(
  `insert into stock (lpn_id, product_id, location_id, qty_base, lot, expiry_date)
   values ($1, $2, $3, 24, 'L2601', '2027-04-24')`,
  [uno, conCaja, otraPos],
)
check(
  dosPosiciones?.includes('un_lugar_por_pallet'),
  'ni estar en dos posiciones a la vez, que es lo que la 0125 decia que sumaba',
)

// -----------------------------------------------------------------------------------------
// La cola de impresion (0128)
// -----------------------------------------------------------------------------------------

// Estas comprobaciones corren con el rol `authenticated`, no con el dueno de las tablas. Es la
// unica parte de las pruebas de la base que lo hace, y hace falta: el dueno se salta RLS y los
// permisos de columna, asi que como dueno los cuatro rechazos de abajo pasarian siempre.
const comoLaAplicacion = () => db.query(`set role authenticated`)
const comoElDueno = () => db.query(`reset role`)

await como(yo)
await comoLaAplicacion()
const { id: trabajo } = await one(
  `insert into print_job (titulo, zpl, lpn_id) values ('E-1 · WMS-00000001', '^XA^XZ', $1)
   returning id`,
  [uno],
)

const quien = await one(
  `select created_by, status::text as estado from print_job where id = $1`,
  [trabajo],
)
check(quien.created_by === yo, 'quien la mando a imprimir queda escrito sin que nadie lo llene')
check(quien.estado === 'pendiente', 'y nace pendiente, que es lo que la hace reintentable')

// Decir como fue la entrega si: es lo unico que el telefono sabe y el servidor no.
await db.query(
  `update print_job set status = 'impresa', printed_at = now(), error = null where id = $1`,
  [trabajo],
)
const entregada = await one(`select status::text as estado from print_job where id = $1`, [
  trabajo,
])
check(entregada.estado === 'impresa', 'el telefono si puede decir que la entrego')

// Pero el ZPL no se toca: una reimpresion tiene que salir identica a la que ya esta pegada en
// el pallet, y de eso vive la mitad de la razon de tener cola.
const tocarZpl = await fails(`update print_job set zpl = '^XA OTRA COSA ^XZ' where id = $1`, [
  trabajo,
])
check(tocarZpl?.includes('permission denied'), 'el ZPL ya escrito no se puede reescribir')

const cambiarPallet = await fails(`update print_job set lpn_id = null where id = $1`, [trabajo])
check(cambiarPallet?.includes('permission denied'), 'ni de que pallet era')

const borrar = await fails(`delete from print_job where id = $1`, [trabajo])
check(borrar?.includes('permission denied'), 'y un trabajo de la cola no lo borra nadie por la API')

// El texto del fallo lo escribe el navegador, asi que entra topado tambien en el esquema.
const errorLargo = await fails(
  `update print_job set status = 'fallida', error = repeat('x', 400) where id = $1`,
  [trabajo],
)
check(
  errorLargo?.includes('print_job_error_corto'),
  'y el texto del fallo no entra sin tope',
)

// Quien no mueve inventario no encola etiquetas. La pantalla pide `etiquetas:imprimir` y la
// base lo vuelve a pedir, que es donde cuenta.
await comoElDueno()
await db.query(`update profile set role = 'solo_lectura' where id = '${otro}'`)
await como(otro)
await comoLaAplicacion()
const sinPermiso = await fails(
  `insert into print_job (titulo, zpl) values ('ajena', '^XA^XZ')`,
)
check(
  sinPermiso?.includes('row-level security'),
  'y el de solo lectura no encola ninguna: la politica lo para',
)

await comoElDueno()
await db.close()
