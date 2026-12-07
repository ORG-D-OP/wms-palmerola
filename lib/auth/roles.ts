import type { Database } from '@/lib/database.types'

type RolEnLaBase = Database['public']['Enums']['user_role']

/**
 * Los roles son los de la bodega, no los que se supusieron: 25 auxiliares, 9 chequeadores
 * y 5 montacarguistas, más la supervisión (correo de Francisco, noviembre 2026). Quien sólo
 * mira la operación entra como solo lectura.
 *
 * El enum de la base trae además `inventarios`, inventado antes de preguntar. Borrarlo de
 * verdad no se puede: el tipo está en la firma de `has_role`, y de esa función cuelgan todas
 * las políticas de RLS, así que recrear el tipo se las llevaría por delante. Se queda ahí
 * muerto, sin etiqueta y sin permisos: la aplicación no lo puede asignar ni mostrar.
 */
export const ROLE_LABELS = {
  auxiliar: 'Auxiliar',
  chequeador: 'Chequeador',
  montacargista: 'Montacarguista',
  supervisor: 'Supervisor',
  admin: 'Administrador',
  solo_lectura: 'Solo lectura',
} as const satisfies Partial<Record<RolEnLaBase, string>>

export type UserRole = keyof typeof ROLE_LABELS

export const ROLES = Object.keys(ROLE_LABELS) as UserRole[]

/** Lo que traiga la base y no sea un rol de la bodega no ve nada. */
export function rolDe(valor: string | null | undefined): UserRole {
  return valor && valor in ROLE_LABELS ? (valor as UserRole) : 'solo_lectura'
}

/** Cuántos hay de cada rol. De aquí sale el dimensionamiento de equipos y turnos. */
export const PLANTILLA: Partial<Record<UserRole, number>> = {
  auxiliar: 25,
  chequeador: 9,
  montacargista: 5,
}

/** Permisos en un solo lugar, como datos. Lo que no esta aqui, no existe. */
const PERMISSIONS = {
  // Buscar dónde está un pallet lo hace cualquiera: es la pantalla de pie en el pasillo con el
  // código en la mano, y sin ella el que anda guardando no puede comprobar nada.
  'inventario:ver': ROLES,
  // Recorrer la existencia entera, en cambio, es consultar: cuánto hay de qué, de qué clase y
  // qué se está venciendo. Eso es con lo que se decide, no con lo que se trabaja, así que es
  // del jefe de bodega y del administrador. El mismo alcance que Indicadores y Por vencer,
  // menos `solo_lectura`, que José no lo pidió.
  'existencia:ver': ['supervisor', 'admin'],
  // Mirar atrás es lo mismo: con el histórico se reclama a una planta, se explica un camión
  // corto y se contesta en qué viaje salió un lote. No es trabajo de andén.
  'historico:ver': ['supervisor', 'admin'],
  'inventario:mover': ['auxiliar', 'chequeador', 'montacargista', 'supervisor', 'admin'],
  'inventario:ajustar': ['supervisor', 'admin'],
  'surtido:ejecutar': ['auxiliar', 'montacargista', 'supervisor', 'admin'],
  // El recuento del dia a dia lo hace cualquiera: el que esta ahi mirando el pallet es el
  // que sabe que hay. Su nombre queda en el historial, que es el control, no el permiso.
  'conteo:ejecutar': ['auxiliar', 'chequeador', 'montacargista', 'supervisor', 'admin'],
  'conteo:lanzar': ['supervisor', 'admin'],
  // Las olas no existen porque no se sabe de antemano qué pedidos van a caer mañana: el
  // reabastecimiento lo lanza el jefe, y lo que el sistema hace es avisarle a tiempo.
  'reabastecimiento:lanzar': ['supervisor', 'admin'],
  // Llevarlo lo hace cualquiera que camine la bodega, como el surtido. El chequeador no entra:
  // su trabajo es el andén, y `tareas_de` no le da ninguna de éstas (migración 0083).
  'reabastecimiento:ejecutar': ['auxiliar', 'montacargista', 'supervisor', 'admin'],
  'turno:iniciar': ['auxiliar', 'chequeador', 'montacargista', 'supervisor', 'admin'],
  // La etiqueta la imprime quien está armando el pallet en el andén, que puede ser cualquiera
  // de los que descargan: si hubiera que llamar al jefe para cada pallet a granel, no se usa.
  'etiquetas:imprimir': ['auxiliar', 'chequeador', 'montacargista', 'supervisor', 'admin'],
  // Lo que vuelve de ruta lo recibe el chequeador en el andén, como cualquier camión; pero
  // decidir si eso se vuelve a vender no es suyo: eso lo mira el jefe, con la jaula delante.
  'devoluciones:registrar': ['chequeador', 'supervisor', 'admin'],
  'devoluciones:resolver': ['supervisor', 'admin'],
  'ingresos:administrar': ['chequeador', 'supervisor', 'admin'],
  'despachos:administrar': ['chequeador', 'supervisor', 'admin'],
  'areas:administrar': ['supervisor', 'admin'],
  'tareas:reasignar': ['supervisor', 'admin'],
  'kpi:ver': ['supervisor', 'admin', 'solo_lectura'],
  // Qué se vence es una decisión de qué hacer con el lote —bajarle el precio, devolverlo,
  // sacarlo—, no un viaje: la ve quien decide. El mismo alcance que los indicadores.
  'vencimientos:ver': ['supervisor', 'admin', 'solo_lectura'],
  'personal:administrar': ['supervisor', 'admin'],
  'maestros:editar': ['admin'],
  // Los Excel de SAP los sube quien esta pendiente de la operacion, no solo el administrador:
  // son cada media hora y el administrador no esta en la bodega a esa hora.
  'datos:cargar': ['supervisor', 'admin'],
  'usuarios:administrar': ['admin'],
} satisfies Record<string, readonly UserRole[]>

export type Permission = keyof typeof PERMISSIONS

/**
 * Los permisos son la unión de los roles de la persona: su rango más lo que el jefe le
 * concedió para cubrir. Cubrir no le quita nada de lo suyo, y bajar a ayudar tampoco: el rol
 * con el que se trabaja vive en el turno, no aquí.
 */
export function can(roles: UserRole | readonly UserRole[], permission: Permission): boolean {
  const permitidos = PERMISSIONS[permission] as readonly UserRole[]
  const mios = typeof roles === 'string' ? [roles] : roles
  return mios.some((r) => permitidos.includes(r))
}

/** Los roles que son trabajo de bodega: de estos salen las tareas. */
export const ROLES_DE_TRABAJO = ['auxiliar', 'chequeador', 'montacargista'] as const satisfies
  readonly UserRole[]

/** Los de mando no son trabajo de bodega: traen los permisos y reparten. */
export const ROLES_DE_MANDO = ['supervisor', 'admin'] as const satisfies readonly UserRole[]

export function esDeTrabajo(rol: UserRole): boolean {
  return (ROLES_DE_TRABAJO as readonly UserRole[]).includes(rol)
}

/**
 * Con qué roles puede ponerse a trabajar esta persona, para el selector del turno.
 *
 * El supervisor y el admin pueden con cualquiera de bodega **y con el suyo**: el que bajó a
 * ayudar necesita con qué volver a lo de siempre sin tener que salir del turno y entrar otra
 * vez. Los demás, su rango y lo que el jefe les haya concedido para cubrir.
 */
export function rolesDeTrabajoDe(roles: readonly UserRole[]): UserRole[] {
  const mando = ROLES_DE_MANDO.filter((r) => roles.includes(r))
  if (mando.length > 0) return [...mando, ...ROLES_DE_TRABAJO]
  return ROLES_DE_TRABAJO.filter((r) => roles.includes(r))
}
