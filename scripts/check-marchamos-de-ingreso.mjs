import { bootDb, check } from './lib/boot-db.mjs'

/**
 * Los marchamos del camion que llega.
 *
 * Al reves que en despacho, aqui **no son obligatorios**: el marchamo del camion que entra lo
 * puso quien cargo, y nadie sabe todavia si todos los camiones traen. La caja esta en
 * pantalla para anotarlos y el camion se cierra con ellos o sin ellos.
 *
 * Y son los mismos plastiquitos que en despacho: la tira blanca que se teclea y el perno
 * verde que se escanea. Los dos llevan seis digitos y el numero se guarda tal como viene,
 * sin rellenar ni recortar.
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

const ana = await gente('ana@ejemplo.test', 'chequeador')
const operario = await gente('aux@ejemplo.test', 'auxiliar')
await como(ana)

const { id: doc } = await one(
  `insert into inbound_doc (pedido, status) values ('PED-700', 'RECEIVING') returning id`,
)

// --- los dos formatos, tal como vienen impresos -----------------------------------------

const tira = await one(`select * from poner_marchamo_de_ingreso($1, '105907')`, [doc])
check(tira.repetido === false, 'la tira blanca se anota tecleada')

const perno = await one(`select * from poner_marchamo_de_ingreso($1, '000441')`, [doc])
check(perno.repetido === false, 'y el perno verde, escaneado')

const guardados = await todas(`select * from marchamos_del_ingreso($1)`, [doc])
check(
  guardados.map((m) => m.codigo).join(' ') === '105907 000441',
  'se guardan tal como vienen, con los ceros delante y en el orden en que se pusieron',
)
check(guardados[0].puso === 'ana', 'con quien los anoto')
check(
  /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/.test(guardados[0].cuando),
  'y la hora del reloj de la bodega',
)

// Y el sistema NO rellena los ceros que falten. Tecleando 441 con 000441 en la mano podria
// parecer el mismo plastiquito, pero rellenar daria por bueno cualquier numero corto teclado
// por error, y nadie se enteraria hasta que el papel no cuadrara. Se piden los seis.
const sinCeros = await falla(`select * from poner_marchamo_de_ingreso($1, '441')`, [doc])
check(sinCeros?.includes('trae 3'), 'teclear 441 no se rellena a 000441: faltan tres digitos')
check(
  sinCeros?.includes('ceros de adelante'),
  'y se le dice por que, que es el error facil: el perno verde lleva ceros y la mano los salta',
)
check(
  (await todas(`select * from marchamos_del_ingreso($1)`, [doc])).length === 2,
  'y no queda nada guardado a medias',
)

// --- hasta tres, igual que en despacho ---------------------------------------------------

await one(`select * from poner_marchamo_de_ingreso($1, '105908')`, [doc])
const cuarto = await falla(`select * from poner_marchamo_de_ingreso($1, '105909')`, [doc])
check(cuarto?.includes('hasta 3 marchamos'), 'y no pasa de tres')

const repetido = await falla(`select * from poner_marchamo_de_ingreso($1, '105907')`, [doc])
check(repetido?.includes('ya está anotado'), 'el mismo no se cuenta dos veces')

// --- no es obligatorio: el camion se cierra sin ninguno ---------------------------------

const { id: pelado } = await one(
  `insert into inbound_doc (pedido, status) values ('PED-701', 'RECEIVING') returning id`,
)
await db.query(`update inbound_doc set status = 'CLOSED' where id = $1`, [pelado])
check(
  (await one(`select status from inbound_doc where id = $1`, [pelado])).status === 'CLOSED',
  'un camion sin marchamos se cierra igual: aqui no son obligatorios',
)

// --- y una vez cerrado, no se tocan -----------------------------------------------------

await db.query(`update inbound_doc set status = 'CLOSED' where id = $1`, [doc])
const tarde = await falla(`select * from poner_marchamo_de_ingreso($1, '105910')`, [doc])
check(tarde?.includes('ya se cerró'), 'al camion cerrado no se le añaden marchamos')
const noQuita = await falla(`select quitar_marchamo_de_ingreso($1, '105907')`, [doc])
check(noQuita?.includes('ya se cerró'), 'ni se le quitan')

// --- el mismo numero en otro camion avisa, mirando los dos lados ------------------------

const { id: otro } = await one(
  `insert into inbound_doc (pedido, status) values ('PED-702', 'RECEIVING') returning id`,
)
const aviso = await one(`select * from poner_marchamo_de_ingreso($1, '105907')`, [otro])
check(aviso.repetido === true, 'un numero que ya entro en otro camion avisa')
check(aviso.en_el_camion === 'PED-700', 'y dice en cual')

// Y tambien mira los de despacho, porque los plastiquitos son los mismos.
const { id: anden } = await one(`select id from dock_door where code = 'AND-05'`)
const { id: salida } = await one(
  `insert into sales_order (code, transporte, status, dock_door_id)
   values ('T-777', 'T-777', 'RELEASED', $1) returning id`,
  [anden],
)
await one(`select * from poner_marchamo($1, '999111')`, [salida])
const { id: tercero } = await one(
  `insert into inbound_doc (pedido, status) values ('PED-703', 'RECEIVING') returning id`,
)
const cruzado = await one(`select * from poner_marchamo_de_ingreso($1, '999111')`, [tercero])
check(
  cruzado.repetido === true && cruzado.en_el_camion === 'T-777',
  'y avisa aunque el numero se haya usado en un despacho: son los mismos plastiquitos',
)

// --- quitar uno mal tecleado ------------------------------------------------------------

await one(`select quitar_marchamo_de_ingreso($1, '999111')`, [tercero])
check(
  (await todas(`select * from marchamos_del_ingreso($1)`, [tercero])).length === 0,
  'un numero mal tecleado se quita mientras el camion este abierto',
)

// --- permisos ---------------------------------------------------------------------------

await como(operario)
const sinPermiso = await falla(`select * from poner_marchamo_de_ingreso($1, '000011')`, [otro])
check(sinPermiso?.includes('chequeador'), 'el marchamo lo anota el chequeador, no el auxiliar')

check(
  (
    await one(
      `select has_table_privilege('authenticated', 'ingreso_marchamo', 'update') as puede`,
    )
  ).puede === false,
  'y por la API no se puede reescribir un marchamo anotado',
)

// --- seis digitos, ni mas ni menos -----------------------------------------------------

await como(ana)

// Los dos formatos de Dinant llevan seis numeros: la tira blanca imprime 105907 y el perno
// verde 000441. Antes entraba cualquier cosa de hasta 40 caracteres, asi que un escaneo que
// se iba al campo de al lado quedaba guardado como si fuera un marchamo.
const conLetras = await falla(`select * from poner_marchamo_de_ingreso($1, 'AB1234')`, [doc])
check(conLetras?.includes('sin letras'), 'un marchamo con letras no entra')
const largo = await falla(`select * from poner_marchamo_de_ingreso($1, '1234567')`, [doc])
check(largo?.includes('6 dígitos'), 'ni uno de siete digitos, y dice cuantos trae')
const conGuion = await falla(`select * from poner_marchamo_de_ingreso($1, '105-907')`, [doc])
check(conGuion?.includes('sin letras'), 'ni con guiones')

// --- y el que se teclea mal se arregla en su renglon -------------------------------------

// Ninguna de esas reglas ve un 105908 por 105907: son seis digitos y estan mal. Camion
// propio, que el de arriba ya se cerro.
const beto = await gente('beto@ejemplo.test', 'chequeador')
await como(ana)
const { id: abierto } = await one(
  `insert into inbound_doc (pedido, status) values ('PED-704', 'RECEIVING') returning id`,
)
for (const c of ['300001', '300002', '300003']) {
  await one(`select * from poner_marchamo_de_ingreso($1, $2)`, [abierto, c])
}

await como(beto)
await one(`select * from cambiar_marchamo_de_ingreso($1, '300002', '300009')`, [abierto])

const corregidos = await todas(`select * from marchamos_del_ingreso($1)`, [abierto])
check(
  corregidos.map((m) => m.codigo).join(' ') === '300001 300009 300003',
  'el numero corregido se queda en su renglon: no cambia de puerta',
)
check(
  corregidos[1].puso === 'ana' && corregidos[1].corrigio === 'beto',
  'y queda quien lo puso y quien puso el numero que consta, que no son el mismo',
)
check(
  corregidos[0].corrigio === '',
  'el que nadie toco no dice nada: «puso Ana · corrigio Ana» no le sirve a nadie',
)

// Guardar el mismo numero no es corregir, asi que no se firma: si se firmara, este guardado
// de Ana borraria a Beto del renglon que corrigio Beto.
await como(ana)
await one(`select * from cambiar_marchamo_de_ingreso($1, '300009', '300009')`, [abierto])
check(
  (await todas(`select * from marchamos_del_ingreso($1)`, [abierto]))[1].corrigio === 'beto',
  'guardar el mismo numero no cuenta como correccion ni cambia de firma',
)

// Y cuando el que abrio el renglon acaba poniendo el numero que consta, ya no hay dos firmas
// que contar: «puso Ana · corrigio Ana» no le dice nada a nadie.
await one(`select * from cambiar_marchamo_de_ingreso($1, '300009', '300010')`, [abierto])
check(
  (await todas(`select * from marchamos_del_ingreso($1)`, [abierto]))[1].corrigio === '',
  'y si al final lo corrige quien lo puso, queda una sola firma y no dos',
)

const aUnoQueEsta = await falla(`select * from cambiar_marchamo_de_ingreso($1, '300010', '300001')`, [
  abierto,
])
check(
  aUnoQueEsta?.includes('ya está anotado'),
  'no se puede corregir a un numero que ya esta en el mismo camion',
)

const cortoAlCorregir = await falla(`select * from cambiar_marchamo_de_ingreso($1, '300010', '441')`, [
  abierto,
])
check(cortoAlCorregir?.includes('trae 3'), 'y la regla de los seis digitos vale al corregir')

const queNoEsta = await falla(`select * from cambiar_marchamo_de_ingreso($1, '999999', '888888')`, [
  abierto,
])
check(
  queNoEsta?.includes('no está anotado'),
  'y corregir uno que no esta en el camion lo dice, en vez de no hacer nada',
)

await como(operario)
const sinPermisoAlCorregir = await falla(
  `select * from cambiar_marchamo_de_ingreso($1, '300010', '777777')`,
  [abierto],
)
check(
  sinPermisoAlCorregir?.includes('chequeador'),
  'al auxiliar le sale lo del permiso, no lo del formato',
)

// --- cerrado el camion, lo que consta consta ---------------------------------------------

await como(ana)
await db.query(`update inbound_doc set status = 'CLOSED' where id = $1`, [abierto])
const yaCerrado = await falla(`select * from cambiar_marchamo_de_ingreso($1, '300010', '666666')`, [
  abierto,
])
check(
  yaCerrado?.includes('ya se cerró'),
  'el camion cerrado no cambia de marchamos, ni corrigiendolos',
)

await db.close()
