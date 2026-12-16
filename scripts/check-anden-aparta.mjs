import { bootDb, check } from './lib/boot-db.mjs'

/**
 * El andén aparta su trabajo para quien está parado en él (migración 0177).
 *
 * Esto se escribió por una pregunta de José, medida antes de tocar nada: con cuatro
 * montacarguistas en «toda la bodega», uno parado en el andén 9 y cuatro pallets bajados en el
 * 9, **los cuatro sueltos se llevaron los cuatro pallets y el parado se quedó sin nada**.
 * Pararse en un andén sólo restringía a quien se paraba.
 *
 * Lo que aquí se fija, en los dos sentidos:
 *
 *  1. Sin nadie parado, el trabajo del andén es de todos.
 *  2. Con alguien parado que pueda con la tarea, es suya y de los que estén ahí.
 *  3. Y las cuatro formas de **no** apartar, que son las que evitan que un camión quede tirado:
 *     el chequeador parado (que nunca recibe `PUTAWAY`), el que no alcanza con su máquina, el
 *     que está pausado, y el que ya la devolvió.
 *  4. Lo que no pasa por un andén —contar— no se aparta nunca.
 */
const db = await bootDb()
const one = async (sql, params) => (await db.query(sql, params)).rows[0]
const como = (id) => db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [id])

const gente = async (correo, rol) => {
  const { id } = await one(`insert into auth.users (email) values ($1) returning id`, [correo])
  await db.query(
    `update profile set is_active = true, approved_at = now(), role = $2, full_name = $3
     where id = $1`,
    [id, rol, correo.split('@')[0]],
  )
  return id
}

const jefe = await gente('jefe@ejemplo.test', 'supervisor')
const suelto = await gente('suelto@ejemplo.test', 'montacargista')
const otroSuelto = await gente('otrosuelto@ejemplo.test', 'montacargista')
const parado = await gente('parado@ejemplo.test', 'montacargista')
const tambienParado = await gente('tambien@ejemplo.test', 'montacargista')
const chequeador = await gente('chequeador@ejemplo.test', 'chequeador')
const deRack = await gente('derack@ejemplo.test', 'montacargista')

const { id: producto } = await one(
  `insert into product (sku, name, base_uom) values ('A-1', 'Galleta', 'ST') returning id`,
)

const andenDe = async (code) =>
  (
    await one(
      `select l.id from location l join dock_door d on l.code = 'STG-' || d.code where d.code = $1`,
      [code],
    )
  ).id
const nueve = await andenDe('AND-09')
const trece = await andenDe('AND-13')

const destinos = (
  await db.query(
    `select id from location where kind = 'floor_stack' and retired_at is null order by code limit 4`,
  )
).rows

let siguiente = 0
const tarea = async (desde, { tipo = 'PUTAWAY', nivel = 0 } = {}) => {
  const destino = destinos[siguiente++ % destinos.length].id
  const { id } = await one(
    `insert into task (type, status, product_id, qty_base, from_location_id, to_location_id,
                       full_pallet, min_level)
     values ($1, 'READY', $2, 100, $3, $4, true, $5) returning id`,
    [tipo, producto, desde, destino, nivel],
  )
  return id
}

const pedir = async (quien, tipo = 'PUTAWAY') => {
  await como(quien)
  const r = await one(`select id from claim_next_task(array[$1]::task_type[])`, [tipo])
  return r?.id ?? null
}

/** Devuelve la tarea a la cola, sin dueño, para volver a preguntar desde cero. */
const aLaCola = (id) =>
  db.query(
    `update task set status = 'READY', assigned_to = null, assigned_at = null where id = $1`,
    [id],
  )

const turno = async (quien, equipo = 'MONTACARGA_PISO', rol = 'montacargista') => {
  await como(quien)
  await one(`select iniciar_turno($1, 'BOTH', $2)`, [equipo, rol])
}

await turno(suelto)
await turno(otroSuelto)
await turno(parado)
await turno(tambienParado)
await turno(deRack, 'MONTACARGA_RACK')
await como(chequeador)
await one(`select iniciar_turno(null, 'BOTH', 'chequeador')`)

// ---------------------------------------------------------------------------------------
// 1. Sin nadie parado, el trabajo del andén es de todos
// ---------------------------------------------------------------------------------------

const deTodos = await tarea(nueve)
check(
  (await pedir(suelto)) === deTodos,
  'sin nadie parado en el anden, al que anda por toda la bodega le cae su trabajo',
)
await aLaCola(deTodos)

// ---------------------------------------------------------------------------------------
// 2. Con alguien parado que puede con ella, es suya
// ---------------------------------------------------------------------------------------

await como(jefe)
await one(`select * from parar_en_anden($1, 'AND-09', false)`, [parado])

check((await pedir(suelto)) === null, 'con alguien parado en el 9, al suelto ya no le cae')
check((await pedir(otroSuelto)) === null, 'ni al segundo suelto: el anden tiene dueno')
check((await pedir(parado)) === deTodos, 'y se la lleva el que esta parado ahi')
await aLaCola(deTodos)

// ---------------------------------------------------------------------------------------
// 3. «El o los que estén ahí»: dos parados en el mismo andén lo comparten
// ---------------------------------------------------------------------------------------

await como(jefe)
await one(`select * from parar_en_anden($1, 'AND-09', false)`, [tambienParado])

const dos = [deTodos, await tarea(nueve)]
const paraUno = await pedir(parado)
const paraOtro = await pedir(tambienParado)
check(
  paraUno !== null && paraOtro !== null && paraUno !== paraOtro,
  'dos parados en el mismo anden se reparten su trabajo, una cada uno',
)
check((await pedir(suelto)) === null, 'y el suelto sigue sin tocarlo')
for (const t of dos) await aLaCola(t)

// El andén de al lado no se entera: lo que se aparta es ese andén, no la bodega.
const enElTrece = await tarea(trece)
check(
  (await pedir(suelto)) === enElTrece,
  'el anden 13 no se aparta porque haya gente parada en el 9',
)
await aLaCola(enElTrece)
await db.query(`delete from task where id = $1`, [enElTrece])

// ---------------------------------------------------------------------------------------
// 4. Las cuatro formas de no apartar, que son las que evitan el camion tirado
// ---------------------------------------------------------------------------------------

// Sin nadie capaz: los dos montacarguistas se van del anden y queda solo el chequeador.
await como(jefe)
await one(`select * from parar_en_anden($1, null, false)`, [parado])
await one(`select * from parar_en_anden($1, null, false)`, [tambienParado])
await como(chequeador)
await one(`select * from parar_en_anden($1, 'AND-09', true)`, [chequeador])

check(
  (await pedir(suelto)) === deTodos,
  'el chequeador parado en el anden no aparta el pallet: a el no le caen tareas de guardar',
)
await aLaCola(deTodos)

// El de rack parado no aparta una de piso: no puede con ella.
await como(jefe)
await one(`select * from parar_en_anden($1, null, false)`, [chequeador])
await one(`select * from parar_en_anden($1, 'AND-09', false)`, [deRack])
check(
  (await pedir(suelto)) === deTodos,
  'el montacarguista de rack parado en el anden no aparta un pallet de piso: no lo alcanza su franja',
)
await aLaCola(deTodos)

// El pausado tampoco aparta: no esta disponible.
await como(jefe)
await one(`select * from parar_en_anden($1, null, false)`, [deRack])
await one(`select * from parar_en_anden($1, 'AND-09', false)`, [parado])
await db.query(`update shift_assignment set paused_at = now() where profile_id = $1 and ended_at is null`, [
  parado,
])
check(
  (await pedir(suelto)) === deTodos,
  'el parado que esta marcado como no disponible no aparta nada',
)
await aLaCola(deTodos)
await db.query(`update shift_assignment set paused_at = null where profile_id = $1 and ended_at is null`, [
  parado,
])

// Y el que la devolvio deja de apartarla: ya dijo que no puede con ella.
check((await pedir(parado)) === deTodos, 'el parado la vuelve a tomar')
await como(parado)
await one(`select devolver_tarea($1, 'el pallet no estaba ahi')`, [deTodos])
check(
  (await pedir(suelto)) === deTodos,
  'la tarea que el parado devolvio deja de ser del anden: si no, se queda ahi para siempre',
)
await aLaCola(deTodos)

// ---------------------------------------------------------------------------------------
// 5. Contar no pasa por el anden, asi que no se aparta
// ---------------------------------------------------------------------------------------

const contar = await tarea(nueve, { tipo: 'COUNT' })
check(
  (await pedir(suelto, 'COUNT') ?? (await pedir(otroSuelto, 'COUNT'))) === contar,
  'una tarea de contar no se aparta por el anden, que es el filtro de guardar y surtir',
)
