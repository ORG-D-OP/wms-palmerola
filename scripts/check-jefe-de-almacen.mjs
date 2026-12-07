import { bootDb, check } from './lib/boot-db.mjs'

/**
 * El jefe de almacen.
 *
 * El reparto que viene: el administrador lleva todos los almacenes y lo que es de todos —el
 * maestro de productos—, y el jefe de almacen lleva el suyo entero.
 *
 * Lo que aqui se fija:
 *
 *  1. Puede todo lo del supervisor, **sin que haya hecho falta tocar las politicas**: trae
 *     `supervisor` en los roles de su sesion. Si alguien rompe eso, aqui se cae.
 *  2. No es administrador: no hereda lo que es de todos los almacenes.
 *  3. El rol lo reparte solo el administrador, y solo el se lo quita.
 */
const db = await bootDb()
const one = async (sql, params) => (await db.query(sql, params)).rows[0]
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

const jefe = await gente('jefe@ejemplo.test', 'jefe_almacen')
const supervisor = await gente('super@ejemplo.test', 'supervisor')
const admin = await gente('admin@ejemplo.test', 'admin')
const auxiliar = await gente('aux@ejemplo.test', 'auxiliar')

// --- 1. puede lo del supervisor, en todas partes a la vez -------------------------------

await como(jefe)
const suyos = await one(`select roles_de_la_sesion() as roles`)
check(
  suyos.roles.includes('jefe_almacen') && suyos.roles.includes('supervisor'),
  'el jefe de almacen trae supervisor en los roles de su sesion',
)
check(
  (await one(`select has_role('supervisor') as si`)).si === true,
  'y por eso todo lo que ya aceptaba al supervisor lo acepta a el, sin tocar una politica',
)
check(
  (await one(`select manda_sobre_personal() as si`)).si === true,
  'manda sobre el personal de su almacen',
)
check(
  (await one(`select puede_trabajar_como('montacargista') as si`)).si === true,
  'y puede bajar a trabajar con cualquier rol de bodega, como el supervisor',
)

// --- 2. pero no es administrador --------------------------------------------------------

check(
  (await one(`select has_role('admin') as si`)).si === false,
  'no es administrador: lo que es de todos los almacenes no es suyo',
)

// --- 3. el rol lo reparte solo el administrador -----------------------------------------

check(
  (await one(`select rol_asignable('jefe_almacen') as si`)).si === false,
  'un jefe de almacen no nombra a otro jefe de almacen',
)
check(
  (await one(`select rol_asignable('admin') as si`)).si === false,
  'ni administradores',
)
check(
  (await one(`select rol_asignable('chequeador') as si`)).si === true,
  'pero si reparte los roles de su bodega',
)

await como(supervisor)
check(
  (await one(`select rol_asignable('jefe_almacen') as si`)).si === false,
  'y un supervisor tampoco nombra a su propio jefe',
)
const degradar = await falla(`select cambiar_rol($1, 'auxiliar')`, [jefe])
check(
  degradar?.includes('administrador'),
  'ni le cambia el rol al que ya lo es: eso seria degradar a su jefe',
)

await como(admin)
check(
  (await one(`select rol_asignable('jefe_almacen') as si`)).si === true,
  'el administrador si lo nombra',
)
await one(`select cambiar_rol($1, 'jefe_almacen')`, [supervisor])
check(
  (await one(`select role::text as rol from profile where id = $1`, [supervisor])).rol ===
    'jefe_almacen',
  'y el nombramiento queda',
)
await one(`select cambiar_rol($1, 'auxiliar')`, [jefe])
check(
  (await one(`select role::text as rol from profile where id = $1`, [jefe])).rol === 'auxiliar',
  'y solo el se lo quita',
)

// --- 4. el auxiliar sigue siendo auxiliar: esto no le abrio la puerta a nadie -----------

await como(auxiliar)
check(
  (await one(`select has_role('supervisor') as si`)).si === false,
  'y nada de esto le dio permisos a quien no los tenia',
)

await db.close()
