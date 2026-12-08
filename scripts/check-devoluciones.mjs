import { bootDb, check } from './lib/boot-db.mjs'

/**
 * Las devoluciones de ruta: entran a la jaula y el motivo dice a dónde van.
 *
 * Lo que aquí se fija: que registrar no levante tarea de guardar —que es lo que rompería el
 * andén 15—, que el motivo mande el destino y se pueda cambiar a la hora de mirarlo, que
 * calidad y desguace no pidan posición y picking y almacén sí, y que la hoja no pueda mover
 * lo que ya no está en la jaula.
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

const jefe = await usuario('jefe-dev@ejemplo.test', 'supervisor')
const chequeador = await usuario('chq-dev@ejemplo.test', 'chequeador')
const auxiliar = await usuario('aux-dev@ejemplo.test', 'auxiliar')
const como = (id) => db.query(`select set_config('request.jwt.claim.sub', '${id}', false)`)

// Una caja son 10 unidades, así que tres cajas son 30.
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
  return id
}

await producto('DEV-1')

await como(jefe)

// ---------------------------------------------------------------------------------------
// La jaula
// ---------------------------------------------------------------------------------------

const jaula = await one(`select * from jaula_de_devoluciones()`)
check(jaula?.code === 'STG-AND-15', 'la jaula es la posición del andén con oficio de devoluciones')

const motivos = await todas(`select * from motivo_de_devolucion order by sort_order`)
check(motivos.length === 8, 'el catálogo arranca con ocho motivos')
check(
  motivos.every((m) => ['PICKING', 'ALMACEN', 'CALIDAD', 'DESGUACE'].includes(m.destino)),
  'y cada uno dice a dónde manda el producto',
)

// ---------------------------------------------------------------------------------------
// Registrar
// ---------------------------------------------------------------------------------------

await como(auxiliar)
const noEsSuyo = await falla(
  `select * from registrar_devolucion(p_codigo => 'DEV-1', p_cajas => 3, p_sueltas => 0, p_motivo => 'CLIENTE_CERRADO', p_vence => '2027-03-01')`,
)
check(noEsSuyo?.includes('atiende el andén'), 'el auxiliar no registra devoluciones')

await como(chequeador)
const sinMotivo = await falla(`select * from registrar_devolucion(p_codigo => 'DEV-1', p_cajas => 3, p_sueltas => 0, p_motivo => 'INVENTADO', p_vence => '2027-03-01')`)
check(sinMotivo?.includes('Escoge por qué'), 'y sin un motivo del catálogo no entra nada')

const sinNada = await falla(
  `select * from registrar_devolucion(p_codigo => 'DEV-1', p_cajas => 0, p_sueltas => 0,
     p_motivo => 'CLIENTE_CERRADO', p_vence => '2027-03-01')`,
)
check(sinNada?.includes('cuántas cajas y cuántas sueltas'), 'ni sin decir cuánto volvió')


const vuelta = await one(
  `select * from registrar_devolucion(p_codigo => 'DEV-1', p_cajas => 3, p_sueltas => 0, p_motivo => 'CLIENTE_CERRADO', p_lote => 'L-RUTA', p_vence => '2027-03-01')`,
)
check(Number(vuelta.cantidad) === 30, 'tres cajas de diez son treinta unidades')
check(vuelta.jaula === jaula.code, 'y entran a la jaula')

check(
  Number(
    (
      await one(`select coalesce(sum(qty_base), 0) as hay from stock where location_id = $1`, [
        jaula.id,
      ])
    ).hay,
  ) === 30,
  'la existencia queda en la jaula de verdad, no sólo en la hoja',
)
check(
  (await todas(`select * from task where from_location_id = $1`, [jaula.id])).length === 0,
  'y no nace ninguna tarea de guardar: el producto se queda ahí hasta que lo miren',
)

const enLista = await one(`select * from en_la_jaula where id = $1`, [vuelta.devolucion_id])
check(enLista?.destino === 'PICKING', 'la hoja dice a dónde lo manda su motivo')
check(enLista.sku === 'DEV-1' && Number(enLista.por_caja) === 10, 'con su producto y su caja')

// ---------------------------------------------------------------------------------------
// Resolver
// ---------------------------------------------------------------------------------------

await como(chequeador)
const noEvalua = await falla(`select * from resolver_devolucion($1)`, [vuelta.devolucion_id])
check(noEvalua?.includes('del supervisor'), 'el que la recibe no es el que la evalúa')

await como(jefe)
const sinDecirDonde = await falla(`select * from resolver_devolucion($1)`, [vuelta.devolucion_id])
check(sinDecirDonde?.includes('Escanea dónde'), 'a picking hay que decir dónde se dejó')

// La cara tiene que ser la boca del carril: `reasignar_area` manda lo de adentro al almacén
// porque lo de adentro no se surte (migración 0101). Y de alimento: DEV-1 no trae clase, así
// que `grupo_del_producto` lo da por alimento, y un carril de no alimento lo rebota la misma
// guarda que Reordenar. Sin este filtro la prueba depende de qué carril le toque.
const bocaVacia = (excluidos = []) => `
  select distinct on (l.carril) l.carril, l.id, l.code
  from location l
  join lane la on la.id = l.lane_id
  join zone z on z.id = la.zone_id
  where z.kind = 'floor' and l.retired_at is null and l.status = 'available'
    and coalesce(l.grupo, 'ALIMENTO') = 'ALIMENTO'
    and not exists (select 1 from stock s where s.location_id = l.id and s.qty_base > 0)
    ${excluidos.map((c) => `and l.carril <> '${c}'`).join(' ')}
  order by l.carril, l.dist_despacho_m nulls last, l.code`

const caraDePicking = await one(`${bocaVacia()} limit 1`)
await one(`select reasignar_area(array[$1::uuid], 'PICKING')`, [caraDePicking.id])

const alAlmacen = await one(`
  select l.code from location l
  join location_area lar on lar.location_id = l.id and lar.valid_to is null
  join area a on a.id = lar.area_id and a.code = 'ALMACEN'
  where l.retired_at is null and l.status = 'available' limit 1`)

const areaEquivocada = await falla(`select * from resolver_devolucion($1, $2)`, [
  vuelta.devolucion_id,
  alAlmacen.code,
])
check(
  areaEquivocada?.includes('va a picking') && areaEquivocada?.includes('es de almacén'),
  'y si el motivo dice picking no vale dejarlo en el almacén: nombra las dos áreas como se '
    + 'nombran, con su tilde y no con su código',
)

// La guarda de grupo, a propósito: DEV-1 no trae clase, así que es alimento, y una cara de
// picking marcada en un carril de no alimento tiene que rebotarlo. Esto es lo que la prueba
// tropezaba sin querer según qué carril le tocara, y nadie lo estaba comprobando.
const caraDeJabon = await one(`
  select distinct on (l.carril) l.carril, l.id, l.code
  from location l
  join lane la on la.id = l.lane_id
  join zone z on z.id = la.zone_id
  where z.kind = 'floor' and l.retired_at is null and l.status = 'available'
    and l.grupo = 'NO_ALIMENTO'
    and not exists (select 1 from stock s where s.location_id = l.id and s.qty_base > 0)
  order by l.carril, l.dist_despacho_m nulls last, l.code
  limit 1`)
await one(`select reasignar_area(array[$1::uuid], 'PICKING')`, [caraDeJabon.id])

const noEsSuZona = await falla(`select * from resolver_devolucion($1, $2)`, [
  vuelta.devolucion_id,
  caraDeJabon.code,
])
check(
  noEsSuZona?.includes('sólo va lo que no es alimento'),
  'y una cara de picking en la zona del jabón tampoco: eso es alimento',
)

const aPicking = await one(`select * from resolver_devolucion($1, $2)`, [
  vuelta.devolucion_id,
  caraDePicking.code,
])
check(aPicking.destino === 'PICKING' && aPicking.a === caraDePicking.code, 'y así sí entra')
check(
  Number(
    (
      await one(`select coalesce(sum(qty_base), 0) as hay from stock where location_id = $1`, [
        caraDePicking.id,
      ])
    ).hay,
  ) === 30,
  'las treinta unidades están en la cara',
)
check(
  (await todas(`select * from en_la_jaula where id = $1`, [vuelta.devolucion_id])).length === 0,
  'y la devolución sale de la hoja',
)

const otraVez = await falla(`select * from resolver_devolucion($1, $2)`, [
  vuelta.devolucion_id,
  caraDePicking.code,
])
check(otraVez?.includes('ya se resolvió'), 'resolverla dos veces no mueve nada')

// ---------------------------------------------------------------------------------------
// Calidad, desguace, y cambiar de opinión
// ---------------------------------------------------------------------------------------

await como(chequeador)
const averiada = await one(
  `select * from registrar_devolucion(p_codigo => 'DEV-1', p_cajas => 2, p_sueltas => 0, p_motivo => 'AVERIADO_RUTA', p_lote => 'L-RUTA', p_vence => '2027-03-01')`,
)

await como(jefe)
const sinEspacios = await falla(`select * from resolver_devolucion($1, null, null, 'Mojada')`, [
  averiada.devolucion_id,
])
check(
  sinEspacios?.includes('ni un espacio marcado'),
  'sin espacios de calidad lo dice, y dice quién los marca',
)

const hueco = await one(`${bocaVacia([caraDePicking.carril])} limit 1`)
await one(`select reasignar_area(array[$1::uuid], 'CALIDAD')`, [hueco.id])

const sinNota = await falla(`select * from resolver_devolucion($1)`, [averiada.devolucion_id])
check(sinNota?.includes('qué tiene ese producto'), 'a calidad no se manda nada sin decir qué tiene')

const aCalidad = await one(`select * from resolver_devolucion($1, null, null, 'Caja aplastada')`, [
  averiada.devolucion_id,
])
check(aCalidad.destino === 'CALIDAD', 'con la nota se va a calidad')
check(aCalidad.a === hueco.code, 'y a un espacio de calidad de verdad, no a una lista')

// Y la que llega a calidad con el destino cambiado a mano tiene que llegar igual de contada.
// El movimiento se apunta con la razón del **destino** y no con la del **motivo**: una de
// «cliente cerrado» mandada a calidad quedaba como traslado, y `en_calidad` —que busca el
// bloqueo de calidad— enseñaba el pallet retenido sin nota, sin fecha y sin firma. Justo la
// nota que la pantalla pide diciendo «eso es lo que va a leer calidad».
const otroHueco = await one(`${bocaVacia([caraDePicking.carril, hueco.carril])} limit 1`)
await one(`select reasignar_area(array[$1::uuid], 'CALIDAD')`, [otroHueco.id])

await como(chequeador)
const cerrada = await one(`select * from registrar_devolucion(p_codigo => 'DEV-1', p_cajas => 1, p_sueltas => 0, p_motivo => 'CLIENTE_CERRADO', p_vence => '2027-03-01')`)
await como(jefe)
const aManoACalidad = await one(
  `select * from resolver_devolucion($1, null, 'CALIDAD', 'Vino mojada del camión')`,
  [cerrada.devolucion_id],
)
check(
  aManoACalidad.a === otroHueco.code,
  'la que se manda a calidad a mano también entra en un espacio de calidad',
)
const leeCalidad = await one(`select nota, quien from en_calidad where posicion = $1`, [
  otroHueco.code,
])
check(
  leeCalidad?.nota === 'Vino mojada del camión',
  'y calidad lee la nota, aunque el motivo dijera otra cosa',
)
check(leeCalidad?.quien !== null, 'y sabe quién la retuvo')

await como(chequeador)
const vencida = await one(`select * from registrar_devolucion(p_codigo => 'DEV-1', p_cajas => 1, p_sueltas => 0, p_motivo => 'VENCIDO_RUTA', p_vence => '2027-03-01')`)
await como(jefe)
const aDesguace = await one(`select * from resolver_devolucion($1)`, [vencida.devolucion_id])
check(aDesguace.destino === 'DESGUACE', 'lo vencido se va al desguace sin preguntar dónde')
check(aDesguace.a === 'fuera del inventario', 'y de ahí no vuelve')
check(
  Number(
    (
      await one(`select coalesce(sum(qty_base), 0) as hay from stock where location_id = $1`, [
        jaula.id,
      ])
    ).hay,
  ) === 0,
  'la jaula queda vacía: el desguace se lleva el saldo',
)

await como(chequeador)
const parecia = await one(`select * from registrar_devolucion(p_codigo => 'DEV-1', p_cajas => 1, p_sueltas => 0, p_motivo => 'CLIENTE_CERRADO', p_vence => '2027-03-01')`)
await como(jefe)
const cambiada = await one(
  `select * from resolver_devolucion($1, null, 'DESGUACE', 'Venía mojada del camión')`,
  [parecia.devolucion_id],
)
check(
  cambiada.destino === 'DESGUACE',
  'el que la mira de cerca puede cambiar el destino: manda lo que de verdad pasó',
)
check(
  (await one(`select destino_final from devolucion where id = $1`, [parecia.devolucion_id]))
    .destino_final === 'DESGUACE',
  'y eso es lo que queda apuntado, no lo que decía el motivo',
)

// ---------------------------------------------------------------------------------------
// La hoja no mueve lo que no está
// ---------------------------------------------------------------------------------------

await como(chequeador)
const fantasma = await one(`select * from registrar_devolucion(p_codigo => 'DEV-1', p_cajas => 4, p_sueltas => 0, p_motivo => 'SOBRANTE_RUTA', p_vence => '2027-03-01')`)
await db.query(`delete from stock where location_id = $1`, [jaula.id])

await como(jefe)
const noEsta = await falla(`select * from resolver_devolucion($1, $2)`, [
  fantasma.devolucion_id,
  caraDePicking.code,
])
check(noEsta?.includes('alguien ya la movió'), 'si ya no está en la jaula no se mueve de papel')

// ---------------------------------------------------------------------------------------
// Los días se cuentan con el reloj de la bodega
// ---------------------------------------------------------------------------------------

// Las dos horas están a los dos lados de la medianoche de Honduras a propósito. Contando en
// UTC las dos caen el mismo día o los dos el anterior —el desfase es el mismo para ambas—,
// así que la vista diría lo mismo de las dos; con el reloj de la bodega una es de ayer y la
// otra de hoy, corra la prueba a la hora que corra. Así salía «hace 1 día» de una devolución
// recibida a las seis de la tarde.
const diasDesde = async (cuando) => {
  await db.query(
    `update devolucion
        set registrada_at = ((now() at time zone reloj_de_bodega())::date + $2::interval)
                            at time zone reloj_de_bodega()
      where id = $1`,
    [fantasma.devolucion_id, cuando],
  )
  const fila = await one(`select dias from en_la_jaula where id = $1`, [fantasma.devolucion_id])
  return Number(fila.dias)
}

check(
  (await diasDesde('-1 day 23 hours 50 minutes')) === 1,
  'lo de anoche lleva un día esperando',
)
check((await diasDesde('10 minutes')) === 0, 'y lo de esta madrugada, ninguno')

check(
  (await todas(`select * from verify_ledger()`)).length === 0,
  'y el libro mayor cuadra después de todo esto',
)

// --- cajas y sueltas, como en el resto del sistema -------------------------------------

// Lo que vuelve de ruta vuelve roto por la mitad, asi que las dos cuentan y por separado.
const partida = await one(
  `select * from registrar_devolucion(p_codigo => 'DEV-1', p_cajas => 2, p_sueltas => 7,
     p_motivo => 'CLIENTE_CERRADO', p_vence => '2027-03-01')`,
)
check(Number(partida.cantidad) === 27, 'dos cajas de diez y siete sueltas son veintisiete')

const soloSueltas = await one(
  `select * from registrar_devolucion(p_codigo => 'DEV-1', p_cajas => 0, p_sueltas => 4,
     p_motivo => 'CLIENTE_CERRADO', p_vence => '2027-03-01')`,
)
check(Number(soloSueltas.cantidad) === 4, 'y cuatro sueltas sin ninguna caja tambien entran')

const mediaCaja = await falla(
  `select * from registrar_devolucion(p_codigo => 'DEV-1', p_cajas => 2.5, p_sueltas => 0,
     p_motivo => 'CLIENTE_CERRADO', p_vence => '2027-03-01')`,
)
check(
  mediaCaja?.includes('números enteros'),
  'media caja no se teclea como 2.5: eso son sueltas, y asi lo dice',
)

const enNegativo = await falla(
  `select * from registrar_devolucion(p_codigo => 'DEV-1', p_cajas => 1, p_sueltas => -3,
     p_motivo => 'CLIENTE_CERRADO', p_vence => '2027-03-01')`,
)
check(enNegativo?.includes('negativas'), 'ni se descuenta nada metiendo un numero negativo')

// --- el vencimiento no es opcional, el lote si ------------------------------------------

const sinVence = await falla(
  `select * from registrar_devolucion(p_codigo => 'DEV-1', p_cajas => 1, p_sueltas => 0,
     p_motivo => 'CLIENTE_CERRADO')`,
)
check(
  sinVence?.includes('vencimiento'),
  'sin vencimiento no entra a la jaula: es lo que decide si eso se vuelve a vender',
)

const sinLote = await one(
  `select * from registrar_devolucion(p_codigo => 'DEV-1', p_cajas => 1, p_sueltas => 0,
     p_motivo => 'CLIENTE_CERRADO', p_vence => '2027-03-01')`,
)
check(Number(sinLote.cantidad) === 10, 'y el lote sigue siendo opcional: no siempre se lee')

// --- los dias que lleva en la jaula ----------------------------------------------------

// Lo que vuelve de ruta se degrada esperando, asi que la vista dice cuando ya lleva
// demasiado y el umbral vive en `site`, para que el jefe lo cambie sin tocar codigo.
const { dias_en_jaula_avisa: umbral } = await one(`select dias_en_jaula_avisa from site limit 1`)
check(Number(umbral) === 3, 'el aviso arranca a los tres dias')

const recien = await todas(`select dias, lleva_mucho from en_la_jaula order by registrada_at`)
check(
  recien.every((f) => Number(f.dias) === 0 && f.lleva_mucho === false),
  'lo de hoy no lleva nada esperando',
)

const { id: vieja } = await one(
  `select * from registrar_devolucion(p_codigo => 'DEV-1', p_cajas => 1, p_sueltas => 0,
     p_motivo => 'CLIENTE_CERRADO', p_vence => '2027-03-01')`,
).then((r) => ({ id: r.devolucion_id }))
await db.query(
  `update devolucion set registrada_at = now() - interval '5 days' where id = $1`,
  [vieja],
)
check(
  (await one(`select dias, lleva_mucho from en_la_jaula where id = $1`, [vieja])).lleva_mucho ===
    true,
  'y la que lleva cinco dias con el umbral en tres lo canta',
)

await db.query(`update site set dias_en_jaula_avisa = 10`)
check(
  (await one(`select lleva_mucho from en_la_jaula where id = $1`, [vieja])).lleva_mucho === false,
  'subiendo el umbral a diez deja de cantarlo, sin que nadie toque codigo',
)

// --- la devolucion se parte ------------------------------------------------------------

// El caso normal de lo que vuelve de ruta: de las diez cajas, tres venian golpeadas y se van
// al desguace, y siete estan buenas y vuelven a surtirse.
await como(chequeador)
// Con el lote de la cara de picking que ya se preparo arriba: la guarda del carril rebota el
// mismo producto con otro lote, y eso ya lo fija su propia prueba.
const diez = await one(
  `select * from registrar_devolucion(p_codigo => 'DEV-1', p_cajas => 10, p_sueltas => 0,
     p_motivo => 'SOBRANTE_RUTA', p_lote => 'L-RUTA', p_vence => '2027-03-01')`,
)
check(Number(diez.cantidad) === 100, 'diez cajas de diez son cien unidades')

await como(jefe)
const golpeadas = await one(
  `select * from resolver_devolucion($1, null, 'DESGUACE', 'tres cajas golpeadas', 3, 0)`,
  [diez.devolucion_id],
)
check(Number(golpeadas.cantidad) === 30, 'se van treinta unidades al desguace')
check(Number(golpeadas.queda) === 70, 'y quedan setenta en la jaula')

const sigue = await one(`select queda, ya_salio, qty_base from en_la_jaula where id = $1`, [
  diez.devolucion_id,
])
check(
  Number(sigue.queda) === 70 && Number(sigue.qty_base) === 100,
  'la jaula ensena lo que queda, y lo que volvio sigue dicho aparte',
)
check(
  (await one(`select resuelta_at from devolucion where id = $1`, [diez.devolucion_id]))
    .resuelta_at === null,
  'y la devolucion no se cierra al primer pedazo',
)

const noCabe = await falla(
  `select * from resolver_devolucion($1, $2, 'PICKING', null, 9, 0)`,
  [diez.devolucion_id, caraDePicking.code],
)
check(noCabe?.includes('quedan'), 'no se puede sacar mas de lo que queda, y dice cuanto queda')

const buenas = await one(
  `select * from resolver_devolucion($1, $2, 'PICKING', null, 7, 0)`,
  [diez.devolucion_id, caraDePicking.code],
)
check(Number(buenas.cantidad) === 70 && Number(buenas.queda) === 0, 'y las siete buenas se van')

const cerrada2 = await one(
  `select resuelta_at, destino_final from devolucion where id = $1`,
  [diez.devolucion_id],
)
check(cerrada2.resuelta_at !== null, 'ahi si se cierra la devolucion: ya no queda nada')
check(
  cerrada2.destino_final === 'VARIOS',
  'y su destino es «varios», porque los pedazos no fueron al mismo sitio',
)

check(
  (await one(`select count(*)::int as n from en_la_jaula where id = $1`, [diez.devolucion_id]))
    .n === 0,
  'y sale de la lista de la jaula',
)

const pedazos = await todas(
  `select s.qty_base, s.destino, l.code as donde
   from devolucion_salida s left join location l on l.id = s.location_id
   where s.devolucion_id = $1 order by s.salio_at`,
  [diez.devolucion_id],
)
check(pedazos.length === 2, 'quedan los dos pedazos anotados, uno por cada salida')
check(
  Number(pedazos[0].qty_base) === 30 &&
    pedazos[0].destino === 'DESGUACE' &&
    pedazos[0].donde === null,
  'el del desguace no deja posicion: no queda en ninguna parte',
)
check(
  Number(pedazos[1].qty_base) === 70 &&
    pedazos[1].destino === 'PICKING' &&
    pedazos[1].donde === caraDePicking.code,
  'y el de picking dice donde se dejo',
)

const yaNoQueda = await falla(
  `select * from resolver_devolucion($1, null, 'DESGUACE', null, 1, 0)`,
  [diez.devolucion_id],
)
check(yaNoQueda?.includes('ya se resolvió'), 'y no se le puede sacar nada mas')

// Y la que va entera sigue yendo entera sin teclear cantidad, que es lo de siempre.
await como(chequeador)
const entera = await one(
  `select * from registrar_devolucion(p_codigo => 'DEV-1', p_cajas => 2, p_sueltas => 0,
     p_motivo => 'VENCIDO_RUTA', p_vence => '2027-03-01')`,
)
await como(jefe)
const sinDecirCuanto = await one(`select * from resolver_devolucion($1)`, [entera.devolucion_id])
check(
  Number(sinDecirCuanto.cantidad) === 20 && Number(sinDecirCuanto.queda) === 0,
  'sin decir cuanto va todo lo que queda: el que no parte nada no teclea nada',
)
check(
  (await one(`select destino_final from devolucion where id = $1`, [entera.devolucion_id]))
    .destino_final === 'DESGUACE',
  'y su destino es uno solo, no «varios»',
)

// --- de donde volvio, sin que nadie lo teclee ------------------------------------------

// Un despacho que ya salio con DEV-1. Se inserta como SHIPPED a mano a proposito: lo que se
// prueba aqui es la busqueda del origen, no el circuito de despacho, que tiene sus pruebas.
const { id: andenDeCarga } = await one(`select dock_door_id as id from anden_de_carga limit 1`)
const salido = async (code, cajas, hace) => {
  const { id } = await one(
    `insert into sales_order (code, transporte, customer, status, dock_door_id, released_at,
       shipped_at)
     values ($1, $1, 'Pulperia del centro', 'SHIPPED', $2, now() - make_interval(days => $3),
       now() - make_interval(days => $3)) returning id`,
    [code, andenDeCarga, hace],
  )
  await one(
    `insert into order_line (order_id, line_no, product_id, qty_base, checked_qty_base)
     select $1, 1, id, $2, $2 from product where sku = 'DEV-1'`,
    [id, cajas * 10],
  )
  return id
}

const viejo = await salido('T-DEV-VIEJO', 40, 20)
await salido('T-DEV-NUEVO', 15, 2)

const candidatos = await todas(
  `select * from de_donde_pudo_volver((select id from product where sku = 'DEV-1'))`,
)
check(candidatos.length === 2, 'los dos despachos que llevaron ese producto salen de candidatos')
check(candidatos[0].camion === 'T-DEV-NUEVO', 'y el mas reciente va primero, que es el probable')
check(Number(candidatos[0].salieron) === 150, 'con lo que subio al camion: quince cajas de diez')
check(candidatos[0].cliente === 'Pulperia del centro', 'y el cliente, para poder reclamarle')
check(Number(candidatos[0].dias) === 2, 'y hace cuantos dias salio')

await como(chequeador)
const adivinada = await one(
  `select * from registrar_devolucion(p_codigo => 'DEV-1', p_cajas => 1, p_sueltas => 0,
     p_motivo => 'CLIENTE_CERRADO', p_vence => '2027-03-01')`,
)
check(adivinada.camion === 'T-DEV-NUEVO', 'la devolucion se cuelga sola del ultimo que salio')
check(
  (await one(`select origen_adivinado from devolucion where id = $1`, [adivinada.devolucion_id]))
    .origen_adivinado === true,
  'y queda marcada como adivinada: nadie la tecleo y no es un dato para reclamar a ciegas',
)
check(
  Number(adivinada.salieron) === 150 && Number(adivinada.ya_volvieron) === 10,
  'y dice cuanto salio y cuanto ha vuelto ya, contando esta',
)
check(adivinada.de_mas === false, 'diez de ciento cincuenta no es de mas')

// Lo que pone alguien a mano manda, y entonces deja de estar marcado como adivinado.
const aMano = await one(
  `select * from registrar_devolucion(p_codigo => 'DEV-1', p_cajas => 1, p_sueltas => 0,
     p_motivo => 'CLIENTE_CERRADO', p_vence => '2027-03-01', p_order_id => $1)`,
  [viejo],
)
check(aMano.camion === 'T-DEV-VIEJO', 'escogiendo otro despacho, se guarda ese')
check(
  (await one(`select origen_adivinado from devolucion where id = $1`, [aMano.devolucion_id]))
    .origen_adivinado === false,
  'y deja de estar marcada como adivinada: eso lo escogio una persona',
)

// Volver mas de lo que salio se dice y se recibe igual: es el criterio del marchamo repetido.
const deMas = await one(
  `select * from registrar_devolucion(p_codigo => 'DEV-1', p_cajas => 20, p_sueltas => 0,
     p_motivo => 'CLIENTE_CERRADO', p_vence => '2027-03-01')`,
)
check(deMas.de_mas === true, 'vuelven doscientas de las ciento cincuenta que salieron: lo dice')
check(
  Number(deMas.cantidad) === 200,
  'y la recibe igual: rechazarla dejaria producto fisico sin sitio en el sistema',
)

// Sin ningun despacho que la explique, entra con el origen en blanco.
await producto('DEV-SIN')
await como(chequeador)
const huerfana = await one(
  `select * from registrar_devolucion(p_codigo => 'DEV-SIN', p_cajas => 1, p_sueltas => 0,
     p_motivo => 'CLIENTE_CERRADO', p_vence => '2027-03-01')`,
)
check(huerfana.camion === '', 'un producto que nunca salio de aqui no tiene camion que ensenar')
check(
  (await one(`select order_id, origen_adivinado from devolucion where id = $1`, [
    huerfana.devolucion_id,
  ])).order_id === null,
  'y entra igual, sin origen: el camion pudo salir antes de que esto existiera',
)
check(huerfana.de_mas === false, 'y sin nada con que comparar no avisa de nada')

// La ventana: lo que salio hace mucho ya no es candidato de nada.
const soloNuevo = await todas(
  `select * from de_donde_pudo_volver((select id from product where sku = 'DEV-1'), 5)`,
)
check(
  soloNuevo.length === 1 && soloNuevo[0].camion === 'T-DEV-NUEVO',
  'con la ventana en cinco dias, el que salio hace veinte deja de ser candidato',
)

// Y la jaula lo ensena, con el aviso de que es adivinado.
const enJaula = await one(`select camion, origen_adivinado from en_la_jaula where id = $1`, [
  adivinada.devolucion_id,
])
check(
  enJaula.camion === 'T-DEV-NUEVO' && enJaula.origen_adivinado === true,
  'la jaula dice de que camion se cree que vino, y que eso lo adivino el sistema',
)

await db.close()
