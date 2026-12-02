import { bootDb, check } from './lib/boot-db.mjs'

/**
 * El producto que no está bueno: retenerlo, soltarlo o sacarlo.
 *
 * Lo que aquí se fija: que calidad tenga posiciones de verdad y que las marque el jefe, no el
 * sistema; que lo retenido deje de poder apartarse y surtirse; que la vuelta respete la regla
 * de pallet entero al almacén y medio pallet a picking; que el desguace se lleve el saldo y
 * deje el asiento con su motivo; y que ninguna de las dos puertas de atrás —reordenar y
 * guardar— deje entrar o salir de calidad sin motivo.
 */
const db = await bootDb()
const one = async (sql, params) => (await db.query(sql, params)).rows[0]
const todas = async (sql, params) => (await db.query(sql, params)).rows
const falla = async (sql, params) =>
  db.query(sql, params).then(
    () => null,
    (e) => e.message,
  )

const { id: jefe } = await one(
  `insert into auth.users (email) values ('jefe.calidad@ejemplo.test') returning id`,
)
const { id: auxiliar } = await one(
  `insert into auth.users (email) values ('aux.calidad@ejemplo.test') returning id`,
)
await db.query(
  `update profile set is_active = true, approved_at = now(), role = 'supervisor' where id = '${jefe}'`,
)
await db.query(
  `update profile set is_active = true, approved_at = now(), role = 'auxiliar' where id = '${auxiliar}'`,
)
const como = (id) => db.query(`select set_config('request.jwt.claim.sub', '${id}', false)`)

await como(jefe)

// --- el catálogo ------------------------------------------------------------------------

const areas = await one(
  `select
     (select is_virtual from area_type where code = 'CALIDAD') as calidad,
     (select is_virtual from area_type where code = 'DESGUACE') as desguace,
     (select is_terminal from area_type where code = 'DESGUACE') as sin_vuelta,
     (select is_virtual from area_type where code = 'CONTENEDOR') as contenedor`,
)
check(areas.calidad === false, 'calidad deja de ser virtual: tiene espacios de pallet')
check(areas.desguace === true && areas.sin_vuelta === true, 'el desguace está fuera y no vuelve')
check(areas.contenedor === true, 'los contenedores de patio siguen fuera del almacén')

const motivos = (await todas(`select code from motivo_de_desguace`)).map((m) => m.code)
check(motivos.length === 6, 'los motivos de salida son los seis de la hoja de SAP')
check(motivos.includes('VENCIDO_BOD'), 'entre ellos el vencido en bodega')
check(!motivos.includes('PERDIDA'), 'y la pérdida desconocida no: ésa es del conteo')
check(!motivos.includes('BLOQ_CAL'), 'ni el bloqueo por calidad, que retiene y no saca')

// --- producto y existencia ---------------------------------------------------------------

const producto = async (sku, porPallet) => {
  const { id } = await one(
    `insert into product (sku, name, base_uom) values ($1, $1, 'ST') returning id`,
    [sku],
  )
  await one(
    `insert into packaging_level (product_id, code, qty_base_units, is_pick_unit)
     values ($1, 'CASE', 10, true) returning id`,
    [id],
  )
  await one(
    `insert into pallet_config (product_id, pallet_type_code, cases_per_layer, layers,
                                cases_per_pallet, allows_stacking, max_stack)
     values ($1, (select code from pallet_type limit 1), 10, $2 / 10, $2, false, 1) returning id`,
    [id, porPallet],
  )
  return id
}

// Alimento, que es lo que son estos productos de prueba: la zona F1 y los primeros carriles
// de abarrotería son del no alimento (migración 0097).
const deArea = (area) => `
  select l.id, l.code from location l
  join location_area lar on lar.location_id = l.id and lar.valid_to is null
  join area a on a.id = lar.area_id
  where a.code = '${area}' and coalesce(l.grupo, 'ALIMENTO') = 'ALIMENTO'
    and l.kind = 'floor_stack'`

const galleta = await producto('CAL-1', 50)
const jugo = await producto('CAL-2', 50)

const huecos = await todas(`${deArea('ALMACEN')} order by l.code limit 5`)
const [origen, otro, tercero, paraCalidad, paraCalidad2] = huecos

// La cara de picking tiene que ser la boca de su carril: `reasignar_area` manda lo de adentro
// al almacén, porque lo de adentro no se surte (migración 0101).
const paraPicking = await one(`${deArea('ALMACEN')} and l.code = 'F2-002-11'`)

const dejar = async (location, product, pallet, cantidad, vence = '2027-06-30') => {
  const { id: lpn } = pallet
    ? await one(`insert into lpn (code, source) values ($1, 'INTERNO') returning id`, [pallet])
    : { id: null }
  await one(
    `insert into stock (location_id, product_id, lpn_id, lot, expiry_date, qty_base)
     values ($1, $2, $3, 'L1', $5, $4) returning id`,
    [location, product, lpn, cantidad, vence],
  )
  return lpn
}

await dejar(origen.id, galleta, 'PAL-CAL-1', 500)

// --- sin un espacio marcado, no se puede retener -----------------------------------------

check(
  (await one(`select calidad_tiene_posiciones() as hay`)).hay === false,
  'calidad nace sin un solo espacio: nadie los inventó por el jefe',
)

const sinEspacio = await falla(`select * from mandar_a_calidad($1, 'Viene mojado')`, [origen.code])
check(
  sinEspacio?.includes('ni un espacio marcado') && sinEspacio?.includes('Áreas'),
  'y lo dice con esas palabras, no con un error de la base',
)

// --- el jefe los marca desde Áreas -------------------------------------------------------

await one(`select reasignar_area(array[$1::uuid, $2::uuid], 'CALIDAD')`, [
  paraCalidad.id,
  paraCalidad2.id,
])
check(
  (await one(`select calidad_tiene_posiciones() as hay`)).hay === true,
  'el jefe marca los espacios de calidad desde Áreas, como los de retornables',
)
check(
  (await one(`select total from area_occupancy where code = 'CALIDAD'`)).total === 2,
  'y desde ahí se ven: calidad ya cuenta posiciones',
)

// --- marcar un rango ocupado no retiene nada por la espalda -------------------------------

const ocupadaYa = await falla(`select reasignar_area(array[$1::uuid], 'CALIDAD')`, [origen.id])
check(
  ocupadaYa?.includes('tienen producto encima') && ocupadaYa?.includes(origen.code),
  'una posición con producto no se marca como calidad: eso retendría sin motivo ni nota',
)

// --- retener -----------------------------------------------------------------------------

const sinNota = await falla(`select * from mandar_a_calidad($1, '  ')`, [origen.code])
check(sinNota?.includes('qué tiene ese producto'), 'retener sin decir qué tiene no se puede')

await db.query(`update stock set qty_allocated = 100 where location_id = $1`, [origen.id])
const apartado = await falla(`select * from mandar_a_calidad($1, 'Mojado')`, [origen.code])
check(apartado?.includes('apartado para un pedido'), 'lo apartado para un camión no se retiene')
await db.query(`update stock set qty_allocated = 0 where location_id = $1`, [origen.id])

await como(auxiliar)
const sinPermiso = await falla(`select * from mandar_a_calidad($1, 'Mojado')`, [origen.code])
check(sinPermiso?.includes('supervisor'), 'retener no lo hace el auxiliar')
await como(jefe)

// El caso de verdad: el pallet viene mojado del camión, así que tiene una tarea de guardar
// abierta y un hueco apartado para él.
const { id: tareaDeGuardar } = await one(
  `insert into task (type, status, product_id, qty_base, lpn_id, lot, from_location_id,
                     to_location_id, priority)
   values ('PUTAWAY', 'READY', $1, 500, (select id from lpn where code = 'PAL-CAL-1'), 'L1',
           $2, $3, 100)
   returning id`,
  [galleta, origen.id, otro.id],
)
await db.query(`update location set reserved_by_task_id = $1 where id = $2`, [
  tareaDeGuardar,
  otro.id,
])

await db.query(`update task set status = 'IN_PROGRESS', assigned_to = $1 where id = $2`, [
  auxiliar,
  tareaDeGuardar,
])
const loAndaGuardando = await falla(`select * from mandar_a_calidad($1, 'Mojado')`, [origen.code])
check(
  loAndaGuardando?.includes('lo anda guardando'),
  'al que ya empezó a guardar ese pallet no se le quita de las manos',
)
await db.query(`update task set status = 'READY', assigned_to = null where id = $1`, [
  tareaDeGuardar,
])

const retenido = await one(`select * from mandar_a_calidad($1, 'Pallet mojado de la lluvia')`, [
  origen.code,
])
check(retenido.de === origen.code && retenido.a === paraCalidad.code, 'el pallet se va a calidad')
check(Number(retenido.cantidad) === 500, 'con todo lo que había encima')
check(
  (await one(`select count(*)::int as n from stock where location_id = $1 and qty_base > 0`, [origen.id])).n === 0,
  'y su posición queda vacía',
)

const guardado = await one(`select status, closed_reason from task where id = $1`, [
  tareaDeGuardar,
])
check(
  guardado.status === 'CANCELLED' && guardado.closed_reason?.includes('Retenido en calidad'),
  'y la tarea de guardar que tenía se cierra con su razón, no se queda huérfana',
)
check(
  (await one(`select reserved_by_task_id from location where id = $1`, [otro.id]))
    .reserved_by_task_id === null,
  'con el hueco que estaba apartado para él de vuelta a la bolsa',
)

const ficha = await one(`select * from en_calidad where matricula = 'PAL-CAL-1'`)
check(ficha.nota === 'Pallet mojado de la lluvia', 'lo retenido se ve con la nota de por qué')
check(ficha.quien !== null && ficha.desde !== null, 'y con quién lo mandó y desde cuándo')

// --- lo retenido no se aparta, no se surte y no se guarda encima --------------------------

const motor = await one(`select suggest_putaway_location($1, 'L1') as id`, [jugo])
check(
  motor.id !== paraCalidad.id && motor.id !== paraCalidad2.id,
  'el motor de huecos no manda a guardar en calidad',
)

const reordenado = await falla(`select * from reordenar($1, $2)`, [paraCalidad.code, otro.code])
check(
  reordenado?.includes('se suelta desde su pantalla'),
  'de calidad no se saca un pallet reordenando, sin motivo ni destino',
)

const { id: guardarEnCalidad } = await one(
  `insert into task (type, status, product_id, qty_base, lot, from_location_id, to_location_id,
                     priority, assigned_to)
   values ('PUTAWAY', 'IN_PROGRESS', $1, 100, 'L1', $2, $3, 100, $4)
   returning id`,
  [jugo, tercero.id, otro.id, jefe],
)
const guardadoEnCalidad = await falla(`select * from complete_putaway($1, $2)`, [
  guardarEnCalidad,
  paraCalidad2.code,
])
check(
  guardadoEnCalidad?.includes('producto retenido'),
  'y guardando tampoco: el que anda con un pallet no lo deja en un espacio de calidad',
)
await db.query(`update task set status = 'CANCELLED' where id = $1`, [guardarEnCalidad])

await dejar(otro.id, jugo, 'PAL-CAL-2', 500)
const metido = await falla(`select * from reordenar($1, $2)`, [otro.code, paraCalidad2.code])
check(
  metido?.includes('desde su pantalla'),
  'y tampoco se deja uno ahí a mano: a calidad se manda con motivo y nota',
)

// --- la vuelta ---------------------------------------------------------------------------

const vuelta = await one(`select * from devolver_de_calidad($1)`, [paraCalidad.code])
check(vuelta.de === paraCalidad.code, 'soltar lo retenido lo saca de calidad')
const esAlmacen = await one(
  `select a.code from location l
   join location_area lar on lar.location_id = l.id and lar.valid_to is null
   join area a on a.id = lar.area_id
   where l.code = $1`,
  [vuelta.a],
)
check(esAlmacen.code === 'ALMACEN', 'el pallet entero vuelve al almacén, no a picking')

const noEstaba = await falla(`select * from devolver_de_calidad($1)`, [otro.code])
check(noEstaba?.includes('no está en calidad'), 'lo que no está retenido no se suelta')

// Medio pallet: la cara de picking del producto, que el jefe marca igual que lo demás.
await one(`select reasignar_area(array[$1::uuid], 'PICKING')`, [paraPicking.id])
check(
  (await one(
    `select a.code from location_area lar join area a on a.id = lar.area_id
     where lar.location_id = $1 and lar.valid_to is null`,
    [paraPicking.id],
  )).code === 'PICKING',
  'la cara de picking es la boca del carril, y el jefe la marca igual',
)
await dejar(paraPicking.id, galleta, null, 100)
await dejar(tercero.id, galleta, 'PAL-CAL-3', 120)
await one(`select * from mandar_a_calidad($1, 'Cajas golpeadas en la esquina')`, [tercero.code])
const media = await one(`select * from devolver_de_calidad($1)`, ['PAL-CAL-3'])
check(media.a === paraPicking.code, 'lo que es menos de un pallet vuelve a la cara de picking')

// La cara de picking puede haber cambiado mientras el pallet estaba retenido: las mismas
// comprobaciones que hace reordenar al dejar algo en un sitio.

const caraDelJugo = await one(`${deArea('ALMACEN')} and l.code = 'F2-003-11'`)
await one(`select reasignar_area(array[$1::uuid], 'PICKING')`, [caraDelJugo.id])
await one(
  `insert into stock (location_id, product_id, lot, qty_base) values ($1, $2, 'L9', 50)
   returning id`,
  [caraDelJugo.id, jugo],
)
await dejar(tercero.id, jugo, 'PAL-CAL-8', 120)
await one(`select * from mandar_a_calidad($1, 'Cajas abiertas')`, ['PAL-CAL-8'])
const otroLote = await falla(`select * from devolver_de_calidad($1)`, ['PAL-CAL-8'])
check(
  otroLote?.includes('otro lote'),
  'si la cara de picking tiene otro lote, lo retenido no se suelta encima',
)
await one(`select * from mandar_al_desguace($1, 'MALAS_PRACTICAS')`, ['PAL-CAL-8'])

await dejar(tercero.id, galleta, 'PAL-CAL-9', 120)
await one(`select * from mandar_a_calidad($1, 'Cajas abiertas')`, ['PAL-CAL-9'])
const noCabe = await falla(`select * from devolver_de_calidad($1)`, ['PAL-CAL-9'])
check(
  noCabe?.includes('no cabe otro pallet'),
  'ni encima de una cara donde ya no cabe otro pallet',
)
await one(`select * from mandar_al_desguace($1, 'MALAS_PRACTICAS')`, ['PAL-CAL-9'])

// --- el desguace -------------------------------------------------------------------------

await dejar(tercero.id, jugo, 'PAL-CAL-4', 500, '2026-01-01')
const motivoMalo = await falla(`select * from mandar_al_desguace($1, 'BLOQ_CAL')`, ['PAL-CAL-4'])
check(motivoMalo?.includes('por qué sale'), 'al desguace no se va con un motivo que no es de salida')

const fuera = await one(`select * from mandar_al_desguace($1, 'VENCIDO_BOD')`, ['PAL-CAL-4'])
check(fuera.motivo === 'Vencido en bodega', 'el vencido sí sale del inventario, con su motivo')
check(
  (await one(
    `select coalesce(sum(qty_base), 0)::int as n from stock
     where lpn_id = (select id from lpn where code = 'PAL-CAL-4')`,
  )).n === 0,
  'y el saldo deja de estar',
)
const asiento = await one(
  `select type, to_location_id, reason_code, actor_id from stock_movement
   where lpn_id = (select id from lpn where code = 'PAL-CAL-4') order by id desc limit 1`,
)
check(
  asiento.type === 'ADJUST' && asiento.to_location_id === null,
  'el asiento se va sin destino, que es como el libro mayor dice que salió',
)
check(asiento.actor_id === jefe, 'con la firma de quien lo sacó')

check(
  (await todas(`select * from verify_ledger()`)).length === 0,
  'y la cadena del libro mayor sigue cuadrando',
)

// --- sólo unas cajas, no el pallet entero -------------------------------------------------

// De un pallet vienen dos cajas golpeadas. Antes era todo o nada: retener mil buenas o ninguna.

await dejar(origen.id, galleta, 'PAL-CAL-P1', 500)
const { id: guardarParcial } = await one(
  `insert into task (type, status, product_id, qty_base, lpn_id, lot, from_location_id,
                     to_location_id, priority)
   values ('PUTAWAY', 'READY', $1, 500, (select id from lpn where code = 'PAL-CAL-P1'), 'L1',
           $2, $3, 100)
   returning id`,
  [galleta, origen.id, otro.id],
)

const dosCajas = await one(`select * from mandar_a_calidad($1, 'Dos cajas golpeadas', null, 2, 0)`, [
  'PAL-CAL-P1',
])
check(Number(dosCajas.cantidad) === 20, 'retener dos cajas se lleva dos cajas, no el pallet')
check(dosCajas.matricula === 'suelto', 'y llegan sueltas a calidad: la matrícula se queda en el pallet')
check(
  Number(
    (await one(
      `select qty_base from stock where lpn_id = (select id from lpn where code = 'PAL-CAL-P1')`,
    )).qty_base,
  ) === 480,
  'el resto se queda en su posición, con su matrícula',
)
check(
  (await one(`select status from task where id = $1`, [guardarParcial])).status === 'READY',
  'y la tarea de guardar no se cancela: el pallet no se movió de donde estaba',
)

const otraCaja = await one(`select * from mandar_a_calidad($1, 'Otra más', null, 1, 0)`, [
  'PAL-CAL-P1',
])
check(
  otraCaja.a === dosCajas.a,
  'las cajas sueltas del mismo producto y lote se suman al mismo espacio, no gastan otro',
)
check(
  Number(
    (await one(`select qty_base from stock where location_id = (select id from location where code = $1) and lpn_id is null`, [dosCajas.a])).qty_base,
  ) === 30,
  'y en ese espacio queda la suma de las dos veces',
)

const deMas = await falla(`select * from mandar_a_calidad($1, 'Todas', null, 99, 0)`, [
  'PAL-CAL-P1',
])
check(deMas?.includes('no puedes retener'), 'y no se puede retener más de lo que hay encima')

await db.query(`update task set status = 'IN_PROGRESS', assigned_to = $1 where id = $2`, [
  auxiliar,
  guardarParcial,
])
const enLasUnas = await falla(`select * from mandar_a_calidad($1, 'Dos', null, 2, 0)`, [
  'PAL-CAL-P1',
])
check(
  enLasUnas?.includes('lo anda guardando'),
  'ni dos cajas de un pallet que alguien lleva en las uñas',
)
await db.query(`update task set status = 'READY', assigned_to = null where id = $1`, [
  guardarParcial,
])

// Lo mismo por la otra puerta: una caja rota sale del inventario sin llevarse el pallet.
const unaRota = await one(
  `select * from mandar_al_desguace($1, 'MALAS_PRACTICAS', 'Caja reventada', null, 1, 0)`,
  ['PAL-CAL-P1'],
)
check(Number(unaRota.cantidad) === 10, 'al desguace va la caja que se dice, no el pallet')
check(
  Number(
    (await one(
      `select qty_base from stock where lpn_id = (select id from lpn where code = 'PAL-CAL-P1')`,
    )).qty_base,
  ) === 460,
  'y el pallet se queda con el resto',
)

// Y se deshace lo de esta sección: lo que sigue cuenta los espacios de calidad que quedan
// libres, y dos cajas sueltas olvidadas ahí dentro le cambiarían la cuenta.
await db.query(`delete from task where id = $1`, [guardarParcial])
await db.query(
  `delete from stock where location_id = (select id from location where code = $1)`,
  [dosCajas.a],
)
await db.query(
  `delete from stock where lpn_id = (select id from lpn where code = 'PAL-CAL-P1')`,
)

// --- los espacios llenos ------------------------------------------------------------------

await dejar(origen.id, jugo, 'PAL-CAL-5', 500)
await dejar(otro.id, galleta, 'PAL-CAL-6', 500)
await one(`select * from mandar_a_calidad($1, 'Uno')`, ['PAL-CAL-5'])
await one(`select * from mandar_a_calidad($1, 'Otro')`, ['PAL-CAL-6'])
check(
  (await todas(`select distinct posicion from en_calidad`)).length === 2,
  'cada pallet retenido va a su propio espacio, no amontonado en el primero',
)

await dejar(tercero.id, galleta, 'PAL-CAL-7', 500)
const lleno = await falla(`select * from mandar_a_calidad($1, 'Tercero')`, ['PAL-CAL-7'])
check(
  lleno?.includes('están llenos'),
  'sin espacio libre lo dice así, que no es lo mismo que no tener ninguno',
)
