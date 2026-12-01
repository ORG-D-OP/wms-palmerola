/**
 * Tres cosas chicas que ninguna rompe nada hoy y las tres envejecen mal. Salieron de revisar
 * los PR 108 al 117.
 *
 * ---------------------------------------------------------------------------
 * 1. La 0127 repite una frase que es falsa, y por eso suma lo que no hace falta
 * ---------------------------------------------------------------------------
 *
 * La 0127 dice, para justificar el `sum()` de `guardado_sin_hacer`, que «el mismo pallet puede
 * tener más de una fila de `stock` en una posición». No puede: desde la **0022** hay un índice
 * único, `un_lugar_por_pallet`, sobre `stock (lpn_id) where lpn_id is not null and
 * qty_base > 0`. Lo comprobé sobre el esquema con todas las migraciones aplicadas y nadie lo
 * ha borrado después. Un pallet con saldo está en una fila y en una sola.
 *
 * Es la misma creencia que la 0128 ya dejó escrita como es, el mismo día y por lo mismo —que
 * la etiqueta se caería con un pallet de dos lotes, y no puede—; la 0127 se quedó sin
 * corregir. Así que la vista pierde el `sum()` y el `group by`, que no agrupaban nada: con
 * el índice, cada tarea casa con una fila de `stock` y el `group by` tenía tantos grupos como
 * filas. Las columnas que devuelve y lo que significan quedan igual.
 *
 * ---------------------------------------------------------------------------
 * 2. El andén se mira después de las devoluciones, y acusa al motivo equivocado
 * ---------------------------------------------------------------------------
 *
 * `porQueNoHayNada` va descartando motivos en orden y el andén es el último, el cajón de
 * sastre: lo que llega al final se explica como «no en tu andén». La 0126 metió delante el
 * motivo de la tarea devuelta, y ahí se cruzan: si lo único que queda es una tarea que esa
 * persona devolvió **y además** es de otro andén, la pantalla le dice que la cola se la está
 * guardando para otro, cuando la verdad es que aunque se la dieran no podría hacerla desde
 * donde está. El consejo que le sirve es el del andén, y no lo recibe.
 *
 * Para que la pantalla pueda mirar el andén antes, tiene que saberlo, y hoy no lo sabe: la
 * cola no dice de qué andén es la tarea, lo da por supuesto. Así que `task_queue` gana la
 * columna que le falta, con la misma regla que aplica `claim_next_task` al que pregunta,
 * escrita aquí una vez en `es_del_anden_de`: el andén sólo manda en lo que se mueve entre el
 * andén y el almacén —guardar y surtir—, y a quien no está parado en ninguno le vale todo.
 *
 * ---------------------------------------------------------------------------
 * 3. Las dos horas que reserva un hueco estaban escritas en dos sitios
 * ---------------------------------------------------------------------------
 *
 * Cuando el sistema le aparta un hueco a un pallet, se lo guarda dos horas: `receive_pallet`
 * (0024) y `buscar_hueco_otra_vez` (0119) ponen cada una su `now() + interval '2 hours'`. El
 * día que ese plazo cambie hay que acordarse de los dos, y acordarse de la mitad deja la
 * bodega apartando huecos con dos plazos distintos sin que nadie lo note.
 *
 * El plazo es del sitio, no del almacén —no depende de la zona ni del rack, sino de cuánto
 * tarda aquí un pallet en llegar a su hueco—, así que va en `site` como los demás y se lee por
 * `reserva_de_hueco()`.
 *
 * Aquí se cambia el de `receive_pallet`. El de `buscar_hueco_otra_vez` queda para después, y a
 * propósito: esa función la está redefiniendo entera la 0129, para que deje de ofrecerle al
 * montacarguista de rack huecos de piso. Si las dos la redefinen, la que se aplique de última
 * le pasa por encima a la otra y nadie se entera — y cuál es la última no lo decide el número,
 * sino el orden en que se integren los dos PR: `db-apply` salta las que ya están aplicadas y
 * corre las que faltan, así que la que se integre después es la que manda. Pedirle que llame
 * ella a `reserva_de_hueco()` tampoco vale: el cuerpo de una función plpgsql no se valida al
 * crearla, así que la 0129 se aplicaría sin quejarse y la bodega se quedaría con un «buscar
 * hueco otra vez» que revienta hasta que se aplique ésta. Así que su copia del plazo se queda
 * en pie y se cambia en una migración de una línea en cuanto las dos estén aplicadas. Hablado
 * con esa sesión, y es lo que ella también recomienda.
 */

-- ---------------------------------------------------------------------------
-- 1. Un pallet con saldo está en una fila: no hay nada que sumar
-- ---------------------------------------------------------------------------

-- Se borra y se vuelve a crear, no `create or replace`: quitar el `sum()` devuelve la columna
-- a `numeric(14,3)`, que es como está en `stock`, y una vista no deja cambiar el tipo de una
-- columna en sitio. Nada depende de ella: la lee una pantalla y ninguna otra vista.
drop view if exists guardado_sin_hacer;

create view guardado_sin_hacer as
  select
    t.id as task_id,
    lp.code as matricula,
    p.sku,
    p.name as producto,
    s.lot,
    s.expiry_date,
    l.code as donde,
    s.qty_base,
    t.closed_reason as razon,
    t.completed_at as desde
  from task t
  join lpn lp on lp.id = t.lpn_id
  -- El saldo manda: un pallet sin saldo ya se movió o se consumió, y entonces no está varado.
  -- Y es una sola fila: `un_lugar_por_pallet` (0022) no deja que un pallet con saldo esté en
  -- dos sitios a la vez.
  join stock s on s.lpn_id = t.lpn_id and s.qty_base > 0
  join location l on l.id = s.location_id
  join product p on p.id = s.product_id
  where t.type = 'PUTAWAY'
    and t.status = 'CANCELLED'
    and not es_de_almacenaje(s.location_id);

comment on view guardado_sin_hacer is
  'Los pallets de un guardado que el jefe cerró sin hacerse y que siguen fuera del almacén, '
  'con el motivo que escribió. Lo que está ahí no lo cuenta el surtido ni la ocupación, así '
  'que sin esta lista no aparece en ninguna parte. Se limpia sola al guardar el pallet.';

grant select on guardado_sin_hacer to authenticated;

-- ---------------------------------------------------------------------------
-- 2. La cola dice de qué andén es la tarea, y lo dice una sola vez
-- ---------------------------------------------------------------------------

/**
 * Si a esa persona, parada donde está parada, le tocaría esa tarea por el andén.
 *
 * Es la regla que `claim_next_task` aplica al repartir, escrita aquí para que la pantalla
 * pueda explicarla sin copiarla: el andén sólo manda en lo que va del andén al almacén o al
 * revés —guardar y surtir—, y a quien no está parado en ninguno le vale toda la bodega. Un
 * conteo, un reabastecimiento o un traslado no son de ningún andén.
 */
create or replace function es_del_anden_de(
  p_profile_id uuid,
  p_type task_type,
  p_from uuid,
  p_to uuid
) returns boolean
language sql stable set search_path = public as $f$
  with anden as (
    select l.id
    from shift_assignment sa
    join dock_door d on d.id = sa.dock_door_id
    join location l on l.code = 'STG-' || d.code
    where sa.profile_id = p_profile_id and sa.ended_at is null
    limit 1
  )
  select not exists (select 1 from anden)
      or p_type not in ('PUTAWAY', 'PICK')
      or exists (select 1 from anden where anden.id in (p_from, p_to));
$f$;

grant execute on function es_del_anden_de to authenticated;

-- La columna va al final porque `create or replace view` no deja meterla en medio.
create or replace view task_queue as
  select
    t.id, t.type, t.status, t.priority, t.min_level, t.flow, t.created_at,
    t.product_id, t.qty_base, t.from_location_id, t.to_location_id,
    coalesce(t.min_level, 0) <= alcance_de(auth.uid()) as al_alcance,
    flujo_de(auth.uid()) in ('BOTH', coalesce(t.flow, flujo_de(auth.uid()))) as de_mi_flujo,
    t.type = 'COUNT' or coalesce(t.min_level, 0) >= nivel_minimo_de(auth.uid())
      as de_mi_equipo,
    exists (
      select 1 from tarea_devuelta td
      where td.task_id = t.id and td.de_quien = auth.uid()
    ) as devuelta_por_mi,
    es_del_anden_de(auth.uid(), t.type, t.from_location_id, t.to_location_id) as en_mi_anden
  from task t
  where t.status = 'READY';

-- ---------------------------------------------------------------------------
-- 3. Cuánto se le guarda un hueco a un pallet, en un solo sitio
-- ---------------------------------------------------------------------------

alter table site add column if not exists hold_location_minutes smallint not null default 120;

alter table site drop constraint if exists site_hold_location_ck;
alter table site add constraint site_hold_location_ck
  check (hold_location_minutes between 5 and 1440);

comment on column site.hold_location_minutes is
  'Cuánto tiempo se le guarda a un pallet el hueco que el sistema le apartó.';

/** El plazo que se le aparta un hueco a un pallet. */
create or replace function reserva_de_hueco() returns interval
language sql stable set search_path = public as $f$
  select (coalesce(min(hold_location_minutes), 120) || ' minutes')::interval from site;
$f$;

grant execute on function reserva_de_hueco to authenticated;

/**
 * `receive_pallet` declarada desde su versión vigente (0024). Lo único que cambia es de dónde
 * sale el plazo de la reserva.
 */
create or replace function receive_pallet(
  p_lpn_code text,
  p_product_id uuid,
  p_packaging_level_id uuid,
  p_cases numeric,
  p_dock_location_id uuid,
  p_lot text default null,
  p_expiry date default null,
  p_idempotency_key text default null,
  p_max_level smallint default null
) returns table (lpn_id uuid, lpn_code text, task_id uuid, to_location_id uuid, to_location_code text)
language plpgsql security definer set search_path = public as $f$
declare
  v_code text := trim(p_lpn_code);
  v_lpn lpn;
  v_previa record;
  v_destino uuid;
  v_task uuid;
  v_product product;
  v_por_caja numeric;
  v_qty numeric;
begin
  if auth.uid() is null then
    raise exception 'Hace falta una sesion para recibir';
  end if;

  if length(v_code) < 4 then
    raise exception 'Escanea la etiqueta del pallet';
  end if;

  select l.code, loc.code as ubicacion into v_previa
  from lpn l
  left join stock s on s.lpn_id = l.id and s.qty_base > 0
  left join location loc on loc.id = s.location_id
  where l.code = v_code
  limit 1;

  if found then
    raise exception 'El pallet % ya está en el sistema%', v_code,
      coalesce(', en ' || v_previa.ubicacion, '');
  end if;

  select * into v_product from product where id = p_product_id;
  if not found then
    raise exception 'El producto no existe';
  end if;
  if v_product.status <> 'active' then
    raise exception 'El producto esta % y no se puede recibir', v_product.status;
  end if;
  if v_product.requires_fefo and p_expiry is null then
    raise exception 'Este producto exige fecha de vencimiento';
  end if;

  select qty_base_units into v_por_caja from packaging_level where id = p_packaging_level_id;
  if v_por_caja is null then
    raise exception 'Ese empaque no existe';
  end if;
  v_qty := p_cases * v_por_caja;

  insert into lpn (code, created_by, level, source)
  values (v_code, auth.uid(), 'PALLET', 'NEST')
  returning * into v_lpn;

  perform post_movement(
    'RECEIPT', p_product_id, v_qty, null, p_dock_location_id, v_lpn.id,
    p_lot, p_expiry, null, null, p_packaging_level_id, null, null, p_idempotency_key
  );

  v_destino := suggest_putaway_location(p_product_id, p_lot, p_expiry, p_max_level);

  insert into task (
    type, product_id, qty_base, packaging_level_id, lpn_id, lot, expiry_date,
    from_location_id, to_location_id, zone_id, priority, min_level, flow
  )
  select
    'PUTAWAY', p_product_id, v_qty, p_packaging_level_id, v_lpn.id, p_lot, p_expiry,
    p_dock_location_id, v_destino, la.zone_id, 100, coalesce(l.level, 0), 'INBOUND'
  from location l join lane la on la.id = l.lane_id
  where l.id = coalesce(v_destino, p_dock_location_id)
  returning id into v_task;

  if v_destino is not null then
    update location
    set reserved_by_task_id = v_task, reserved_until = now() + reserva_de_hueco()
    where id = v_destino;
  end if;

  return query
  select v_lpn.id, v_lpn.code, v_task, v_destino, l.code
  from location l where l.id = v_destino;
end;
$f$;

grant execute on function receive_pallet to authenticated;
