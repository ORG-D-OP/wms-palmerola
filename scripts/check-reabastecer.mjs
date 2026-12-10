import { bootDb, check } from './lib/boot-db.mjs'

/**
 * El reabastecimiento: el jefe lanza y el sistema reparte.
 *
 * Lo que aquí se fija: que la tarea sólo nazca cuando el pallet nuevo quepa, que el pallet
 * salga de la reserva del propio carril, que el reparto mire la máquina y no cargue a uno solo,
 * que lo que nadie alcanza quede en la cola, y que quien llega y no encuentra el pallet tenga
 * por dónde salir.
 */
const db = await bootDb()
const one = async (sql, params) => (await db.query(sql, params)).rows[0]
const todas = async (sql, params) => (await db.query(sql, params)).rows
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

const jefe = await usuario('jefe-rep@ejemplo.test', 'supervisor')
const aux1 = await usuario('aux1-rep@ejemplo.test', 'auxiliar')
const aux2 = await usuario('aux2-rep@ejemplo.test', 'auxiliar')
const chequeador = await usuario('chq-rep@ejemplo.test', 'chequeador')
const montacarguista = await usuario('mc-rep@ejemplo.test', 'montacargista')
const como = (id) => db.query(`select set_config('request.jwt.claim.sub', '${id}', false)`)

// Un pallet de este producto son 20 cajas de 10 unidades: el tope de una cara es 200.
const producto = async (sku) => {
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
     values ($1, (select code from pallet_type limit 1), 10, 2, 20, false, 1) returning id`,
    [id],
  )
  return id
}

const galleta = await producto('REP-1')
const jugo = await producto('REP-2')

const dejar = async (location, product, pallet, cantidad, vence = '2027-06-30', lote = 'L1') => {
  const { id: lpn } = pallet
    ? await one(`insert into lpn (code, source) values ($1, 'INTERNO') returning id`, [pallet])
    : { id: null }
  await one(
    `insert into stock (location_id, product_id, lpn_id, lot, expiry_date, qty_base)
     values ($1, $2, $3, $4, $5, $6) returning id`,
    [location, product, lpn, lote, vence, cantidad],
  )
  return lpn
}

const limpiar = async () => {
  await db.query(`delete from tarea_devuelta`)
  await db.query(`delete from task where type = 'REPLENISH'`)
  await db.query(`delete from stock`)
}

await como(jefe)

// ---------------------------------------------------------------------------------------
// El segundo listón
// ---------------------------------------------------------------------------------------

const pcts = await one(`select replenish_pct, consolida_pct from area where code = 'PICKING'`)
check(pcts.replenish_pct === 50, 'el aviso sigue en la mitad de lo que cabe')
check(
  pcts.consolida_pct === 15,
  'y la tarea tiene su propio listón, más abajo: lo que queda tiene que caber encima del pallet nuevo',
)

await como(aux1)
const noAjusta = await falla(`select * from ajustar_consolidacion('PICKING', 30::smallint)`)
check(noAjusta?.includes('Sólo el jefe'), 'el listón no lo mueve un auxiliar')

await como(jefe)
const fuera = await falla(`select * from ajustar_consolidacion('PICKING', 0::smallint)`)
check(fuera?.includes('de 1 a 100'), 'ni se pone en cero por descuido')

// ---------------------------------------------------------------------------------------
// La cara de piso y la reserva de su propio carril
// ---------------------------------------------------------------------------------------

// La cara tiene que ser la boca del carril: `reasignar_area` manda lo de adentro al almacén
// porque lo de adentro no se surte (migración 0101).
const cara = await one(`select id, code, carril from location where code = 'F2-002-11'`)
const [reserva, lejano] = await todas(
  `select l.id, l.code from location l
   where l.carril = $1 and l.id <> $2 and l.retired_at is null
   order by l.dist_despacho_m nulls last, l.code limit 2`,
  [cara.carril, cara.id],
)
// La boca de otro carril. Que sea la boca importa: `reasignar_area` manda lo de adentro al
// almacén, así que marcar de picking una posición que no es la boca no la cambia.
const bocaDeCarril = (excluidos = []) => `
  select distinct on (l.carril) l.carril, l.id, l.code
  from location l
  join location_area lar on lar.location_id = l.id and lar.valid_to is null
  join area a on a.id = lar.area_id and a.code = 'ALMACEN'
  where l.kind = 'floor_stack' and coalesce(l.grupo, 'ALIMENTO') = 'ALIMENTO'
    and l.retired_at is null
    ${excluidos.map((c) => `and l.carril <> '${c}'`).join(' ')}
  order by l.carril, l.dist_despacho_m nulls last, l.code`

const otroCarril = await one(`${bocaDeCarril([cara.carril])} limit 1`)

await one(`select reasignar_area(array[$1::uuid], 'PICKING')`, [cara.id])
check(
  (await one(`select (area_de($1)).code as area`, [cara.id])).area === 'PICKING',
  'la boca del carril es la cara de picking',
)
check(
  (await one(`select (area_de($1)).code as area`, [reserva.id])).area === 'ALMACEN',
  'y lo de atrás sigue siendo almacén: eso es la reserva de la cara',
)

// Quince unidades de doscientos: el 7%, así que lo que queda cabe encima del pallet nuevo.
await dejar(cara.id, galleta, 'PAL-CARA', 15)
await dejar(reserva.id, galleta, 'PAL-RESERVA', 200)

const pendiente = await todas(`select * from posiciones_a_reabastecer()`)
check(pendiente.length === 1, 'una cara baja con pallet detrás es una tarea, y una sola')
check(pendiente[0].location_id === cara.id, 'la tarea va a la cara')
check(pendiente[0].origen_id === reserva.id, 'y el pallet sale de la reserva de su carril')
check(Number(pendiente[0].nivel) === 0, 'de piso a piso es nivel cero: lo mueve el de piso')
check(Number(pendiente[0].pct) === 7, 'y dice en cuánto está la cara')

// Nadie trabajando: la tarea queda en la cola, no se pierde.
const sola = await one(`select * from lanzar_reabastecimiento()`)
check(Number(sola.tareas) === 1, 'el jefe lanza y la tarea nace')
check(Number(sola.personas) === 0, 'sin nadie trabajando no hay a quien repartir')
check(Number(sola.en_cola) === 1, 'así que queda en la cola para el que entre')

const tarea = await one(`select * from task where type = 'REPLENISH'`)
check(tarea.status === 'READY', 'sin dueño')
check(tarea.min_level === 0, 'con su nivel, para que la cola mire la máquina')
check(tarea.priority === 250, 'y por encima del surtido: de una cara vacía no se surte')
check(tarea.lpn_id !== null, 'la tarea trae la matrícula del pallet que hay que llevar')

const otraVez = await falla(`select * from lanzar_reabastecimiento()`)
check(
  otraVez?.includes('ya tienen tarea'),
  'lanzarlo dos veces no duplica el trabajo: lo dice y no hace nada',
)

await como(aux1)
const noLanza = await falla(`select * from lanzar_reabastecimiento()`)
check(noLanza?.includes('Sólo el jefe'), 'un auxiliar no lanza el reabastecimiento')

// ---------------------------------------------------------------------------------------
// Hacerla
// ---------------------------------------------------------------------------------------

await one(`select iniciar_turno()`)
const tomada = await one(`select * from claim_next_task(array['REPLENISH']::task_type[])`)
check(
  tomada?.id === tarea.id && tomada.assigned_to === aux1,
  'lo que quedó en la cola se puede tomar como cualquier otra tarea',
)

const enLista = await one(
  `select * from reabastecimientos_pendientes where assigned_to = $1`,
  [aux1],
)
check(enLista?.origen === reserva.code, 'la pantalla le dice de dónde sacarlo')
check(enLista.destino === cara.code, 'y a dónde llevarlo')
check(Number(enLista.por_caja) === 10, 'con las unidades de la caja, que es como se cuenta')

const equivocado = await falla(`select * from empezar_reabastecimiento($1, $2)`, [
  tarea.id,
  otroCarril.code,
])
check(
  equivocado?.includes('no hay nada de'),
  'si escanea un lugar donde no hay de ese producto se lo dice, y nombra el producto',
)

const empezada = await one(`select * from empezar_reabastecimiento($1, $2)`, [
  tarea.id,
  reserva.code,
])
check(empezada.pallet === 'PAL-RESERVA', 'escanear el origen enseña el pallet que hay ahí')
check(Number(empezada.cantidad) === 200, 'y cuánto trae')
check(empezada.a === cara.code, 'y a dónde va')
check(
  (await one(`select status::text from task where id = $1`, [tarea.id])).status === 'IN_PROGRESS',
  'con eso la tarea queda empezada',
)

const hecha = await one(`select * from completar_reabastecimiento($1, $2, $3)`, [
  tarea.id,
  reserva.code,
  cara.code,
])
check(hecha.a === cara.code, 'y el pallet queda en la cara')

const enLaCara = await one(
  `select sum(qty_base)::numeric as hay, count(*)::int as filas from stock
   where location_id = $1 and qty_base > 0`,
  [cara.id],
)
check(
  Number(enLaCara.hay) === 215,
  'la cara queda con el pallet nuevo y las quince que le quedaban: eso es subirlas encima',
)
check(
  (await one(`select count(*)::int as n from stock where location_id = $1 and qty_base > 0`, [
    reserva.id,
  ])).n === 0,
  'y la reserva queda vacía',
)
check(
  (await one(`select status::text from task where id = $1`, [tarea.id])).status === 'DONE',
  'la tarea se cierra',
)

// El tope de pallets de la posición no aplica cuando lo que queda es poco: la cara tenía su
// propia matrícula y aun así entró el pallet nuevo. Con media tarima encima, no.
await como(jefe)
await limpiar()
await dejar(cara.id, galleta, 'PAL-MEDIA', 100)
await dejar(reserva.id, galleta, 'PAL-RESERVA-2', 200)
check(
  (await todas(`select * from posiciones_a_reabastecer()`)).length === 0,
  'una cara a medias no da tarea: el pallet nuevo no cabe y nadie va a subir media tarima',
)
const nadaQueMandar = await falla(`select * from lanzar_reabastecimiento()`)
check(
  nadaQueMandar?.includes('demasiado encima'),
  'y al lanzar se lo explica en vez de decir que no hay nada',
)

// ---------------------------------------------------------------------------------------
// Lo que no da tarea
// ---------------------------------------------------------------------------------------

await limpiar()
await dejar(cara.id, galleta, null, 15)
await dejar(reserva.id, galleta, 'PAL-VENCIDO', 200, '2026-01-01')
check(
  (await todas(`select * from posiciones_a_reabastecer()`)).length === 0,
  'un pallet que ya vence no se manda a la cara de picking',
)

await limpiar()
await dejar(cara.id, galleta, null, 15)
await dejar(otroCarril.id, galleta, 'PAL-OTRO-LOTE', 200, '2027-01-31', 'L9')
check(
  (await todas(`select * from posiciones_a_reabastecer()`)).length === 0,
  'ni uno de otro lote, aunque venza antes: el carril va de un lote y reordenar lo rechazaría',
)

await limpiar()
await dejar(cara.id, galleta, null, 15)
await dejar(otroCarril.id, galleta, null, 200)
check(
  (await todas(`select * from posiciones_a_reabastecer()`)).length === 0,
  'ni cajas sueltas: de una cara de picking se repone con pallet',
)

await limpiar()
const palletApartado = await dejar(cara.id, galleta, null, 15)
await dejar(otroCarril.id, galleta, 'PAL-APARTADO', 200)
await db.query(`update stock set qty_allocated = qty_base where location_id = $1`, [
  otroCarril.id,
])
check(
  (await todas(`select * from posiciones_a_reabastecer()`)).length === 0,
  'ni un pallet ya apartado para un camión',
)
check(palletApartado === null, 'las quince de la cara eran sueltas, sin matrícula')

// Lo físico manda sobre lo disponible: una cara con el pallet entero apartado está al 0% de
// disponible y sigue teniendo el espacio ocupado.
await limpiar()
await dejar(cara.id, galleta, 'PAL-LLENO', 200)
await db.query(`update stock set qty_allocated = qty_base where location_id = $1`, [cara.id])
await dejar(reserva.id, galleta, 'PAL-RESERVA-3', 200)
check(
  (await todas(`select * from posiciones_a_reabastecer()`)).length === 0,
  'una cara llena pero apartada no pide pallet: lo que no cabe no cabe',
)

// Dos caras del mismo producto no se pueden llevar el mismo pallet.
await limpiar()
await one(`select reasignar_area(array[$1::uuid], 'PICKING')`, [otroCarril.id])
await dejar(cara.id, galleta, null, 15)
await dejar(otroCarril.id, galleta, null, 10)
await dejar(reserva.id, galleta, 'PAL-UNICO', 200)
const unaSola = await todas(`select * from posiciones_a_reabastecer()`)
check(unaSola.length === 1, 'un pallet sirve para una cara, no para dos')
check(
  unaSola[0].location_id === otroCarril.id,
  'y se lo lleva la que peor está: la del 5% antes que la del 7%',
)
await one(`select reasignar_area(array[$1::uuid], 'ALMACEN')`, [otroCarril.id])

// Una fila en cero de un producto que ya no está ahí no inventa tareas.
await limpiar()
await dejar(cara.id, jugo, null, 0)
await dejar(cara.id, galleta, null, 200)
await dejar(reserva.id, jugo, 'PAL-JUGO', 200)
check(
  (await todas(`select * from posiciones_a_reabastecer()`)).length === 0,
  'la cara está llena del producto que tiene: la fila en cero del otro no pide nada',
)

// ---------------------------------------------------------------------------------------
// El reparto: la máquina, la carga y el tramo
// ---------------------------------------------------------------------------------------

await limpiar()
await db.query(`delete from shift_assignment`)

// Cuatro caras de piso, cada una con la reserva de su propio carril.
const caras = await todas(`${bocaDeCarril([cara.carril, otroCarril.carril])} limit 4`)
for (const [i, c] of caras.entries()) {
  const suya = await one(
    `select id from location where carril = $1 and id <> $2 and retired_at is null
     order by dist_despacho_m nulls last, code limit 1`,
    [c.carril, c.id],
  )
  await one(`select reasignar_area(array[$1::uuid], 'PICKING')`, [c.id])
  await dejar(c.id, galleta, null, 15)
  await dejar(suya.id, galleta, `PAL-R${i}`, 200)
}

const cuatro = await todas(`select * from posiciones_a_reabastecer()`)
check(cuatro.length === 4, 'cuatro caras bajas, cuatro tareas')

// El chequeador no se mueve del andén: no entra en el reparto.
await como(chequeador)
await one(`select iniciar_turno()`)
await como(aux1)
await one(`select iniciar_turno()`)
await como(aux2)
await one(`select iniciar_turno()`)
await como(jefe)

const repartido = await one(`select * from lanzar_reabastecimiento()`)
check(Number(repartido.tareas) === 4, 'las cuatro se lanzan')
check(Number(repartido.personas) === 2, 'y se reparten entre los dos auxiliares')
check(Number(repartido.repartidas) === 4, 'sin dejar ninguna sin dueño')
check(
  (await one(
    `select count(*)::int as n from task where type = 'REPLENISH' and assigned_to = $1`,
    [chequeador],
  )).n === 0,
  'al chequeador no le cae ninguna: su trabajo es el andén y no la haría nadie',
)

const tramos = await todas(
  `select assigned_to, min(pick_sequence) as desde, max(pick_sequence) as hasta,
          count(*)::int as n
   from reabastecimientos_pendientes group by assigned_to order by desde`,
)
check(tramos.length === 2 && tramos[0].n === 2 && tramos[1].n === 2, 'dos tareas cada uno')
check(
  Number(tramos[0].hasta) < Number(tramos[1].desde),
  'y el tramo de cada quien es seguido: nadie vuelve por donde ya pasó',
)

// La vuelta empieza por quien menos trae en la mano.
await limpiar()
const primeraReserva = await one(
  `select id from location where carril = $1 and id <> $2 and retired_at is null
   order by dist_despacho_m nulls last, code limit 1`,
  [caras[0].carril, caras[0].id],
)
await dejar(caras[0].id, galleta, null, 15)
await dejar(primeraReserva.id, galleta, 'PAL-UNO', 200)
await db.query(
  `insert into task (type, status, priority, assigned_to, assigned_at, from_location_id)
   values ('COUNT', 'ASSIGNED', 150, $1, now(), $2)`,
  [aux1, caras[1].id],
)
const unaTarea = await one(`select * from lanzar_reabastecimiento()`)
check(Number(unaTarea.repartidas) === 1, 'una tarea, una persona')
check(
  (await one(`select assigned_to from task where type = 'REPLENISH'`)).assigned_to === aux2,
  'y es el que no trae nada en la mano, no el primero de la lista',
)

// ---------------------------------------------------------------------------------------
// El rack: eso es del montacargas de rack
// ---------------------------------------------------------------------------------------

await limpiar()
await db.query(`delete from task`)
const bahia = await one(
  `select l.carril, min(l.code) filter (where l.depth_index = 1) as frente,
          min(l.code) filter (where l.depth_index = 2) as fondo
   from location l
   where l.kind = 'rack_double_deep' and l.level = 1
     and coalesce(l.grupo, 'ALIMENTO') = 'ALIMENTO'
   group by l.carril
   having count(*) filter (where l.depth_index = 2) = 1
   order by 1 limit 1`,
)
const frente = await one(`select id, code from location where code = $1`, [bahia.frente])
const fondo = await one(`select id, code from location where code = $1`, [bahia.fondo])
await one(`select reasignar_area(array[$1::uuid], 'PICKING')`, [frente.id])
await dejar(frente.id, galleta, null, 15)
await dejar(fondo.id, galleta, 'PAL-RACK', 200)

const enRack = await todas(`select * from posiciones_a_reabastecer()`)
check(
  enRack.length === 1 && Number(enRack[0].nivel) === 1,
  'la cara de rack y su fondo son nivel uno',
)

const soloPiso = await one(`select * from lanzar_reabastecimiento()`)
check(Number(soloPiso.tareas) === 1, 'la tarea del rack se lanza')
check(
  Number(soloPiso.repartidas) === 0,
  'y no se le deja a los dos auxiliares de piso: no pueden subir a rack',
)

await como(montacarguista)
await one(`select iniciar_turno('MONTACARGA_RACK', 'BOTH')`)
const delRack = await one(`select * from claim_next_task(array['REPLENISH']::task_type[])`)
check(
  delRack?.assigned_to === montacarguista,
  'el que entra con montacargas de rack sí la toma de la cola',
)

await como(jefe)
await limpiar()
await db.query(`delete from task`)
await dejar(frente.id, galleta, null, 15)
await dejar(fondo.id, galleta, 'PAL-RACK-2', 200)
const conRack = await one(`select * from lanzar_reabastecimiento()`)
check(
  Number(conRack.repartidas) === 1,
  'con el montacarguista de rack trabajando, la tarea de rack sale repartida',
)
check(
  (await one(`select assigned_to from task where type = 'REPLENISH'`)).assigned_to ===
    montacarguista,
  'y es para él, no para los de piso',
)

// ---------------------------------------------------------------------------------------
// La salida: nadie se queda encerrado
// ---------------------------------------------------------------------------------------

const suya = await one(`select id from task where type = 'REPLENISH'`)
await como(aux1)
const ajena = await falla(`select devolver_tarea($1, 'no está el pallet')`, [suya.id])
check(ajena?.includes('no es tuya'), 'nadie devuelve la tarea de otro, sólo el jefe')

await como(montacarguista)
const sinRazon = await falla(`select devolver_tarea($1, '')`, [suya.id])
check(sinRazon?.includes('por qué'), 'y se devuelve con una razón, no en silencio')

await one(`select devolver_tarea($1, 'en el fondo no hay nada de eso')`, [suya.id])
const devuelta = await one(`select status::text, assigned_to from task where id = $1`, [suya.id])
check(
  devuelta.status === 'READY' && devuelta.assigned_to === null,
  'el que la trae puede devolverla sin haberla empezado: antes se quedaba con ella hasta salir de trabajo',
)
check(
  (await one(`select count(*)::int as n from tarea_devuelta where task_id = $1`, [suya.id])).n ===
    1,
  'y queda apuntado con nombre y razón',
)
const nadieMas = await one(`select * from claim_next_task(array['REPLENISH']::task_type[])`)
check(
  nadieMas.id === suya.id,
  'si no queda nadie con esa máquina, se le vuelve a ofrecer: peor es una tarea que no puede tomar nadie',
)

// Con alguien más que sí puede, no: la tarea pasa al otro.
await como(jefe)
await db.query(`delete from task`)
await db.query(`delete from tarea_devuelta`)
await limpiar()
await dejar(caras[0].id, galleta, null, 15)
await dejar(primeraReserva.id, galleta, 'PAL-PASA-AL-OTRO', 200)
await one(`select * from lanzar_reabastecimiento()`)
const dePiso = await one(`select id, assigned_to from task where type = 'REPLENISH'`)
const primero = dePiso.assigned_to
const segundo = primero === aux1 ? aux2 : aux1
await como(primero)
await one(`select devolver_tarea($1, 'ahí no hay nada de eso')`, [dePiso.id])
const niDeNuevo = await one(`select * from claim_next_task(array['REPLENISH']::task_type[])`)
check(niDeNuevo.id === null, 'a quien la devolvió no se le vuelve a dar si hay quien la haga')
await como(segundo)
const alOtro = await one(`select * from claim_next_task(array['REPLENISH']::task_type[])`)
check(alOtro.id === dePiso.id, 'y al otro sí: la tarea no se queda parada')

// Salir de trabajo suelta lo asignado, como con cualquier otra tarea.
await como(jefe)
await one(`select soltar_lo_de($1)`, [segundo])
check(
  (await one(`select status::text from task where id = $1`, [dePiso.id])).status === 'READY',
  'y si se va a la casa, su tarea vuelve a la cola sola',
)

// Traer una de reabastecer en la mano no encierra a nadie: cada pantalla pide lo suyo.
await db.query(
  `update task set status = 'ASSIGNED', assigned_to = $1, assigned_at = now() where id = $2`,
  [segundo, dePiso.id],
)
await como(segundo)
const otraCosa = await one(`select * from claim_next_task(array['PUTAWAY']::task_type[])`)
check(
  otraCosa.id === null,
  'pidiendo guardados no le sale la de reabastecer: la cola filtra por tipo',
)

// ---------------------------------------------------------------------------------------
// Abierto: el pallet que de verdad está
// ---------------------------------------------------------------------------------------

await como(jefe)
await db.query(`delete from task where type = 'REPLENISH'`)
await db.query(`delete from stock`)
await dejar(cara.id, galleta, null, 15)
await dejar(reserva.id, galleta, 'PAL-QUE-NO-ESTA', 200)
await como(aux1)
await db.query(`delete from shift_assignment where profile_id = $1`, [aux1])
await one(`select iniciar_turno()`)
await como(jefe)
await one(`select * from lanzar_reabastecimiento()`)
const mia = await one(`select id, lpn_id from task where type = 'REPLENISH'`)

// El pallet que dice la tarea no está: hay otro del mismo producto en otro hueco.
await db.query(`delete from stock where location_id = $1`, [reserva.id])
await dejar(lejano.id, galleta, 'PAL-EL-QUE-SI-ESTA', 200)
await como(aux1)
const noEstaAhi = await falla(`select * from empezar_reabastecimiento($1, $2)`, [
  mia.id,
  reserva.code,
])
check(noEstaAhi?.includes('no hay nada de'), 'el hueco vacío se lo dice')

const conOtro = await one(`select * from empezar_reabastecimiento($1, $2)`, [mia.id, lejano.code])
check(
  conOtro.pallet === 'PAL-EL-QUE-SI-ESTA',
  'y puede traer el pallet que de verdad está, sin esperar al jefe',
)
const conOtroHecha = await one(`select * from completar_reabastecimiento($1, $2, $3)`, [
  mia.id,
  lejano.code,
  cara.code,
])
check(conOtroHecha.pallet === 'PAL-EL-QUE-SI-ESTA', 'se cierra con el pallet que llevó')
const apuntada = await one(`select from_location_id, lpn_id from task where id = $1`, [mia.id])
check(
  apuntada.from_location_id === lejano.id && apuntada.lpn_id !== mia.lpn_id,
  'y la tarea queda apuntada con lo que de verdad pasó, no con lo que se le sugirió',
)

// Y el producto sí se respeta: una cara de picking lleva el suyo.
await db.query(`delete from task where type = 'REPLENISH'`)
await db.query(`delete from stock`)
await dejar(cara.id, galleta, null, 15)
await dejar(reserva.id, galleta, 'PAL-BUENO', 200)
// Suelto y sin matricula a proposito: lo que se prueba aqui es que la cara de galleta no
// acepta jugo, y un pallet entero de jugo le estrenaria cara a jugo, que es otra tarea.
await dejar(lejano.id, jugo, null, 200)
await como(jefe)
await one(`select * from lanzar_reabastecimiento()`)
const conProducto = await one(`select id from task where type = 'REPLENISH'`)
await como(aux1)
const otroProducto = await falla(`select * from empezar_reabastecimiento($1, $2)`, [
  conProducto.id,
  lejano.code,
])
check(otroProducto?.includes('no hay nada de'), 'pero no otro producto: esa cara no es de ése')

const sinEmpezar = await falla(`select * from completar_reabastecimiento($1, $2, $3)`, [
  conProducto.id,
  reserva.code,
  cara.code,
])
check(
  sinEmpezar?.includes('Primero escanea'),
  'y no se cierra sin haber escaneado el origen: son los cinco pasos, en orden',
)

await como(aux2)
const noEsMia = await falla(`select * from empezar_reabastecimiento($1, $2)`, [
  conProducto.id,
  reserva.code,
])
check(noEsMia?.includes('no es tuya'), 'ni la empieza quien no la tiene')

// ---------------------------------------------------------------------------------------
// Dos pallets del mismo producto en la reserva
// ---------------------------------------------------------------------------------------
// Medido a clic en producción el 01/12: la primera tarea de piso que agarró el auxiliar tenía
// dos pallets del mismo producto detrás. Abrirla pedía la matrícula y la aceptaba; cerrarla
// volvía a pedirla y la pantalla no la mandaba, teniendo el pallet a la vista. La tarea no se
// podía cerrar de ninguna manera.

await como(jefe)
await limpiar()
await dejar(cara.id, galleta, 'PAL-CARA-2', 15)
await dejar(reserva.id, galleta, 'PAL-DOS-A', 100)
await dejar(reserva.id, galleta, 'PAL-DOS-B', 100)

await one(`select * from lanzar_reabastecimiento()`)
const conDos = await one(`select * from task where type = 'REPLENISH'`)

await como(aux1)
await one(`select * from claim_next_task(array['REPLENISH']::task_type[])`)

const cual = await falla(`select * from empezar_reabastecimiento($1, $2)`, [
  conDos.id,
  reserva.code,
])
check(cual?.includes('matrícula'), 'con dos pallets del mismo producto pregunta cuál es')

const conMatricula = await one(`select * from empezar_reabastecimiento($1, $2, $3)`, [
  conDos.id,
  reserva.code,
  'PAL-DOS-A',
])
check(conMatricula.pallet === 'PAL-DOS-A', 'y con la matrícula abre el que le dijeron')

const cerrarCiego = await falla(`select * from completar_reabastecimiento($1, $2, $3)`, [
  conDos.id,
  reserva.code,
  cara.code,
])
check(
  cerrarCiego?.includes('matrícula'),
  'cerrar sin decir cuál también pregunta: la pantalla tiene que mandar la que ya enseña',
)

const cerrada = await one(`select * from completar_reabastecimiento($1, $2, $3, $4)`, [
  conDos.id,
  reserva.code,
  cara.code,
  'PAL-DOS-A',
])
check(cerrada.pallet === 'PAL-DOS-A', 'y con ella se cierra, que es la salida que faltaba')
check(
  (await one(`select status from task where id = $1`, [conDos.id])).status === 'DONE',
  'la tarea queda hecha',
)
check(
  Number(
    (
      await one(`select coalesce(sum(qty_base), 0) as hay from stock where location_id = $1`, [
        cara.id,
      ])
    ).hay,
  ) === 115,
  'y el pallet entero se subió encima de lo que quedaba en la cara',
)

check(
  (await todas(`select * from verify_ledger()`)).length === 0,
  'y el libro mayor cuadra después de todo esto',
)

// ---------------------------------------------------------------------------------------
// La cara que todavia no existe
// ---------------------------------------------------------------------------------------

// Lo que entra por primera vez se queda entero en almacen: nadie le ha dado cara de picking
// nunca, asi que no habia renglon de existencia que mirar y la lista no lo veia.

await como(jefe)
await limpiar()
await dejar(reserva.id, jugo, 'PAL-JUGO-NUEVO', 200)

const estrena = await todas(`select * from posiciones_a_reabastecer()`)
check(estrena.length === 1, 'un producto sin cara de picking entra en la lista')
check(estrena[0]?.product_id === jugo, 'y es el que acaba de llegar')
check(
  estrena[0]?.location_id === cara.id,
  'la cara que le toca es la boca de su propio carril: el pallet sube, no viaja',
)
check(Number(estrena[0]?.pct) === 0, 'y va en cero, que es lo que hay en una cara que no existe')

const aviso = await todas(`select * from picking_bajo`)
check(
  aviso.some((f) => f.posicion === cara.code && Number(f.pct) === 0),
  'el jefe la ve en el aviso antes de lanzar, no despues de apretar el boton',
)

await one(`select * from lanzar_reabastecimiento()`)
const nacida = await one(`select to_location_id, product_id from task where type = 'REPLENISH'`)
check(
  nacida.to_location_id === cara.id && nacida.product_id === jugo,
  'y al lanzar nace la tarea que la estrena',
)

// Sin estiba cargada tambien: el tope sale de `pallet_config`, que un producto nacido de un
// archivo de SAP no tiene, y pedirle las medidas del hueco a quien solo necesita saber que
// esta vacio lo dejaba fuera para siempre.
await limpiar()
const { id: sinEstiba } = await one(
  `insert into product (sku, name, base_uom) values ('REP-SIN-ESTIBA', 'REP-SIN-ESTIBA', 'ST')
   returning id`,
)
await one(
  `insert into packaging_level (product_id, code, qty_base_units, is_pick_unit)
   values ($1, 'CASE', 10, true) returning id`,
  [sinEstiba],
)
await dejar(reserva.id, sinEstiba, 'PAL-SIN-ESTIBA', 120)

const conSinEstiba = await todas(`select * from posiciones_a_reabastecer()`)
check(
  conSinEstiba.length === 1 && conSinEstiba[0].product_id === sinEstiba,
  'un producto sin estiba cargada tambien estrena cara: vacia es vacia',
)

// Dos sin cara no se pelean la misma posicion.
await limpiar()
await dejar(reserva.id, jugo, 'PAL-JUGO-DOS', 200)
await dejar(otroCarril.id, sinEstiba, 'PAL-SIN-ESTIBA-DOS', 120)

const dos = await todas(`select * from posiciones_a_reabastecer()`)
check(dos.length === 2, 'dos productos sin cara entran los dos')
check(
  dos[0].location_id !== dos[1].location_id,
  'y cada uno a su posicion: dos pallets al mismo hueco no cabrian',
)

// Y no se gasta una posicion en quien no tiene con que llenarla.
await limpiar()
await dejar(reserva.id, jugo, null, 200)
check(
  (await todas(`select * from posiciones_a_reabastecer()`)).length === 0,
  'de cajas sueltas no se estrena cara: hace falta un pallet entero',
)

await db.close()
