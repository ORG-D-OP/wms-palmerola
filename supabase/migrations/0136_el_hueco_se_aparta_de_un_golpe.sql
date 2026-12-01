-- El hueco se aparta de un solo golpe, dura tres horas y el reloj arranca con el viaje
--
-- La 0134 hizo que la reserva de un hueco venza de verdad. Eso destapó tres cosas que antes
-- no se notaban porque ninguna reserva caducaba nunca.
--
-- **Dos camiones podían recibir el mismo hueco.** `receive_pallet` le preguntaba al motor y
-- apartaba después, en dos pasos. Entre uno y otro no hay nada que impida que otra recepción
-- pregunte lo mismo y reciba la misma respuesta: los dos apartan, el segundo pisa al primero,
-- y el primero se queda con una tarea que apunta a un hueco que ya no guarda nadie. Con las
-- reservas eternas hacía falta que coincidieran al segundo; con reservas que vencen, cualquier
-- hueco caducado es un empate esperando.
--
-- **El reloj corría desde que se asignaba el hueco, no desde que empezaba el viaje.** Una
-- tarea que pasó dos horas en la cola llegaba a manos de alguien con el plazo ya gastado, y
-- le podían quitar el hueco con el pallet en los brazos. El plazo está para que un pallet que
-- *nunca* llega no mate la posición; en cuanto alguien lo carga, deja de ser ese caso.
--
-- **Dos horas se quedan cortas.** Un pallet esperando dos horas en el andén es normal aquí,
-- así que el plazo pasa a tres.

-- ---------------------------------------------------------------------------
-- 1. Tres horas, no dos
-- ---------------------------------------------------------------------------

alter table site alter column hold_location_minutes set default 180;
update site set hold_location_minutes = 180 where hold_location_minutes = 120;

-- ---------------------------------------------------------------------------
-- 2. Elegir y apartar, sin rendija por el medio
-- ---------------------------------------------------------------------------

/**
 * Escoge un hueco para esta tarea y lo aparta, o devuelve null si no hay ninguno.
 *
 * El motor sólo dice cuál sirve; no lo guarda. Quien pregunta y aparta en dos pasos deja un
 * hueco de tiempo en el que otro puede llevarse la misma respuesta. Aquí la condición va
 * **dentro** del update —se aparta sólo si sigue libre o si su plazo ya venció—, que es la
 * única forma de que no se cuele nadie: el segundo se queda esperando el candado de esa fila
 * y, cuando entra, la condición ya no se cumple y no actualiza nada.
 *
 * Si se lo quitaron, vuelve a preguntar. El tope de vueltas no es una regla de bodega sino un
 * freno: con la bodega entera disputándose el último hueco, en algún momento hay que decir
 * que no hay y dejar que la persona lo vea, en vez de girar para siempre.
 */
create or replace function apartar_un_hueco(
  p_task_id uuid,
  p_product_id uuid,
  p_lot text default null,
  p_expiry date default null,
  p_max_level smallint default null,
  p_min_level smallint default null
) returns uuid
language plpgsql security definer set search_path = public as $f$
declare
  v_destino uuid;
  v_vuelta int := 0;
  v_tope constant int := 5;
begin
  loop
    v_vuelta := v_vuelta + 1;

    v_destino := suggest_putaway_location(
      p_product_id, p_lot, p_expiry, p_max_level, p_min_level
    );
    if v_destino is null then
      return null;
    end if;

    update location
    set reserved_by_task_id = p_task_id, reserved_until = now() + reserva_de_hueco()
    where id = v_destino
      and (
        reserved_by_task_id is null
        or reserved_by_task_id = p_task_id
        or reserved_until < now()
      );
    if found then
      return v_destino;
    end if;

    if v_vuelta >= v_tope then
      return null;
    end if;
  end loop;
end;
$f$;

comment on function apartar_un_hueco(uuid, uuid, text, date, smallint, smallint) is
  'Escoge un hueco para la tarea y lo aparta en el mismo golpe, para que dos recepciones a la '
  'vez no se lleven el mismo. Devuelve null cuando no hay hueco.';

grant execute on function apartar_un_hueco(uuid, uuid, text, date, smallint, smallint)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Recibir aparta el hueco de un golpe
-- ---------------------------------------------------------------------------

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

  -- La tarea nace sin destino y el hueco se aparta después, de un solo golpe. Elegir y
  -- apartar en dos pasos deja una rendija: dos camiones recibiendo a la vez preguntan por el
  -- mismo hueco libre, los dos lo reciben, y el segundo pisa la reserva del primero sin que
  -- nada lo diga. `apartar_un_hueco` lo aparta con la condición dentro del propio update, que
  -- es lo único que no se puede colar por el medio.
  insert into task (
    type, product_id, qty_base, packaging_level_id, lpn_id, lot, expiry_date,
    from_location_id, to_location_id, zone_id, priority, min_level, flow
  )
  select
    'PUTAWAY', p_product_id, v_qty, p_packaging_level_id, v_lpn.id, p_lot, p_expiry,
    p_dock_location_id, null, la.zone_id, 100, coalesce(l.level, 0), 'INBOUND'
  from location l join lane la on la.id = l.lane_id
  where l.id = p_dock_location_id
  returning id into v_task;

  v_destino := apartar_un_hueco(v_task, p_product_id, p_lot, p_expiry, p_max_level);

  -- El nivel y la zona van con el destino, que es por donde la cola filtra el trabajo. Sin
  -- destino se quedan los del andén, igual que antes.
  if v_destino is not null then
    update task t
    set to_location_id = v_destino, min_level = coalesce(l.level, 0), zone_id = la.zone_id
    from location l join lane la on la.id = l.lane_id
    where t.id = v_task and l.id = v_destino;
  end if;

  return query
  select v_lpn.id, v_lpn.code, v_task, v_destino, l.code
  from location l where l.id = v_destino;
end;
$f$;

-- ---------------------------------------------------------------------------
-- 4. Buscar hueco otra vez también lo aparta de un golpe
-- ---------------------------------------------------------------------------

drop function if exists buscar_hueco_otra_vez(uuid);

create function buscar_hueco_otra_vez(p_task_id uuid)
returns table (code text, era_la_misma boolean, aviso text)
language plpgsql security definer set search_path = public as $f$
declare
  v_task task;
  v_antes uuid;
  v_destino uuid;
  v_min smallint;
  v_max smallint;
  v_nivel smallint;
  v_aviso text;
begin
  if not has_role('auxiliar', 'chequeador', 'montacargista', 'supervisor', 'admin') then
    raise exception 'No tienes permiso para mover inventario';
  end if;

  select * into v_task from task where id = p_task_id for update;
  if not found then
    raise exception 'La tarea no existe';
  end if;
  if v_task.type <> 'PUTAWAY' then
    raise exception 'Eso no es una tarea de guardar';
  end if;
  if v_task.status in ('DONE', 'CANCELLED') then
    raise exception 'Esa tarea ya está %', v_task.status;
  end if;

  v_antes := v_task.to_location_id;
  v_min := nivel_minimo_de(auth.uid());
  v_max := alcance_de(auth.uid());

  v_destino := apartar_un_hueco(
    p_task_id, v_task.product_id, v_task.lot, v_task.expiry_date, v_max, v_min
  );

  -- En su franja no hay. ¿Y en la otra? La pregunta vale la pena: la respuesta es la
  -- diferencia entre cambiar la tarea de cola y dejar el pallet varado en el andén.
  if v_destino is null then
    v_destino := apartar_un_hueco(p_task_id, v_task.product_id, v_task.lot, v_task.expiry_date);

    if v_destino is null then
      raise exception
        'Sigue sin haber hueco libre para ese producto. Avisa al jefe de bodega: él puede cerrar la tarea y dejar el pallet donde está';
    end if;

    select coalesce(l.level, 0) into v_nivel from location l where l.id = v_destino;

    -- Se dice contra su franja y no contra un número: por encima de su techo es rack, por
    -- debajo de su suelo es piso.
    v_aviso := case when v_nivel > v_max
      then 'Hay hueco, pero es de rack y tu máquina no llega. La tarea vuelve a la cola para un montacargas de rack'
      else 'Hay hueco, pero es de piso y el montacargas de rack no baja al piso. La tarea vuelve a la cola para quien anda abajo'
    end;
  end if;

  -- El hueco nuevo ya quedó apartado dentro de `apartar_un_hueco`. Lo que se suelta aquí es
  -- el viejo, y por eso se excluye el nuevo: sin ese `<>` esta línea desharía lo que acaba de
  -- hacerse y la tarea se iría con un hueco que no guarda nadie.
  update location set reserved_by_task_id = null, reserved_until = null
  where reserved_by_task_id = p_task_id and id <> v_destino;

  -- Que una tarea empezada vuelva a la cola se apunta, como en `devolver_tarea`: es lo que
  -- explica por qué ese pallet dio dos vueltas, y la cola lo mira para no dársela otra vez a
  -- quien ya la soltó.
  if v_aviso is not null and v_task.assigned_to is not null then
    insert into tarea_devuelta (task_id, de_quien, por_quien, razon)
    values (p_task_id, v_task.assigned_to, auth.uid(), 'el hueco no es de su franja');
  end if;

  -- El nivel y la zona van con el destino, igual que al crear la tarea: el nivel es el
  -- portón de la franja en la cola, y la zona es por donde se filtra el trabajo.
  update task t
  set to_location_id = v_destino,
      min_level = coalesce(l.level, 0),
      zone_id = la.zone_id,
      status = case when v_aviso is null then t.status else 'READY' end,
      assigned_to = case when v_aviso is null then t.assigned_to else null end,
      assigned_at = case when v_aviso is null then t.assigned_at else null end,
      started_at = case when v_aviso is null then t.started_at else null end
  from location l join lane la on la.id = l.lane_id
  where t.id = p_task_id and l.id = v_destino;

  -- `is not distinct from` y no `=`: cuando la tarea nació sin destino, `v_antes` es null y
  -- la comparación daría null, que en la pantalla se lee como «no sé».
  return query
  select l.code, v_destino is not distinct from v_antes, v_aviso
  from location l where l.id = v_destino;
end;
$f$;

comment on function buscar_hueco_otra_vez(uuid) is
  'Vuelve a buscar destino para una tarea de guardar, en la franja de la máquina de quien '
  'pregunta, y lo aparta en el mismo golpe. Con `aviso` no nulo el hueco encontrado es de la '
  'otra franja y la tarea ya no es suya: volvió a la cola de quien sí puede hacerla.';

grant execute on function buscar_hueco_otra_vez(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. El reloj del hueco arranca cuando arranca el viaje
-- ---------------------------------------------------------------------------

/**
 * Empieza el guardado: se escanea la matrícula del pallet y la tarea queda en marcha.
 *
 * Y se le renueva el plazo al hueco. El plazo está para que un hueco apartado por un pallet
 * que nunca llega no quede muerto; desde el momento en que alguien lo tiene en los brazos
 * eso deja de aplicar, y contar desde que se asignó castigaba al que recoge una tarea que
 * estuvo esperando en la cola: llegaba al pasillo con el plazo gastado y se le podía cruzar
 * otro. El hueco sigue siendo el mismo; lo que se reinicia es el reloj.
 */
create or replace function start_putaway(p_task_id uuid, p_lpn_code text) returns task
language plpgsql security definer set search_path = public as $$
declare
  v_task task;
  v_esperado text;
begin
  select * into v_task from task where id = p_task_id;

  if not found then
    raise exception 'La tarea no existe';
  end if;

  select code into v_esperado from lpn where id = v_task.lpn_id;

  if v_task.assigned_to is distinct from auth.uid() then
    raise exception 'Esa tarea no es tuya';
  end if;
  if v_task.status not in ('ASSIGNED', 'IN_PROGRESS') then
    raise exception 'Esa tarea ya está cerrada';
  end if;
  if v_esperado is distinct from trim(p_lpn_code) then
    raise exception 'Ese no es el pallet de esta tarea. Buscas el %', v_esperado;
  end if;

  update task set status = 'IN_PROGRESS', started_at = coalesce(started_at, now())
  where id = p_task_id
  returning * into v_task;

  update location set reserved_until = now() + reserva_de_hueco()
  where reserved_by_task_id = p_task_id;

  return v_task;
end;
$$;
