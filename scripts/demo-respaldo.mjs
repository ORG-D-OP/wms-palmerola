/**
 * Guarda y devuelve el estado de la bodega para poder repetir la presentacion.
 *
 *   node scripts/demo-respaldo.mjs guardar [esquema]    copia las tablas de movimiento aparte
 *   node scripts/demo-respaldo.mjs revertir [esquema]   las devuelve a como estaban al guardar
 *   node scripts/demo-respaldo.mjs comparar [esquema]   dice si hoy esta igual que el respaldo
 *
 * No toca el catalogo, la bodega ni la gente: solo lo que la demostracion mueve.
 *
 * El esquema es `demo_bk` si no se dice otro, que es el del guion. Se puede nombrar otro para
 * tener mas de un punto al que volver: `guardar demo_hoy` antes de revertir al del guion deja
 * una salida, porque `revertir` borra lo de ahora y el respaldo del guion es de otro dia.
 */
import { loadEnv } from './lib/env.mjs'

const TABLAS = [
  'allocation',
  'devolucion',
  'inbound_doc',
  'inbound_line',
  'inbound_pallet',
  'lpn',
  'order_line',
  'returnable_count',
  'returnable_movement',
  'sales_order',
  'shift_assignment',
  'stock',
  'stock_count',
  'stock_movement',
  'task',
  'wave',
]

/** Las que llevan `id` de identidad obligatoria: hay que forzar el valor al devolverlas. */
const IDENTIDAD_SIEMPRE = new Set(['stock_movement', 'returnable_movement'])

const SECUENCIAS = [
  'ingreso_sin_aviso_seq',
  'matricula_wms_seq',
  'stock_movement_id_seq',
  'returnable_movement_id_seq',
]

const env = loadEnv(['SUPABASE_PROJECT_REF', 'SUPABASE_ACCESS_TOKEN'])

const orden = process.argv[2]
const BK = process.argv[3] ?? 'demo_bk'
if (!/^[a-z][a-z0-9_]*$/.test(BK)) {
  console.error(`Ese no es un nombre de esquema: ${BK}`)
  process.exit(1)
}

async function sql(query) {
  const res = await fetch(
    `https://api.supabase.com/v1/projects/${env.SUPABASE_PROJECT_REF}/database/query`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query }),
    },
  )
  const texto = await res.text()
  if (!res.ok) throw new Error(`${res.status} ${texto.slice(0, 500)}`)
  return JSON.parse(texto)
}

/**
 * Las tablas que el respaldo tiene de verdad.
 *
 * Un respaldo viejo no conoce las tablas que nacieron despues —el del 14/11 no sabe nada de
 * `devolucion`— y a la vez hay que vaciarlas al revertir, o quedan filas colgando de tareas
 * que ya no existen. Asi que se vacia todo y se rellena solo lo que el respaldo trae. En
 * cuanto se vuelva a `guardar`, estan todas y este filtro no quita nada.
 */
const enElRespaldo = new Set(
  (
    await sql(`select table_name from information_schema.tables where table_schema = '${BK}'`)
  ).map((r) => r.table_name),
)

const guardar = `
drop schema if exists ${BK} cascade;
create schema ${BK};
${TABLAS.map((t) => `create table ${BK}.${t} as select * from public.${t};`).join('\n')}
create table ${BK}.location as
  select id, status, reserved_by_task_id, reserved_until from public.location;
create table ${BK}.secuencia as
  select s.nombre, pg_sequence_last_value(('public.' || s.nombre)::regclass) as ultimo
  from (values ${SECUENCIAS.map((s) => `('${s}')`).join(',')}) as s(nombre);
create table ${BK}.sello as select now() as guardado_en;
select count(*)::int as tablas from information_schema.tables where table_schema = '${BK}';
`

const revertir = `
set session_replication_role = replica;
${TABLAS.map((t) => `delete from public.${t};`).join('\n')}
${TABLAS.filter((t) => enElRespaldo.has(t))
  .map(
    (t) =>
      `insert into public.${t} ${IDENTIDAD_SIEMPRE.has(t) ? 'overriding system value ' : ''}select * from ${BK}.${t};`,
  )
  .join('\n')}
update public.location l
   set status = b.status,
       reserved_by_task_id = b.reserved_by_task_id,
       reserved_until = b.reserved_until
  from ${BK}.location b
 where b.id = l.id
   and (l.status, l.reserved_by_task_id, l.reserved_until)
       is distinct from (b.status, b.reserved_by_task_id, b.reserved_until);
select setval('public.' || nombre, coalesce(ultimo, 1), ultimo is not null) from ${BK}.secuencia;
set session_replication_role = default;
-- Los turnos se guardan con su fecha, y a la medianoche de su dia se cierran solos. Al
-- revertir otro dia hay que traerlos al de hoy, o la bodega amanece sin nadie en turno.
update public.shift_assignment sa
   set started_at = clock_timestamp() - interval '1 hour'
                  - least(m.ultimo - sa.started_at, interval '6 hours')
  from (select max(started_at) as ultimo from public.shift_assignment where ended_at is null) m
 where sa.ended_at is null
   and medianoche_de_su_dia(sa.started_at) <= clock_timestamp();
select (select count(*)::int from public.task) as tareas,
       (select count(*)::int from public.stock_movement) as movimientos,
       (select count(*)::int from public.stock) as saldos,
       (select count(*)::int from public.shift_assignment where ended_at is null) as turnos,
       (select to_char(guardado_en at time zone reloj_de_bodega(), 'DD/MM HH24:MI')
          from ${BK}.sello) as respaldo_del;
`

/** Una huella por tabla: cuenta y contenido. Asi se ve tambien lo que cambio sin cambiar de tamano. */
const huella = (esquema, tabla) =>
  `(select md5(coalesce(string_agg(f, '|' order by f), '')) from (select ${tabla}::text as f from ${esquema}.${tabla}) s)`

const comparar = `
select * from (values
${TABLAS.filter((t) => enElRespaldo.has(t))
  .map(
    (t) => `  ('${t}',
   (select count(*)::int from public.${t}),
   (select count(*)::int from ${BK}.${t}),
   ${huella('public', t)} = ${huella(BK, t)})`,
  )
  .join(',\n')}
) as t(tabla, ahora, respaldo, igual)
where not igual
order by tabla;
`

const guiones = { guardar, revertir, comparar }
if (!guiones[orden]) {
  console.error('Usa: node scripts/demo-respaldo.mjs guardar | revertir | comparar [esquema]')
  process.exit(1)
}

const filas = await sql(guiones[orden])
if (orden === 'comparar' && filas.length === 0) {
  console.log('Igual que el respaldo: ninguna tabla cambio.')
} else {
  console.table(filas)
}
