import { bootDb, check } from './lib/boot-db.mjs'

/**
 * Hay montacargas de piso y hay montacargas de rack, y son cinco contra 34 personas. El
 * turno es lo que dice con que anda cada quien y de que lado de la operacion esta, y de
 * ahi sale lo unico que importa: que a nadie le toque una tarea que no puede hacer.
 */
const db = await bootDb()
const one = async (sql, params) => (await db.query(sql, params)).rows[0]
const fails = async (sql, params) =>
  db.query(sql, params).then(
    () => null,
    (e) => e.message,
  )

const { id: jefe } = await one(
  `insert into auth.users (email) values ('jefe@ejemplo.test') returning id`,
)
const { id: conEquipo } = await one(
  `insert into auth.users (email) values ('mc@ejemplo.test') returning id`,
)
const { id: aPie } = await one(
  `insert into auth.users (email) values ('aux@ejemplo.test') returning id`,
)
await db.query(`update profile set is_active = true, approved_at = now(), role = 'supervisor' where id = '${jefe}'`)
await db.query(`update profile set is_active = true, approved_at = now(), role = 'montacargista' where id = '${conEquipo}'`)
await db.query(`update profile set is_active = true, approved_at = now(), role = 'auxiliar' where id = '${aPie}'`)
const como = (id) => db.query(`select set_config('request.jwt.claim.sub', '${id}', false)`)

const alcanceRack = await one(`select max_level from equipment_type where code = 'MONTACARGA_RACK'`)
check(
  alcanceRack.max_level === 6,
  `el montacargas de rack alcanza los 6 niveles de abarrotes (${alcanceRack.max_level})`,
)

// La flota no hace falta para trabajar: se declara el tipo de equipo, no la unidad. Igual se
// registra una, porque el jefe la lleva y la vista tiene que seguir mostrandola.
await como(jefe)
await one(
  `insert into equipment (code, type_code) values ('MC-01', 'MONTACARGA_RACK') returning id`,
)

// ---------------------------------------------------------------------------------------
// Sin turno no hay alcance
// ---------------------------------------------------------------------------------------

await como(aPie)
const sinTurno = await one(`select alcance_de($1) as alcance, flujo_de($1) as flujo`, [aPie])
check(sinTurno.alcance === 0, 'sin turno abierto nadie alcanza mas que el piso')
check(sinTurno.flujo === 'BOTH', 'sin turno abierto le toca lo de los dos lados')

await como(conEquipo)
const sinDecirCual = await fails(`select iniciar_turno()`)
check(
  sinDecirCual?.includes('Dime con qué montacargas vas'),
  'un montacarguista no entra a trabajo sin decir si va de piso o de rack',
)

await one(`select iniciar_turno('MONTACARGA_RACK', 'BOTH')`)
const conMaquina = await one(`select alcance_de($1) as alcance`, [conEquipo])
check(conMaquina.alcance === 6, 'con el montacargas de rack alcanza el nivel 6')
const desdeDonde = await one(`select nivel_minimo_de($1) as min`, [conEquipo])
check(desdeDonde.min === 1, 'y empieza en el 1: el de rack no baja al piso')

const tomado = await fails(`select iniciar_turno('MONTACARGA_RACK', 'BOTH')`)
check(tomado === null, 'volver a entrar cierra el turno anterior y sigue')

// La flota es el recurso escaso y no se reparte desde el sistema: lo que el sistema necesita
// saber es el alcance. Dos personas pueden declararse del mismo tipo a la vez, que es lo que
// permite que un montacarguista de rack se declare de piso cuando se acumula el trabajo de
// piso.
await como(aPie)
const mismoTipo = await fails(`select iniciar_turno('MONTACARGA_RACK', 'BOTH')`)
check(mismoTipo === null, 'dos personas pueden declarar el mismo tipo de equipo a la vez')
check(
  (await one(`select alcance_de($1) as a`, [aPie])).a === 6,
  'y las dos alcanzan el rack',
)

const inventado = await fails(`select iniciar_turno('MC-01', 'BOTH')`)
check(inventado?.includes('no existe'), 'pero el tipo tiene que existir: no es la matricula')

await one(`select cerrar_turno()`)

// ---------------------------------------------------------------------------------------
// Las tareas se reparten por alcance y por flujo
// ---------------------------------------------------------------------------------------

const { id: producto } = await one(
  `insert into product (sku, name, base_uom) values ('T-1', 'Producto', 'ST') returning id`,
)
const { id: caja } = await one(
  `insert into packaging_level (product_id, code, qty_base_units) values ($1, 'CASE', 24)
   returning id`,
  [producto],
)
const { id: anden } = await one(`select location_id as id from anden_de_recibo order by anden limit 1`)

// Fuera el piso del almacen: asi la sugerencia cae en rack y la tarea pide alcance.
// Mandarlo a picking ya no lo saca —la cara es la boca del carril y lo de atras se queda en
// almacen—, asi que se saca declarando que ahi no se guarda producto.
await como(jefe)
for (const bloque of ['F1-', 'F2-', 'F3-', 'F4-', 'F5-', 'F6-', 'F7-']) {
  await one(`select reasignar_uso_por_codigo($1, 'CORRUGADO')`, [bloque])
}

await como(aPie)
const rec = await one(`select * from receive_pallet('PAL-T1', $1, $2, 24::numeric, $3, null, null, 't-1')`, [
  producto,
  caja,
  anden,
])
const tarea = await one(`select min_level, flow from task where id = $1`, [rec.task_id])
check(tarea.min_level >= 1, `la tarea nace sabiendo a que nivel hay que subir (${tarea.min_level})`)
check(tarea.flow === 'INBOUND', 'la tarea de guardado es del lado del ingreso')

await one(`select iniciar_turno()`)
const aPieNoAlcanza = await one(`select * from claim_next_task(array['PUTAWAY']::task_type[])`)
check(
  aPieNoAlcanza?.id === undefined || aPieNoAlcanza?.id === null,
  'al que anda a pie no le toca una tarea de rack',
)

const cola = await one(`select al_alcance, de_mi_flujo from task_queue where id = $1`, [rec.task_id])
check(cola?.al_alcance === false, 'la cola explica por que no le toca: no la alcanza')

// Quien tiene el montacargas de rack si puede.
await como(conEquipo)
const mia = await one(`select * from claim_next_task(array['PUTAWAY']::task_type[])`)
check(mia?.id === rec.task_id, 'con el montacargas de rack la tarea si le toca')

// Pero el piso no, aunque llegue de sobra. El filtro era solo el techo —«si el de rack llega
// al piso, mandale piso tambien»—, asi que al montacarguista de rack le caian todas las
// tareas de piso ademas de las suyas, y la regla de la bodega es la contraria: son tareas
// distintas. La misma tarea, bajada al piso, deja de ser suya.
await db.query(
  `update task set status = 'READY', assigned_to = null, assigned_at = null, min_level = 0
   where id = $1`,
  [rec.task_id],
)
const bajada = await one(
  `select al_alcance, de_mi_equipo from task_queue where id = $1`,
  [rec.task_id],
)
check(
  bajada?.al_alcance === true && bajada?.de_mi_equipo === false,
  'la cola dice que el de rack llega al piso, pero que el piso no es trabajo suyo',
)
const nadaDePiso = await one(`select * from claim_next_task(array['PUTAWAY']::task_type[])`)
check(
  nadaDePiso?.id === undefined || nadaDePiso?.id === null,
  'y no le cae: con el montacargas de rack no se guarda en el piso',
)

// Contar es la excepcion, y a proposito: no es tarea de maquina, es de los ojos.
await db.query(`update task set type = 'COUNT' where id = $1`, [rec.task_id])
check(
  (await one(`select de_mi_equipo from task_queue where id = $1`, [rec.task_id]))
    .de_mi_equipo === true,
  'un conteo en el piso si le toca: para contar basta con llegar',
)
await db.query(`update task set type = 'PUTAWAY', min_level = 1 where id = $1`, [rec.task_id])

// Un turno de despacho no agarra tareas de ingreso.
await one(`select cerrar_turno()`)
await one(`select iniciar_turno('MONTACARGA_RACK', 'OUTBOUND')`)
await db.query(
  `update task set status = 'READY', assigned_to = null, assigned_at = null, started_at = null
   where id = $1`,
  [rec.task_id],
)
const deOtroLado = await one(`select * from claim_next_task(array['PUTAWAY']::task_type[])`)
check(
  deOtroLado?.id === undefined || deOtroLado?.id === null,
  'en turno de despacho no le caen las tareas de ingreso',
)
const porFlujo = await one(`select de_mi_flujo from task_queue where id = $1`, [rec.task_id])
check(porFlujo?.de_mi_flujo === false, 'la cola tambien explica el flujo')

const cerradas = await one(`select cerrar_turno() as n`)
check(cerradas.n === 1, 'cerrar turno cierra el que estaba abierto')


// --- disponible o no, sin cerrar el dia -------------------------------------------------

await como(conEquipo)
await one(`select cerrar_turno()`)
await one(`select iniciar_turno('MONTACARGA_RACK', 'BOTH')`)
await db.query(
  `update task set status = 'READY', assigned_to = null, assigned_at = null, started_at = null
   where id = $1`,
  [rec.task_id],
)

const pausa = await one(`select * from pausar_turno('Me hablaron de la oficina')`)
check(pausa.paused_at !== null, 'marcarse no disponible no cierra el turno')
check(pausa.pause_note === 'Me hablaron de la oficina', 'y queda por que')

const enPausa = await fails(`select * from claim_next_task(array['PUTAWAY']::task_type[])`)
check(enPausa?.includes('no disponible'), 'a quien no esta disponible no le caen tareas')

const dosVeces = await fails(`select pausar_turno()`)
check(dosVeces !== null, 'no se pausa dos veces')

const comoEstoy = await one(`select paused_at, equipo from mi_trabajo where profile_id = $1`, [
  conEquipo,
])
check(
  comoEstoy.equipo === 'MONTACARGA_RACK',
  'y no se pierde el equipo declarado, que era el punto',
)

const vuelve = await one(`select * from reanudar_turno()`)
check(vuelve.paused_at === null, 'reanudar lo devuelve a la cola')

const otraVez = await one(`select * from claim_next_task(array['PUTAWAY']::task_type[])`)
check(otraVez?.id === rec.task_id, 'y la tarea le vuelve a tocar')

const nadaQueReanudar = await fails(`select reanudar_turno()`)
check(nadaQueReanudar !== null, 'reanudar sin estar pausado no hace nada callado')

const quienHay = await db.query(`select * from disponibles where id = $1`, [conEquipo])
check(quienHay.rows[0]?.disponible === true, 'el jefe puede ver quien esta en la bodega')

// --- varios roles por persona, y el rol con el que se trabaja (0053) ---------------------

/**
 * Dos casos distintos que el modelo de un rol por persona no aguantaba: el auxiliar que cubre
 * de chequeador mientras el otro esta de vacaciones, y el supervisor que baja a ayudar cuando
 * se acumula el trabajo. El primero necesita que el jefe le conceda el rol; el segundo, no.
 */

await como(aPie)
const noConcedido = await fails(`select trabajar_como('chequeador')`)
check(
  noConcedido?.includes('que te lo conceda'),
  'un auxiliar no se pone a trabajar de chequeador por su cuenta',
)

await como(jefe)
const concedido = await one(`select * from conceder_roles($1, array['chequeador']::user_role[])`, [aPie])
check(
  concedido.roles_extra.includes('chequeador'),
  'el jefe le concede el rol para cubrir las vacaciones del chequeador',
)
check(concedido.role === 'auxiliar', 'y no le toca el rango: sigue siendo auxiliar')

await como(aPie)
const ahoraSi = await one(`select has_role('chequeador') as si`)
check(ahoraSi.si === true, 'con el rol concedido pasa por chequeador')
const yLoSuyo = await one(`select has_role('auxiliar') as si`)
check(yLoSuyo.si === true, 'y sigue pasando por auxiliar: cubrir no le quita lo suyo')

await one(`select iniciar_turno(null, 'BOTH', 'chequeador')`)
const cubriendo = await one(`select rol_trabajo from mi_trabajo where profile_id = $1`, [aPie])
check(cubriendo.rol_trabajo === 'chequeador', 'entra a trabajar como chequeador')
check(
  (await one(`select role from profile where id = $1`, [aPie])).role === 'auxiliar',
  'y en la ficha sigue siendo auxiliar, que es lo que evita devolverle el rol a mano',
)

const noPuedeMontacargas = await fails(`select trabajar_como('montacargista')`)
check(
  noPuedeMontacargas?.includes('que te lo conceda'),
  'lo concedido es lo concedido: no se extiende a lo demas',
)

// --- de montacarguista no se trabaja «en general»: o de piso o de rack (0107) ------------
//
// Es el caso que manda el dueno de la bodega: si no llego el de rack, el supervisor le cambia
// de puesto a alguien y le da el montacargas especial. Eso pide dos cosas que no existian:
// que al escoger el rol se diga la maquina, y que la maquina se pueda cambiar sin salir del
// turno, porque salir y volver a entrar suelta el anden y el rol con el que andaba.

await como(jefe)
await one(
  `select * from conceder_roles($1, array['chequeador', 'montacargista']::user_role[])`,
  [aPie],
)

await como(aPie)
const aCual = await fails(`select trabajar_como('montacargista')`)
check(
  aCual?.includes('Dime con qué montacargas vas'),
  'cambiarse a montacarguista sin decir cual no entra: son tareas distintas',
)

await one(`select trabajar_como('montacargista', 'MONTACARGA_RACK')`)
check(
  (await one(`select rol_trabajo from mi_trabajo where profile_id = $1`, [aPie]))
    .rol_trabajo === 'montacargista',
  'con la maquina si se cambia, en un solo paso',
)
const franjaRack = await one(`select nivel_minimo_de($1) as min, alcance_de($1) as max`, [aPie])
check(
  franjaRack.min === 1 && franjaRack.max === 6,
  `y el de rack trabaja del 1 al 6, no desde el piso (${franjaRack.min}-${franjaRack.max})`,
)

await one(`select cambiar_equipo('MONTACARGA_PISO')`)
const franjaPiso = await one(`select nivel_minimo_de($1) as min, alcance_de($1) as max`, [aPie])
check(
  franjaPiso.min === 0 && franjaPiso.max === 0,
  'el jefe le cambia la maquina sin sacarlo del turno, y la franja se mueve con ella',
)
check(
  (await one(
    `select count(*)::int as n from shift_assignment
      where profile_id = $1 and ended_at is null`,
    [aPie],
  )).n === 1,
  'sin abrir otro turno: es el mismo, con su anden y su rol',
)

const yaAnda = await fails(`select cambiar_equipo('MONTACARGA_PISO')`)
check(yaAnda?.includes('Ya andas con eso'), 'cambiar a la maquina que ya trae no hace nada')

const sinNinguna = await fails(`select cambiar_equipo()`)
check(
  sinNinguna?.includes('montacarguista'),
  'y de montacarguista no se queda sin maquina: para ir a pie se cambia el rol',
)

await one(`select trabajar_como('chequeador')`)
check(
  (await one(
    `select equipment_type_code as equipo from shift_assignment
      where profile_id = $1 and ended_at is null`,
    [aPie],
  )).equipo === null,
  'quien deja de ser montacarguista entrega la maquina, o seguiria con el filtro puesto',
)

// El supervisor no necesita que nadie le conceda nada, y no pierde sus permisos al bajar.
await como(jefe)
const sinEntrar = await fails(`select trabajar_como('auxiliar')`)
check(sinEntrar?.includes('Primero entra a trabajar'), 'para cambiarse de rol hay que estar en turno')

await one(`select iniciar_turno()`)

// Al jefe no le caen tareas solo: por eso existe cambiarse de rol. Con el turno abierto y su
// rango puesto, la cola no le da nada.
const sinBajar = await fails(`select claim_next_task()`)
check(
  sinBajar?.includes('Con tu rango no te caen tareas solas'),
  'con su rango puesto, al jefe no le cae ninguna tarea sola',
)

await one(`select trabajar_como('auxiliar')`)
const bajo = await one(`select rol_trabajo from mi_trabajo where profile_id = $1`, [jefe])
check(bajo.rol_trabajo === 'auxiliar', 'el supervisor baja a ayudar como auxiliar')
check(
  (await one(`select has_role('supervisor') as si`)).si === true,
  'y no pierde los permisos de supervisor, que era la condicion',
)
check(
  (await one(`select role from profile where id = $1`, [jefe])).role === 'supervisor',
  'porque su rango no se movio',
)
check(
  (await one(`select manda_sobre_personal() as si`)).si === true,
  'asi que todavia manda sobre el personal mientras ayuda',
)

const yaEsta = await fails(`select trabajar_como('auxiliar')`)
check(yaEsta?.includes('Ya estás trabajando'), 'cambiarse al rol que ya tiene no hace nada')

const aMirar = await fails(`select trabajar_como('solo_lectura')`)
check(aMirar !== null, 'nadie se pone a trabajar de solo lectura: eso no es un trabajo')

// Nadie deja tareas a medias: con algo empezado no se cambia de rol.
await db.query(
  `update task set status = 'IN_PROGRESS', assigned_to = $1 where id = $2`,
  [jefe, rec.task_id],
)
const aMedias = await fails(`select trabajar_como('chequeador')`)
check(
  aMedias?.includes('empezado'),
  'con un pallet a medio camino no se cambia de rol',
)

// El encierro de verdad, caminado en produccion el 14/11 con la cuenta del jefe de bodega:
// empezo un guardado trabajando de montacarguista, se salio de trabajo y volvio a entrar. Al
// volver, `iniciar_turno` no escribe rol, asi que el rol del turno es otra vez su rango, y las
// dos puertas se cierran a la vez: la cola le dice «con tu rango no te caen tareas solas» y el
// cambio de rol le dice «termina primero lo que tienes empezado». Sin salida y con un pallet
// detenido en el anden. Lo que trae en la mano se le entrega siempre, antes de preguntarle de
// que trabaja hoy.
await one(`select cerrar_turno()`)
await one(`select iniciar_turno()`)
check(
  (await one(`select rol_trabajo from mi_trabajo where profile_id = $1`, [jefe])).rol_trabajo
    === 'supervisor',
  'al volver a entrar sin escoger rol, el rol del turno es su rango otra vez',
)
const enLaMano = await one(`select id, status from claim_next_task()`)
check(
  enLaMano.id === rec.task_id && enLaMano.status === 'IN_PROGRESS',
  'y con el rango puesto la cola le devuelve lo que trae empezado en vez de encerrarlo',
)
const siguePidiendo = await fails(`select claim_next_task(array['PICK']::task_type[])`)
check(
  siguePidiendo?.includes('Con tu rango no te caen tareas solas'),
  'pero tareas nuevas siguen sin caerle: el porton del rango no se toco',
)

await db.query(
  `update task set status = 'ASSIGNED', assigned_to = $1 where id = $2`,
  [jefe, rec.task_id],
)
await one(`select trabajar_como('chequeador')`)
const soltada = await one(`select status, assigned_to from task where id = $1`, [rec.task_id])
check(
  soltada.status === 'READY' && soltada.assigned_to === null,
  'y lo asignado sin empezar vuelve libre a la cola: ya no es trabajo suyo',
)

const esperando = await one(`select rol_trabajo, roles_extra from disponibles where id = $1`, [aPie])
check(
  esperando.rol_trabajo === 'chequeador',
  'el jefe ve con que rol anda cada quien, no solo cual es su rango',
)
check(esperando.roles_extra.includes('chequeador'), 'y que roles le tiene concedidos')

// El que baja a ayudar tiene que poder volver a lo suyo sin salir del turno, o la pantalla lo
// deja encerrado: los tres roles de bodega no incluyen su rango.
await one(`select trabajar_como('supervisor')`)
const devuelta = await one(`select rol_trabajo from mi_trabajo where profile_id = $1`, [jefe])
check(devuelta.rol_trabajo === 'supervisor', 'y vuelve a lo suyo sin salir del turno')
check(
  (await one(`select count(*)::int as n from shift_assignment where profile_id = $1 and ended_at is null`, [jefe])).n === 1,
  'sin abrir otro turno: es el mismo',
)

// --- el turno que nadie cerro se cierra solo -----------------------------------------------

// Lo que arregla: nadie cierra el turno al irse, y en la base real quedo uno de 89.9 horas.
// Mientras sigue abierto, lo que tenia asignado y no empezo es suyo y nadie mas lo puede
// tomar.

const { id: olvidadizo } = await one(
  `insert into auth.users (email) values ('olvida@ejemplo.test') returning id`,
)
await db.query(
  `update profile set is_active = true, approved_at = now(), role = 'montacargista'
    where id = '${olvidadizo}'`,
)

const { id: prod } = await one(
  `insert into product (sku, name, base_uom) values ('TRN-1', 'Jugo de turno', 'ST')
   returning id`,
)

// Entro anteayer a las seis de la manana, termino una tarea ocho horas despues y no volvio a
// dar senales. La hora va clavada y no colgada de `now()`: si el turno empezara a las nueve de
// la noche, su medianoche llegaria antes que la ultima senal y la cerraria ahi —que es lo
// correcto, pero ya no es lo que esta prueba mide—.
const entro = `((current_date - 2 + interval '6 hours') at time zone reloj_de_bodega())`
const { id: viejo } = await one(
  `insert into shift_assignment (profile_id, started_at) values ($1, ${entro}) returning id`,
  [olvidadizo],
)
await one(
  `insert into task (type, status, product_id, qty_base, assigned_to, created_at, assigned_at,
     started_at, completed_at)
   values ('PUTAWAY', 'DONE', $1, 10, $2, ${entro}, ${entro},
     ${entro} + interval '1 hour', ${entro} + interval '8 hours')`,
  [prod, olvidadizo],
)
const { id: colgada } = await one(
  `insert into task (type, status, product_id, qty_base, assigned_to, created_at, assigned_at)
   values ('PUTAWAY', 'ASSIGNED', $1, 10, $2, ${entro} + interval '2 hours',
     ${entro} + interval '2 hours') returning id`,
  [prod, olvidadizo],
)

check(
  (await one(`select cerrar_turnos_vencidos() as n`)).n === 1,
  'el turno que nadie cerro se cierra solo',
)
const cerrado = await one(
  `select auto_closed, round(extract(epoch from (ended_at - started_at)) / 3600) as horas
   from shift_assignment where id = $1`,
  [viejo],
)
check(
  Number(cerrado.horas) === 8,
  'y se cierra a la ultima senal de vida —la tarea que termino—, no a las 48 horas que llevaba',
)
check(cerrado.auto_closed === true, 'queda marcado, porque esa hora es un calculo y no un dato')
check(
  (await one(`select status, assigned_to from task where id = $1`, [colgada])).status === 'READY',
  'y lo que tenia asignado sin empezar vuelve a la cola de todos',
)

// Sin ninguna senal de vida no hay con que calcular: queda el tope de horas, que es la cota.
const { id: sinRastro } = await one(
  `insert into auth.users (email) values ('sinrastro@ejemplo.test') returning id`,
)
await db.query(
  `update profile set is_active = true, approved_at = now(), role = 'auxiliar'
    where id = '${sinRastro}'`,
)
// A las seis de la manana de anteayer, y clavado: colgado de `now()` esta prueba cambia de
// resultado segun la hora a la que se corra, porque si el turno empieza de noche su medianoche
// llega antes que el tope de 12 horas y entonces lo que manda es la medianoche.
const { id: sinTareas } = await one(
  `insert into shift_assignment (profile_id, started_at)
   values ($1, ((current_date - 2 + interval '6 hours') at time zone reloj_de_bodega()))
   returning id`,
  [sinRastro],
)
await one(`select cerrar_turnos_vencidos()`)
check(
  Number(
    (
      await one(
        `select round(extract(epoch from (ended_at - started_at)) / 3600) as horas
         from shift_assignment where id = $1`,
        [sinTareas],
      )
    ).horas,
  ) === 12,
  'y al que no dejo rastro se le cuenta el tope del sitio, no las 30 horas que estuvo abierto',
)

// Las dos guardas del tope —el que sigue trabajando y el que anda con algo en la mano—
//
// Para probarlo hace falta un turno que haya pasado el tope **pero no la medianoche de su
// dia**, y con un tope de 12 horas esa ventana depende de la hora a la que se corra esto. Asi
// que a la bodega se le pone un reloj donde ahora mismo es mediodia y un tope de una hora: la
// medianoche queda a doce horas y el tope, pasado. Se devuelven los dos despues.
await db.query(
  `update task set status = 'IN_PROGRESS', assigned_to = $2, assigned_at = now(),
     started_at = now() where id = $1`,
  [colgada, olvidadizo],
)
await db.query(
  `update site set max_flow = max_flow, max_shift_hours = 1, time_zone = (
     select case when o <= 0 then 'Etc/GMT+' || (-o)::text else 'Etc/GMT-' || o::text end
     from (select (12 - extract(hour from now() at time zone 'UTC'))::int as o) s
   )`.replace('max_flow = max_flow, ', ''),
)
await db.query(
  `update shift_assignment
     set ended_at = null, auto_closed = false, started_at = now() - interval '2 hours'
   where id = $1`,
  [viejo],
)
await one(`select cerrar_turnos_vencidos()`)
check(
  (await one(`select ended_at is null as abierto from shift_assignment where id = $1`, [viejo]))
    .abierto === true,
  'con una tarea en curso no se le cierra el turno a nadie',
)
// Y al que sigue trabajando de mas tampoco, con el mismo reloj puesto.
const { id: dePlanta } = await one(
  `insert into auth.users (email) values ('deplanta@ejemplo.test') returning id`,
)
await db.query(
  `update profile set is_active = true, approved_at = now(), role = 'chequeador'
    where id = '${dePlanta}'`,
)
const { id: dobleTurno } = await one(
  `insert into shift_assignment (profile_id, started_at)
   values ($1, now() - interval '2 hours') returning id`,
  [dePlanta],
)
await one(
  `insert into task (type, status, product_id, qty_base, assigned_to, created_at, assigned_at,
     started_at, completed_at)
   values ('PUTAWAY', 'DONE', $1, 10, $2, now() - interval '2 hours',
     now() - interval '2 hours', now() - interval '2 hours', now() - interval '10 minutes')`,
  [prod, dePlanta],
)
await one(`select cerrar_turnos_vencidos()`)
check(
  (await one(`select ended_at is null as abierto from shift_assignment where id = $1`, [dobleTurno]))
    .abierto === true,
  'al que sigue trabajando de mas no se le corta el turno',
)

await db.query(
  `update site set max_shift_hours = 12, time_zone = 'America/Tegucigalpa'`,
)

// El cierre a mano tambien suelta lo no empezado: faltaba desde la 0025.
await db.query(`update task set status = 'ASSIGNED' where id = $1`, [colgada])
await como(olvidadizo)
check((await one(`select cerrar_turno() as n`)).n === 1, 'el cierre a mano cierra su turno')
check(
  (await one(`select status from task where id = $1`, [colgada])).status === 'READY',
  'y suelta lo asignado sin empezar, que ya no es trabajo de quien se fue',
)

// --- la ultima senal de vida no se sale de su turno ----------------------------------------

// Lo que esto fija: la primera version buscaba la ultima tarea de la persona sin tope por
// arriba, asi que un turno que quedo abierto el lunes se estiraba hasta la tarea que ella hizo
// el viernes, en otro turno. Medido contra la base real: el turno de 89.9 horas se arreglo
// a 92.6, peor de como estaba.

const { id: dosTurnos } = await one(
  `insert into auth.users (email) values ('dosturnos@ejemplo.test') returning id`,
)
await db.query(
  `update profile set is_active = true, approved_at = now(), role = 'auxiliar'
    where id = '${dosTurnos}'`,
)
const { id: lunes } = await one(
  `insert into shift_assignment (profile_id, started_at, ended_at)
   values ($1, now() - interval '4 days', now() - interval '3 days') returning id`,
  [dosTurnos],
)
await one(
  `insert into task (type, status, product_id, qty_base, assigned_to, created_at, assigned_at,
     started_at, completed_at)
   values ('PUTAWAY', 'DONE', $1, 10, $2, now() - interval '4 days',
     now() - interval '4 days', now() - interval '4 days',
     now() - interval '4 days' + interval '6 hours')`,
  [prod, dosTurnos],
)
await one(
  `insert into shift_assignment (profile_id, started_at)
   values ($1, now() - interval '2 hours')`,
  [dosTurnos],
)
await one(
  `insert into task (type, status, product_id, qty_base, assigned_to, created_at, assigned_at,
     started_at, completed_at)
   values ('PUTAWAY', 'DONE', $1, 10, $2, now() - interval '2 hours',
     now() - interval '2 hours', now() - interval '2 hours', now() - interval '1 hour')`,
  [prod, dosTurnos],
)

const senal = await one(
  `select round(extract(epoch from (ultima_senal_de($1) - started_at)) / 3600) as horas
   from shift_assignment where id = $1`,
  [lunes],
)
check(
  Number(senal.horas) === 6,
  'la ultima senal de vida de un turno es la de ese turno, no la de uno posterior',
)

// --- la medianoche cierra todo -------------------------------------------------------------

// Lo pidio Jose: «por si no cierran jornada, pon que a todos se les cierra a las 12 de la
// noche». El tope de horas solo alcanza a quien entro temprano; el que entra a las dos de la
// tarde no lo pasa hasta las dos de la madrugada.

const { id: deTarde } = await one(
  `insert into auth.users (email) values ('detarde@ejemplo.test') returning id`,
)
await db.query(
  `update profile set is_active = true, approved_at = now(), role = 'auxiliar'
    where id = '${deTarde}'`,
)

// Entro ayer a media tarde —hora de la bodega— y sigue abierto. No ha pasado el tope de 12
// horas contado desde que entro... pero si paso la medianoche de su dia.
// A las tres de la tarde de **anteayer**: su medianoche llega nueve horas despues y el tope a
// las doce, asi que manda la medianoche, y las dos ya pasaron a cualquier hora del dia. Con
// `current_date - 1` esto solo valia en la media hora siguiente a la medianoche de la bodega.
const { id: ayer } = await one(
  `insert into shift_assignment (profile_id, started_at)
   values ($1, ((current_date - 2 + interval '15 hours') at time zone reloj_de_bodega()))
   returning id`,
  [deTarde],
)
// Y anda con algo en la mano, que al tope si lo frena pero a la medianoche no.
await one(
  `insert into task (type, status, product_id, qty_base, assigned_to, created_at, assigned_at,
     started_at)
   values ('PUTAWAY', 'IN_PROGRESS', $1, 10, $2, now() - interval '20 hours',
     now() - interval '20 hours', now() - interval '20 hours')`,
  [prod, deTarde],
)

await one(`select cerrar_turnos_vencidos()`)
const cortado = await one(
  `select auto_closed, ended_at = medianoche_de_su_dia(started_at) as a_medianoche
   from shift_assignment where id = $1`,
  [ayer],
)
check(
  cortado.auto_closed === true && cortado.a_medianoche === true,
  'la medianoche cierra el turno aunque la persona ande con una tarea en la mano',
)

// Y al que entro hoy no lo toca: su medianoche no ha llegado.
const { id: deHoy } = await one(
  `insert into auth.users (email) values ('dehoy@ejemplo.test') returning id`,
)
await db.query(
  `update profile set is_active = true, approved_at = now(), role = 'auxiliar'
    where id = '${deHoy}'`,
)
const { id: hoyAbierto } = await one(
  `insert into shift_assignment (profile_id, started_at) values ($1, now() - interval '5 minutes')
   returning id`,
  [deHoy],
)
await one(`select cerrar_turnos_vencidos()`)
check(
  (await one(`select ended_at is null as abierto from shift_assignment where id = $1`, [hoyAbierto]))
    .abierto === true,
  'y al que entro hoy no se le toca el turno: su medianoche no ha llegado',
)

// ---------------------------------------------------------------------------------------
// Al que no se mueve del anden no le caen viajes (0079)
// ---------------------------------------------------------------------------------------

// El chequeador ve bajar el producto, lo revisa y dice a donde va; el viaje le cae a otro. El
// sistema le estaba dando tareas de guardar y de surtir porque el reparto mira el rango y el
// alcance, y el rol del turno no lo volvia a mirar nadie.
const { id: revisor } = await one(
  `insert into auth.users (email) values ('chequeador@ejemplo.test') returning id`,
)
await db.query(
  `update profile set is_active = true, approved_at = now(), role = 'chequeador'
     where id = '${revisor}'`,
)
await como(revisor)
await one(`select iniciar_turno(null, 'BOTH')`)

const suyas = await one(
  `select cardinality(tareas_de('chequeador')) as al_chequeador,
          'PUTAWAY' = any(tareas_de('auxiliar')) as aux_guarda,
          'COUNT' = any(tareas_de('chequeador')) as cheq_cuenta,
          'PICK' = any(tareas_de('montacargista')) as mc_surte`,
)
check(
  Number(suyas.al_chequeador) === 1 && suyas.cheq_cuenta === true,
  'de chequeador le cae el conteo y nada mas: lo volvio a pedir asi el 3/12',
)
check(suyas.aux_guarda === true, 'al auxiliar le sigue cayendo todo')
check(suyas.mc_surte === true, 'y al montacarguista tambien')

const { id: porGuardar } = await one(
  `insert into task (type, status, product_id, qty_base, priority, min_level, flow)
   values ('PUTAWAY', 'READY', $1, 240, 900, 0, 'INBOUND') returning id`,
  [producto],
)

const noLeToca = await fails(`select * from claim_next_task(array['PUTAWAY']::task_type[])`)
check(
  noLeToca?.includes('tu trabajo es el anden') || noLeToca?.includes('tu trabajo es el andén'),
  'al chequeador no se le da la tarea de guardar, y se le dice por que',
)
check(
  (await one(`select status, assigned_to from task where id = $1`, [porGuardar])).assigned_to === null,
  'y la tarea queda libre para el que si la puede hacer',
)

const niSurtir = await fails(`select * from claim_next_task(array['PICK']::task_type[])`)
check(niSurtir !== null, 'tampoco la de surtir: el lee el tabulado y espera en el anden')

// El conteo si: es lo unico que hace fuera del anden, y es lo que puede hacer entre camion y
// camion. Lo pidio el 3/12 nombrando a los tres oficios.
const { id: porContar } = await one(
  `insert into task (type, status, product_id, qty_base, priority, min_level, from_location_id)
   values ('COUNT', 'READY', $1, 1, 900, 0, (select id from location where code = 'F2-001-01'))
   returning id`,
  [producto],
)
const siContar = await one(`select * from claim_next_task(array['COUNT']::task_type[])`)
check(
  siContar.id === porContar,
  'el conteo si le cae: es lo unico que hace fuera del anden',
)
await db.query(
  `update task set status = 'READY', assigned_to = null, assigned_at = null where id = $1`,
  [porContar],
)

// Pedir sin decir de que tipo le trae el conteo y nada mas: el viaje de otro no.
const aCiegas = await one(`select * from claim_next_task()`)
check(
  aCiegas.type === 'COUNT',
  'y pidiendo trabajo a secas le cae el conteo, no el viaje de otro',
)
await db.query(
  `update task set status = 'READY', assigned_to = null, assigned_at = null where id = $1`,
  [porContar],
)

// Y el chequeador de rango que hoy baja a ayudar de auxiliar guarda pallets como todos: lo que
// decide es el rol del turno, no el puesto. Si esto se colgara del permiso, se rompe.
await como(jefe)
await one(`select * from conceder_roles($1, array['auxiliar']::user_role[])`, [revisor])
await como(revisor)
await one(`select trabajar_como('auxiliar')`)
const bajoAAyudar = await one(`select * from claim_next_task(array['PUTAWAY']::task_type[])`)
check(
  bajoAAyudar.id === porGuardar,
  'pero si baja a ayudar de auxiliar, el mismo pallet si le cae',
)

// -----------------------------------------------------------------------------------------
// El anden lo escoge quien esta parado en el (0120)
// -----------------------------------------------------------------------------------------
//
// Antes solo lo cambiaba el jefe, y con una tareaAnden empezada dejaba pasar el cambio: la persona
// seguia fisicamente en el anden viejo y el sistema decia que estaba en otro. Ahora se mueve
// quien se mueve, y con algo en curso no se mueve nadie.

const andenes = await db.query(
  `select code from dock_door where is_active order by code limit 3`,
)
const [unAnden, otroAnden] = andenes.rows.map((r) => r.code)

await como(aPie)
await one(`select iniciar_turno()`)

const sinAnden = await one(
  `select dock_door_id from shift_assignment where profile_id = $1 and ended_at is null`,
  [aPie],
)
check(sinAnden.dock_door_id === null, 'quien entra a trabajo sin anden queda en toda la bodega')

const puesto = await one(`select * from cambiar_anden($1)`, [unAnden])
check(puesto.anden === unAnden, 'y se pone en un anden el mismo, sin pedirselo al jefe')
check(puesto.liberadas === 0, 'sin nada que soltar, suelta cero')

const mismo = await fails(`select * from cambiar_anden($1)`, [unAnden])
check(mismo?.includes('Ya andas ahi') || mismo?.includes('Ya andas ah'), 'y no se cambia al que ya tiene')

const andenInventado = await fails(`select * from cambiar_anden('AND-99')`)
check(andenInventado?.includes('ningun anden activo') || andenInventado?.includes('ningún andén activo'),
  'un anden que no existe se rechaza')

const apagado = await one(`select code from dock_door where not is_active limit 1`)
const inhabilitado = await fails(`select * from cambiar_anden($1)`, [apagado.code])
check(
  inhabilitado?.includes('activo'),
  'y un anden inhabilitado tampoco: no se puede estar donde no se trabaja',
)

// Lo asignado y sin empezar es del anden, no de la persona: al moverse, vuelve a la cola.
const { id: prodDock } = await one(
  `insert into product (sku, name, base_uom) values ('T-ANDEN-1', 'Para el anden', 'ST')
   returning id`,
)
const { id: cajaAnden } = await one(
  `insert into packaging_level (product_id, code, qty_base_units) values ($1, 'CASE', 12)
   returning id`,
  [prodDock],
)
const { id: posAnden } = await one(`select id from location where code = $1`, [
  'STG-' + unAnden,
])
const { id: destino } = await one(
  `select l.id from location l
   join location_area la on la.location_id = l.id and la.valid_to is null
   join area a on a.id = la.area_id and a.code = 'ALMACEN'
   where l.status = 'available' and l.reserved_by_task_id is null
     and not exists (select 1 from stock s where s.location_id = l.id and s.qty_base > 0)
   limit 1`,
)
const { id: tareaAnden } = await one(
  `insert into task (type, product_id, qty_base, packaging_level_id, from_location_id,
     to_location_id, priority, min_level, flow, status, assigned_to, assigned_at)
   values ('PUTAWAY', $1, 120, $2, $3, $4, 100, 0, 'INBOUND', 'ASSIGNED', $5, now())
   returning id`,
  [prodDock, cajaAnden, posAnden, destino, aPie],
)

const conSuelta = await one(`select * from cambiar_anden($1)`, [otroAnden])
check(conSuelta.anden === otroAnden, 'cambiarse de anden con una tarea asignada si se puede')
check(conSuelta.liberadas === 1, 'y la suelta: dice cuantas devolvio a la cola')

const devueltaDock = await one(
  `select status::text as estado, assigned_to from task where id = $1`,
  [tareaAnden],
)
check(
  devueltaDock.estado === 'READY' && devueltaDock.assigned_to === null,
  'la tarea vuelve libre a la cola del anden que deja, no se va con la persona',
)

// Y la cola lo dice, que es lo que le faltaba a la pantalla para explicar por que no le cae
// nada: sin esto, «no en tu anden» era lo que se contestaba cuando no quedaba otra cosa que
// decir, y acababa saliendo tambien cuando el motivo era otro.
const fuera = await one(`select en_mi_anden from task_queue where id = $1`, [tareaAnden])
check(fuera.en_mi_anden === false, 'la cola dice que esa tarea es de un anden que no es el suyo')

await one(`select * from cambiar_anden($1)`, [unAnden])
const dentro = await one(`select en_mi_anden from task_queue where id = $1`, [tareaAnden])
check(dentro.en_mi_anden === true, 'y que si lo es en cuanto se para en el')

// Contar no es de ningun anden: no se mueve nada entre el anden y el almacen.
await db.query(`update task set type = 'COUNT' where id = $1`, [tareaAnden])
await one(`select * from cambiar_anden($1)`, [otroAnden])
const contar = await one(`select en_mi_anden from task_queue where id = $1`, [tareaAnden])
check(contar.en_mi_anden === true, 'un conteo le toca este donde este parado')
await db.query(`update task set type = 'PUTAWAY' where id = $1`, [tareaAnden])

// Y al que no esta parado en ningun anden le vale toda la bodega.
const { id: enNinguno } = await one(
  `insert into auth.users (email) values ('suelto@ejemplo.test') returning id`,
)
const todaLaBodega = await one(
  `select es_del_anden_de($1, 'PUTAWAY', $2, $3) as si`,
  [enNinguno, posAnden, destino],
)
check(todaLaBodega.si === true, 'y al que no esta parado en ninguno le vale cualquiera')

// Y la guarda que faltaba: con algo empezado no se mueve nadie, ni el mismo ni el jefe.
await db.query(
  `update task set status = 'IN_PROGRESS', assigned_to = $1, assigned_at = now(),
     started_at = now() where id = $2`,
  [aPie, tareaAnden],
)

const aMediasDock = await fails(`select * from cambiar_anden($1)`, [unAnden])
check(
  aMediasDock?.includes('empezado'),
  'con una tarea empezada no se cambia de anden el mismo',
)

await como(jefe)
await one(`select iniciar_turno()`)
const niElJefe = await fails(`select * from asignar_anden($1, $2)`, [aPie, unAnden])
check(
  niElJefe?.includes('medio camino'),
  'ni el jefe lo mueve: esta fisicamente en el anden viejo con el pallet',
)

const dondeQuedo = await one(
  `select d.code from shift_assignment sa join dock_door d on d.id = sa.dock_door_id
   where sa.profile_id = $1 and sa.ended_at is null`,
  [aPie],
)
check(dondeQuedo.code === otroAnden, 'y el anden se queda como estaba: el cambio no paso')

// Terminada la tareaAnden, el cambio vuelve a estar permitido.
await db.query(`update task set status = 'DONE', completed_at = now() where id = $1`, [tareaAnden])
const yaSi = await one(`select * from asignar_anden($1, $2)`, [aPie, unAnden])
check(yaSi.anden === unAnden, 'en cuanto la termina, el jefe si lo puede mover')

// Y el auxiliar no reparte a los demas.
await como(aPie)
const ajeno = await fails(`select * from asignar_anden($1, $2)`, [jefe, otroAnden])
check(
  ajeno?.includes('jefe de bodega'),
  'repartir a los demas sigue siendo solo del jefe',
)

// La puerta de atras no existe: `parar_en_anden` no esta concedida, asi que nadie se salta el
// filtro de rango llamando directo al trabajo de abajo. Se comprueba el permiso y no la
// llamada, porque aqui todo corre como dueno de la base y el grant no muerde.
const conPermiso = await one(
  `select has_function_privilege('authenticated', 'parar_en_anden(uuid,text,boolean)', 'execute')
     as puede`,
)
check(
  conPermiso.puede === false,
  'y parar_en_anden no se concede: al cambio solo se entra por las dos puertas con filtro',
)

// -----------------------------------------------------------------------------------------
// La tarea empezada se puede devolver a la cola (0121)
// -----------------------------------------------------------------------------------------
//
// Desde la 0120 una tarea en curso ancla a la persona a su anden. Si no la puede terminar
// —el pallet no esta donde dice, o escaneo el que no era— quedaba atrapada ahi, porque nada
// pasaba un IN_PROGRESS de vuelta a READY. Devolver no es cancelar: la tarea sigue viva.

const { id: devDestino } = await one(
  `select l.id from location l
   join location_area la on la.location_id = l.id and la.valid_to is null
   join area a on a.id = la.area_id and a.code = 'ALMACEN'
   where l.status = 'available' and l.reserved_by_task_id is null
     and not exists (select 1 from stock s where s.location_id = l.id and s.qty_base > 0)
   limit 1`,
)
const { id: devTarea } = await one(
  `insert into task (type, product_id, qty_base, packaging_level_id, from_location_id,
     to_location_id, priority, min_level, flow, status, assigned_to, assigned_at, started_at)
   values ('PUTAWAY', $1, 60, $2, $3, $4, 100, 0, 'INBOUND', 'IN_PROGRESS', $5, now(), now())
   returning id`,
  [prodDock, cajaAnden, posAnden, devDestino, aPie],
)
await db.query(
  `update location set reserved_by_task_id = $1, reserved_until = now() + interval '2 hours'
   where id = $2`,
  [devTarea, devDestino],
)

// La suya si la puede devolver (migracion 0133); la de otro sigue siendo cosa del jefe.
await db.query(`update task set assigned_to = $1 where id = $2`, [jefe, devTarea])
await como(aPie)
const devAjena = await fails(`select devolver_tarea($1, 'el pallet no esta ahi')`, [devTarea])
check(devAjena?.includes('no es tuya'), 'devolver la tarea de otro sigue siendo del jefe')
await db.query(`update task set assigned_to = $1 where id = $2`, [aPie, devTarea])

await como(jefe)
const devSinRazon = await fails(`select devolver_tarea($1, '')`, [devTarea])
check(devSinRazon?.includes('Escribe por qué'), 'y no se devuelve sin decir por que')

const { id: devAsignada } = await one(
  `insert into task (type, product_id, qty_base, packaging_level_id, from_location_id,
     to_location_id, priority, min_level, flow, status, assigned_to, assigned_at)
   values ('PUTAWAY', $1, 60, $2, $3, $4, 100, 0, 'INBOUND', 'ASSIGNED', $5, now())
   returning id`,
  [prodDock, cajaAnden, posAnden, devDestino, aPie],
)
// Y el jefe tiene que verla para poder devolverla: `devolver_tarea` acepta las asignadas
// desde la 0133, pero la vista por donde el jefe llega a ellas se quedo mirando solo las
// empezadas, asi que la tomada y sin empezar no salia en ninguna pantalla (migracion 0140).
const sinEmpezarEnLaMano = await one(
  `select started_at, full_name from trabajo_empezado where task_id = $1`,
  [devAsignada],
)
check(
  sinEmpezarEnLaMano !== undefined && sinEmpezarEnLaMano.started_at === null,
  'el jefe ve la tomada y sin empezar, y se nota que no la ha empezado',
)
check(
  (await one(`select started_at from trabajo_empezado where task_id = $1`, [devTarea]))
    ?.started_at !== null,
  'y la empezada sigue saliendo con su hora',
)

// La asignada y sin empezar tambien se devuelve: el reabastecimiento se reparte antes de que
// nadie lo mire, asi que la que no se puede hacer esta justo en ese estado (migracion 0133).
await como(aPie)
await one(`select devolver_tarea($1, 'no hay nada en esa posicion')`, [devAsignada])
check(
  (await one(`select status::text as estado from task where id = $1`, [devAsignada])).estado ===
    'READY',
  'la asignada y sin empezar tambien vuelve a la cola, sin tener que salir de trabajo',
)
await como(jefe)

await one(`select devolver_tarea($1, 'el pallet no esta en esa posicion')`, [devTarea])

const devVuelta = await one(
  `select status::text as estado, assigned_to, assigned_at, started_at, to_location_id
   from task where id = $1`,
  [devTarea],
)
check(devVuelta.estado === 'READY', 'el jefe si la devuelve, y vuelve libre a la cola')
check(
  devVuelta.assigned_to === null && devVuelta.assigned_at === null,
  'sin dueno: se la lleva el siguiente que pida trabajo en ese anden',
)
check(devVuelta.started_at === null, 'y sin hora de inicio, porque la va a empezar otro')
check(
  devVuelta.to_location_id === devDestino,
  'no es una cancelacion: la tarea conserva su destino',
)

const devHueco = await one(
  `select reserved_by_task_id = $1 as sigue from location where id = $2`,
  [devTarea, devDestino],
)
check(devHueco.sigue === true, 'y el hueco sigue apartado para ella: nadie mas se lo lleva')

const devActa = await one(
  `select de_quien, por_quien, razon from tarea_devuelta where task_id = $1`,
  [devTarea],
)
check(devActa.de_quien === aPie, 'queda escrito a quien se le quito')
check(devActa.por_quien === jefe, 'y quien se la quito')
check(
  devActa.razon === 'el pallet no esta en esa posicion',
  'y por que, que es lo que explica una tarea que da dos vueltas',
)

// Y lo que motivo todo esto: con la tarea devuelta, la persona ya se puede mover.
await como(aPie)
const devMovida = await one(`select * from cambiar_anden($1)`, [otroAnden])
check(
  devMovida.anden === otroAnden,
  'y con eso deja de estar anclada: ya se puede cambiar de anden',
)

await como(jefe)
const devDosVeces = await fails(`select devolver_tarea($1, 'otra vez')`, [devTarea])
check(devDosVeces?.includes('ya no la trae nadie'), 'y una que ya volvio no se devuelve dos veces')

// -----------------------------------------------------------------------------------------
// A nadie se le devuelve la tarea que ya le quitaron (0123)
// -----------------------------------------------------------------------------------------
//
// La tarea devuelta volvia a la cola de su anden y la cola no sabia de donde venia: a quien la
// devolvio le caia otra vez. Y le caia por una razon que no cambia sola.

// Los dos en el mismo anden, para que la cola tenga a quien darsela. Se pone a mano y no con
// `asignar_anden` porque lo que se prueba aqui es a quien le da trabajo la cola, no el cambio
// de anden: con las funciones habria que saber en que anden quedo cada uno del paso anterior.
await como(jefe)
await one(`select iniciar_turno()`)
await db.query(
  `update shift_assignment
   set dock_door_id = (select id from dock_door where code = $2), paused_at = null
   where profile_id = $1 and ended_at is null`,
  [jefe, otroAnden],
)
await como(aPie)
await one(`select iniciar_turno()`)
await db.query(
  `update shift_assignment
   set dock_door_id = (select id from dock_door where code = $2), paused_at = null
   where profile_id = $1 and ended_at is null`,
  [aPie, otroAnden],
)

const { id: posOtro } = await one(`select id from location where code = $1`, [
  'STG-' + otroAnden,
])
const { id: vueltaDestino } = await one(
  `select l.id from location l
   join location_area la on la.location_id = l.id and la.valid_to is null
   join area a on a.id = la.area_id and a.code = 'ALMACEN'
   where l.status = 'available' and l.reserved_by_task_id is null
     and not exists (select 1 from stock s where s.location_id = l.id and s.qty_base > 0)
   limit 1`,
)
const { id: vueltaTarea } = await one(
  `insert into task (type, product_id, qty_base, packaging_level_id, from_location_id,
     to_location_id, priority, min_level, flow, status, assigned_to, assigned_at, started_at)
   values ('PUTAWAY', $1, 36, $2, $3, $4, 500, 0, 'INBOUND', 'IN_PROGRESS', $5, now(), now())
   returning id`,
  [prodDock, cajaAnden, posOtro, vueltaDestino, aPie],
)

await como(jefe)
await one(`select devolver_tarea($1, 'escaneo el pallet que no era')`, [vueltaTarea])

// Y una segunda tarea del mismo anden, con menos prioridad. Sin ella la comprobacion de abajo
// pasaria por la razon equivocada: la cola no devolveria nada y «no es la devuelta» seria
// cierto igual. Con ella se prueba lo que importa —que la devuelta se retiene y la cola sigue
// dando trabajo— en vez de sólo que no da la devuelta.
const { id: vueltaOtra } = await one(
  `insert into task (type, product_id, qty_base, packaging_level_id, from_location_id,
     to_location_id, priority, min_level, flow, status)
   values ('PUTAWAY', $1, 24, $2, $3, $4, 400, 0, 'INBOUND', 'READY')
   returning id`,
  [prodDock, cajaAnden, posOtro, vueltaDestino],
)

// Hay dos personas en ese anden, asi que al que la devolvio no le vuelve: le cae la otra.
await como(aPie)
const noLeVuelve = await one(`select * from claim_next_task(array['PUTAWAY']::task_type[])`)
check(
  noLeVuelve.id === vueltaOtra,
  'al que le quitaron la tarea no se le vuelve a dar mientras haya otro: le cae la siguiente',
)

// Y esa segunda se cierra aqui: si se queda en las manos de `aPie`, la cola se la devolveria
// antes que nada en todas las comprobaciones de abajo —lo que trae en la mano va primero— y
// ninguna probaria lo que dice probar.
await db.query(`update task set status = 'DONE', completed_at = now() where id = $1`, [
  vueltaOtra,
])

// Y al otro si: la tarea sigue viva y en la cola de su anden.
await como(jefe)
await one(`select trabajar_como('auxiliar')`)
const alOtro = await one(`select * from claim_next_task(array['PUTAWAY']::task_type[])`)
check(alOtro.id === vueltaTarea, 'y al que queda en el anden si le cae: la tarea sigue viva')

// La excepcion que evita el callejon nuevo: si no queda nadie a quien darsela, le vuelve a
// caer. «Nadie» es nadie que pueda: en turno, disponible, y en ese anden o en ninguno. Se
// cierran los turnos de los demas para que el unico candidato sea el que la devolvio.
await db.query(
  `update task set status = 'READY', assigned_to = null, assigned_at = null, started_at = null
   where id = $1`,
  [vueltaTarea],
)
await db.query(
  `update shift_assignment set ended_at = now() where ended_at is null and profile_id <> $1`,
  [aPie],
)

await como(aPie)
const soloEl = await one(`select * from claim_next_task(array['PUTAWAY']::task_type[])`)
check(
  soloEl.id === vueltaTarea,
  'pero si no queda nadie a quien darsela, si le vuelve a caer: es el unico que puede',
)

// -----------------------------------------------------------------------------------------
// «Nadie mas» es nadie a quien la cola se la daria, no nadie (0124)
// -----------------------------------------------------------------------------------------
//
// La salida de la 0123 contaba personas, y esta cola no reparte por personas: reparte por rol,
// por maquina, por nivel y por lado de la operacion. Bastaba alguien incapaz de tomarla para
// que la tarea no volviera a quien si podia, y entonces no la hacia nadie.

const enElAndenOtro = async (quien) =>
  db.query(
    `update shift_assignment
     set dock_door_id = (select id from dock_door where code = $2), paused_at = null
     where profile_id = $1 and ended_at is null`,
    [quien, otroAnden],
  )
const devuelveALaCola = () =>
  db.query(
    `update task set status = 'READY', assigned_to = null, assigned_at = null, started_at = null
     where id = $1`,
    [vueltaTarea],
  )

// 1. Un chequeador parado en el mismo anden. A el solo le caen conteos, no guardados.
const { id: qCheq } = await one(
  `insert into auth.users (email) values ('cheq-anden@ejemplo.test') returning id`,
)
await db.query(
  `update profile set is_active = true, approved_at = now(), role = 'chequeador'
   where id = '${qCheq}'`,
)
await como(qCheq)
await one(`select iniciar_turno()`)
await enElAndenOtro(qCheq)

await devuelveALaCola()
await como(aPie)
const qConChequeador = await one(`select * from claim_next_task(array['PUTAWAY']::task_type[])`)
check(
  qConChequeador.id === vueltaTarea,
  'un chequeador en el mismo anden no cuenta: a el no le cae ninguna tarea',
)

// 2. Un supervisor en turno que no bajo a ayudar: `es_rol_de_trabajo` lo deja fuera de la cola.
await db.query(`update shift_assignment set ended_at = now()
  where profile_id = '${qCheq}' and ended_at is null`)
await como(jefe)
await one(`select iniciar_turno()`)
await enElAndenOtro(jefe)

await devuelveALaCola()
await como(aPie)
const qConJefe = await one(`select * from claim_next_task(array['PUTAWAY']::task_type[])`)
check(
  qConJefe.id === vueltaTarea,
  'y un supervisor en turno sin bajar a ayudar tampoco: a su rango no le caen tareas',
)

// 3. Y el control: un auxiliar de verdad en ese anden si cuenta, y la tarea no le vuelve.
await db.query(`update shift_assignment set ended_at = now()
  where profile_id = '${jefe}' and ended_at is null`)
const { id: qAux } = await one(
  `insert into auth.users (email) values ('aux-anden@ejemplo.test') returning id`,
)
await db.query(
  `update profile set is_active = true, approved_at = now(), role = 'auxiliar'
   where id = '${qAux}'`,
)
await como(qAux)
await one(`select iniciar_turno()`)
await enElAndenOtro(qAux)

await devuelveALaCola()
await como(aPie)
const qConAuxiliar = await one(`select * from claim_next_task(array['PUTAWAY']::task_type[])`)
check(
  qConAuxiliar.id !== vueltaTarea,
  'pero un auxiliar que si puede hacerla si cuenta, y no se la devuelven',
)

// Y se la lleva el, que es de lo que iba todo esto.
await como(qAux)
const qSeLaLleva = await one(`select * from claim_next_task(array['PUTAWAY']::task_type[])`)
check(qSeLaLleva.id === vueltaTarea, 'se la lleva el companero, que es para lo que se devolvio')

// -----------------------------------------------------------------------------------------
// La tarea que dos devolvieron no la tomaba nadie (0126)
// -----------------------------------------------------------------------------------------
//
// El «nadie a quien la cola se la daria» de la 0124 le preguntaba al candidato todo menos lo
// que la 0123 pregunta primero: si el tambien la devolvio. Con dos devoluciones, cada uno se
// la guardaba al otro y la tarea se quedaba en la cola para siempre.

// `qAux` la trae en la mano desde el paso anterior, y el jefe se la quita tambien: ahora la
// devolvieron los dos, `aPie` y `qAux`, que son los dos que quedan en ese anden.
await db.query(`update task set status = 'IN_PROGRESS', started_at = now() where id = $1`, [
  vueltaTarea,
])
await como(jefe)
await one(`select devolver_tarea($1, 'tampoco estaba el pallet')`, [vueltaTarea])

const dosActas = await one(
  `select count(*)::int as cuantas from tarea_devuelta where task_id = $1`,
  [vueltaTarea],
)
check(dosActas.cuantas === 2, 'la tarea lleva dos devoluciones, y de dos personas distintas')

// Primero el control, con un tercero que no la ha devuelto: la retencion sigue en pie, que es
// lo que no se puede romper al arreglar lo otro.
const { id: qTercero } = await one(
  `insert into auth.users (email) values ('tercero-anden@ejemplo.test') returning id`,
)
await db.query(
  `update profile set is_active = true, approved_at = now(), role = 'auxiliar'
   where id = '${qTercero}'`,
)
await como(qTercero)
await one(`select iniciar_turno()`)
await enElAndenOtro(qTercero)

await como(aPie)
const conTercero = await one(`select * from claim_next_task(array['PUTAWAY']::task_type[])`)
check(
  conTercero.id !== vueltaTarea,
  'mientras haya alguien que no la ha devuelto, a los dos que la devolvieron no les vuelve',
)

// Y la cola lo dice, que es lo que le faltaba a la pantalla: sin esto el unico mensaje que le
// quedaba era «queda trabajo, pero no en tu anden; cambiate de anden», y las dos mitades son
// falsas —esta en su anden, y si se cambia la pierde de verdad.
const banderaSuya = await one(`select devuelta_por_mi from task_queue where id = $1`, [
  vueltaTarea,
])
check(banderaSuya.devuelta_por_mi === true, 'la cola dice que esa es la tarea que devolvio')

await como(qTercero)
const banderaAjena = await one(`select devuelta_por_mi from task_queue where id = $1`, [
  vueltaTarea,
])
check(banderaAjena.devuelta_por_mi === false, 'y al que no la devolvio le dice que no es suya')

// Y si la cola le dio otra cosa, se cierra: lo que trae en la mano va antes que nada y la
// comprobacion de abajo no probaria lo que dice.
await db.query(
  `update task set status = 'DONE', completed_at = now()
   where assigned_to = $1 and status in ('ASSIGNED', 'IN_PROGRESS') and id <> $2`,
  [aPie, vueltaTarea],
)

// Ahora el tercero se va. Los dos que quedan son los dos que la devolvieron, asi que no queda
// nadie a quien la cola se la daria: le vuelve a caer a uno, en vez de no caerle a ninguno.
await db.query(`update shift_assignment set ended_at = now()
  where profile_id = '${qTercero}' and ended_at is null`)

await como(aPie)
const noSeCongela = await one(`select * from claim_next_task(array['PUTAWAY']::task_type[])`)
check(
  noSeCongela.id === vueltaTarea,
  'pero si los dos que quedan la devolvieron, no queda nadie y la tarea no se congela',
)

// Pero que le vuelva no quiere decir que le vuelva **la primera**. Con otra cosa que hacer en
// el mismo anden, la que acaba de soltar va de ultima: si no, el que esta solo en el turno la
// devuelve y la ve volver en el mismo clic, y no hay forma de pasar a otra cosa (0141).
const { id: otraIgual } = await one(
  `insert into task (type, product_id, qty_base, packaging_level_id, from_location_id,
     to_location_id, priority, min_level, flow, status)
   select type, product_id, qty_base, packaging_level_id, from_location_id,
     to_location_id, priority, min_level, flow, 'READY'
   from task where id = $1
   returning id`,
  [vueltaTarea],
)
await one(`select devolver_tarea($1, 'sigue sin estar el pallet')`, [vueltaTarea])
const laOtra = await one(`select * from claim_next_task(array['PUTAWAY']::task_type[])`)
check(
  laOtra?.id === otraIgual,
  'y si hay otra cosa que hacer se le da la otra, no la que acaba de devolver',
)

// Y cuando ya no hay otra cosa, entonces si: la devuelta es mejor que quedarse parado.
await db.query(`update task set status = 'DONE', completed_at = now() where id = $1`, [otraIgual])
const yaNoHayOtra = await one(`select * from claim_next_task(array['PUTAWAY']::task_type[])`)
check(
  yaNoHayOtra?.id === vueltaTarea,
  'y cuando no queda nada mas, le vuelve la suya antes que dejarlo sin trabajo',
)

await db.close()
