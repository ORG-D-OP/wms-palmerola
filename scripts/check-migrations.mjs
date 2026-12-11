import { readdirSync } from 'node:fs'
import { bootDb, check, DIR } from './lib/boot-db.mjs'

// Capacidad de almacenaje declarada en el plano A-2. Las posiciones de anden no cuentan:
// son de paso, no guardan inventario.
const PLAN = { floor: 2765, rack: 2816, almacenaje: 5581 }
// Los 24 del plano. Los cinco que sobraban se retiraron en la 0074 y sus posiciones siguen
// ahi para no romper el historial, asi que hay que descontarlas o la cuenta da los de antes.
const ANDENES = 24

// Dos migraciones con el mismo numero. El `db:test` no lo ve, porque aplica todos los
// archivos uno por uno; el servidor si, porque lleva la cuenta por el numero de cuatro
// cifras: aplicaria la primera y **saltaria la segunda en silencio**, dejando el despliegue
// en verde con la base incompleta. Ya paso una vez con la 0129.
const numeros = readdirSync(DIR)
  .filter((f) => /^\d{4}_.*\.sql$/.test(f))
  .map((f) => f.slice(0, 4))
const repetidos = [...new Set(numeros.filter((n, i) => numeros.indexOf(n) !== i))]
check(repetidos.length === 0, `ningun numero de migracion repetido (${repetidos.join(', ')})`)

const db = await bootDb({ log: true })

const { rows } = await db.query(`
  select
    count(*) filter (where z.kind = 'floor')::int as floor,
    count(*) filter (where z.kind = 'rack')::int as rack,
    count(*) filter (where z.kind in ('floor', 'rack'))::int as almacenaje,
    count(*) filter (where l.kind = 'staging' and l.retired_at is null)::int as transito
  from location l join lane la on la.id = l.lane_id join zone z on z.id = la.zone_id
`)

for (const [key, expected] of Object.entries(PLAN)) {
  check(rows[0][key] === expected, `${key}: ${expected} posiciones (hay ${rows[0][key]})`)
}

check(
  rows[0].transito === ANDENES,
  `transito: una posicion por anden (hay ${rows[0].transito})`,
)

// ---------------------------------------------------------------------------------------
// Que todo lo que la aplicacion lee se pueda leer
// ---------------------------------------------------------------------------------------

/**
 * Las tres que a proposito no ve nadie desde la aplicacion: dos tablas de tripas de la carga
 * y una vista de diagnostico que se consulta desde la base. Lo que no este aqui tiene que
 * tener su `grant select`, o la pantalla que lo lea va a ensenar una lista vacia sin decir
 * por que: `data ?? []` deja un permiso que falta igualito que una tabla sin filas, que es
 * como se paso lo de `en_la_jaula` en la 0137.
 */
const SIN_LECTURA = ['carga_huella', 'correo_autorizado', 'barcode_conflict']

const { rows: mudas } = await db.query(
  `select c.relname
   from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'v')
     and not has_table_privilege('authenticated', c.oid, 'select')
     and c.relname <> all ($1::text[])
   order by c.relname`,
  [SIN_LECTURA],
)

check(
  mudas.length === 0,
  mudas.length === 0
    ? 'todas las tablas y vistas se pueden leer: ningun grant olvidado'
    : `sin grant select: ${mudas.map((m) => m.relname).join(', ')}`,
)
