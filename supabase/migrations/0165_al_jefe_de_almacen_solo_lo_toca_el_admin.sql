/**
 * Al jefe de almacén sólo lo toca el administrador.
 *
 * La 0164 lo protegió en `cambiar_rol`, y con eso un supervisor no puede degradar a su jefe.
 * Pero las otras tres funciones de personal protegían sólo al administrador, así que seguía
 * pudiendo **darlo de baja** —que es peor que degradarlo: lo saca del sistema— y quitarle o
 * concederle roles de apoyo. Media regla no es una regla.
 *
 * Y `reactivar_persona` no protegía a nadie: cualquiera que mande sobre el personal podía
 * volver a activar a un administrador dado de baja. Entra en la misma regla.
 *
 * La regla vive ahora en un solo sitio, que es lo que le faltaba. Un igual no se toca a un
 * igual: dos jefes de almacén no se dan de baja entre ellos, y para eso está el administrador.
 */

create or replace function manda_sobre(p_role user_role) returns boolean
language sql stable security definer set search_path = public as $f$
  select p_role not in ('admin', 'jefe_almacen') or has_role('admin');
$f$;

comment on function manda_sobre(user_role) is
  'Si quien está en sesión puede tocarle la ficha a alguien de ese rango. Al administrador y '
  'al jefe de almacén sólo los toca un administrador, ni siquiera otro jefe de almacén.';

revoke execute on function manda_sobre(user_role) from public;
grant execute on function manda_sobre to authenticated;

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
  if not manda_sobre(v.role) then
    raise exception 'Sólo un administrador le cambia el rol a otro';
  end if;

  update profile set role = p_role where id = p_id returning * into v;
  return v;
end;
$f$;

create or replace function dar_de_baja(p_id uuid) returns profile
language plpgsql security definer set search_path = public as $f$
declare
  v profile;
begin
  if not manda_sobre_personal() then
    raise exception 'No tienes permiso para dar de baja';
  end if;
  if p_id = auth.uid() then
    raise exception 'No puedes darte de baja a ti mismo';
  end if;

  select * into v from profile where id = p_id for update;
  if not found then
    raise exception 'Esa persona no existe';
  end if;
  if not manda_sobre(v.role) then
    raise exception 'Sólo un administrador da de baja a otro';
  end if;

  update profile set is_active = false where id = p_id returning * into v;
  return v;
end;
$f$;

create or replace function conceder_roles(p_id uuid, p_roles user_role[]) returns profile
language plpgsql security definer set search_path = public as $f$
declare
  v profile;
  r user_role;
begin
  if not manda_sobre_personal() then
    raise exception 'No tienes permiso para conceder roles';
  end if;

  select * into v from profile where id = p_id for update;
  if not found then
    raise exception 'Esa persona no existe';
  end if;
  if not manda_sobre(v.role) then
    raise exception 'Sólo un administrador le toca los roles a otro';
  end if;

  foreach r in array coalesce(p_roles, '{}'::user_role[]) loop
    if not rol_asignable(r) then
      raise exception 'No puedes conceder el rol %', r;
    end if;
  end loop;

  update profile
     set roles_extra = (
       select coalesce(array_agg(distinct x order by x), '{}'::user_role[])
       from unnest(coalesce(p_roles, '{}'::user_role[])) as x
       where x <> v.role
     )
   where id = p_id
  returning * into v;

  return v;
end;
$f$;

create or replace function reactivar_persona(p_id uuid) returns profile
language plpgsql security definer set search_path = public as $f$
declare
  v profile;
begin
  if not manda_sobre_personal() then
    raise exception 'No tienes permiso para reactivar';
  end if;

  select * into v from profile where id = p_id for update;
  if not found then
    raise exception 'Esa persona no existe';
  end if;
  if not manda_sobre(v.role) then
    raise exception 'Sólo un administrador reactiva a otro';
  end if;
  if v.approved_at is null then
    raise exception '% nunca fue aceptada: acéptala en vez de reactivarla', v.full_name;
  end if;

  update profile set is_active = true where id = p_id returning * into v;
  return v;
end;
$f$;
