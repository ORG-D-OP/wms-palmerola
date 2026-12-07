/**
 * Lo que puede el jefe de almacén.
 *
 * **Puede lo del supervisor, y se consigue en un solo sitio.** Las reglas de rol están
 * repartidas por decenas de políticas y funciones que preguntan `has_role('supervisor',
 * 'admin')`; añadir el rol nuevo a mano en cada una es la forma segura de olvidarse de tres y
 * no enterarse hasta que alguien no pueda trabajar. Así que el rol se resuelve donde se leen:
 * quien es jefe de almacén trae también `supervisor` en los roles de su sesión, y todo lo que
 * ya aceptaba al supervisor lo acepta a él sin tocar una línea más.
 *
 * **No puede el maestro de productos.** Es lo único que hoy separa al administrador del
 * supervisor, y es justamente lo que no es de un almacén: el DUN-14 y las cajas por pallet de
 * un producto son los mismos en todas las bodegas, así que cambiarlos desde una se lo cambia
 * a las demás. Si hace falta que el jefe de almacén complete el maestro de un producto que
 * llegó sin él, es una línea en `roles.ts` y se decide aparte.
 *
 * **Y el rol lo reparte sólo el administrador.** Un supervisor no nombra a su propio jefe, ni
 * le cambia el rol a uno que ya lo es. Es la misma regla que ya protegía al administrador.
 */

create or replace function roles_de_la_sesion() returns user_role[]
language sql stable security definer set search_path = public as $f$
  select
    case
      when 'jefe_almacen' = any(r.todos) then r.todos || array['supervisor'::user_role]
      else r.todos
    end
  from profile p
  cross join lateral (select array_append(p.roles_extra, p.role) as todos) r
  where p.id = auth.uid() and p.is_active;
$f$;

comment on function roles_de_la_sesion() is
  'Los roles con los que entra esta persona. El jefe de almacén trae además `supervisor`: '
  'puede todo lo del supervisor, y así vale en las políticas que ya existen sin tocarlas.';

/** Nombrar jefe de almacén es cosa del administrador, igual que nombrar administrador. */
create or replace function rol_asignable(p_role user_role) returns boolean
language sql stable security definer set search_path = public as $f$
  select p_role <> 'inventarios'
     and (p_role not in ('admin', 'jefe_almacen') or has_role('admin'));
$f$;

create or replace function cambiar_rol(p_id uuid, p_role user_role) returns profile
language plpgsql security definer set search_path = public as $f$
declare
  v profile;
begin
  if not manda_sobre_personal() then
    raise exception 'No tienes permiso para cambiar roles';
  end if;
  if not rol_asignable(p_role) then
    raise exception 'No puedes asignar ese rol';
  end if;
  if p_id = auth.uid() then
    raise exception 'No puedes cambiarte el rol a ti mismo';
  end if;

  select * into v from profile where id = p_id for update;
  if not found then
    raise exception 'Esa persona no existe';
  end if;
  -- Al jefe de almacén se le protege igual que al administrador: quien no es administrador no
  -- le cambia el rol. Si no, un supervisor degrada a su propio jefe.
  if v.role in ('admin', 'jefe_almacen') and not has_role('admin') then
    raise exception 'Sólo un administrador le cambia el rol a otro';
  end if;

  update profile set role = p_role where id = p_id returning * into v;
  return v;
end;
$f$;
