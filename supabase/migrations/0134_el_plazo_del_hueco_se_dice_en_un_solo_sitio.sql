-- El plazo del hueco apartado se dice en un solo sitio, y sirve para algo
--
-- Un hueco se aparta con vencimiento, `location.reserved_until`, para que un pallet que nunca
-- llega no deje la posición muerta. Pero ese plazo **no lo leía nadie**: lo escriben
-- `receive_pallet`, `buscar_hueco_otra_vez` y `reordenar`, y ninguna consulta lo miraba. El
-- motor descartaba por `reserved_by_task_id is not null` y el vencimiento le daba igual, así
-- que un hueco apartado no se soltaba nunca por tiempo: sólo al hacerse o cancelarse la
-- tarea. Si el pallet se quedaba varado en el andén, su hueco quedaba secuestrado para
-- siempre, y en el mapa se veía apartado durante días.
--
-- Aquí se cierra el círculo, en tres partes.
--
-- Robar un hueco vencido no atropella a nadie: `complete_putaway` ya se niega a cerrar sobre
-- una posición apartada para otra tarea —«La posición % está apartada para otra tarea»— y
-- quien se lo encuentre tiene el botón de buscar hueco otra vez, que es para exactamente eso.

-- ---------------------------------------------------------------------------
-- 1. El motor deja de ver apartado lo que ya venció
-- ---------------------------------------------------------------------------

create or replace function suggest_putaway_location(
  p_product_id uuid,
  p_lot text default null,
  p_expiry date default null,
  p_max_level smallint default null,
  p_min_level smallint default null
) returns uuid
language sql stable security definer set search_path = public as $f$
  with estiba as (
    select total_weight_kg as peso
    from pallet_config
    where product_id = p_product_id and is_default
    limit 1
  ),
  clase as materialized (select clase_abc(p_product_id) as c),
  grupo as materialized (
    select grupo_del_producto(p_product_id) as g,
           (select bool_or(segrega_no_alimento) from site) as separa
  ),
  ajeno as materialized (
    select distinct ol.carril
    from stock otro
    join location ol on ol.id = otro.location_id
    where otro.qty_base > 0
      and (otro.product_id <> p_product_id or otro.lot is distinct from p_lot)
  ),
  en_camino as materialized (
    select distinct ol.carril
    from location ol
    join task t on t.id = ol.reserved_by_task_id
    where t.status not in ('DONE', 'CANCELLED')
      and ol.reserved_until >= now()
      and (t.product_id is distinct from p_product_id or t.lot is distinct from p_lot)
  )
  select l.id
  from location l
  join lane la on la.id = l.lane_id
  join location_usage u on u.code = l.usage_code
  join location_area lar on lar.location_id = l.id and lar.valid_to is null
  join area a on a.id = lar.area_id
  join area_type tp on tp.code = a.type_code
  left join stock s on s.location_id = l.id and s.qty_base > 0
  left join estiba e on true
  cross join clase
  cross join grupo
  where l.retired_at is null
    and l.status = 'available'
    and (l.reserved_by_task_id is null or l.reserved_until < now())
    and u.holds_product
    and a.is_active
    and not tp.is_virtual
    and a.code = 'ALMACEN'
    and (p_max_level is null or coalesce(l.level, 0) <= p_max_level)
    and (p_min_level is null or coalesce(l.level, 0) >= p_min_level)
    and (l.max_weight_kg is null or e.peso is null or e.peso <= l.max_weight_kg)
    and (not grupo.separa or l.grupo is null or l.grupo = grupo.g)
    and pallets_que_caben(l.id, p_product_id) > 0
    and not exists (select 1 from ajeno where ajeno.carril = l.carril)
    and not exists (select 1 from en_camino where en_camino.carril = l.carril)
  order by
    (s.product_id is not null) desc,
    coalesce(l.level, 0),
    l.pick_sequence * case when clase.c = 'C' then -1 else 1 end nulls last,
    l.code
  limit 1;
$f$;

comment on function suggest_putaway_location(uuid, text, date, smallint, smallint) is
  'Dónde va este pallet. `p_max_level` y `p_min_level` son la franja de la máquina de quien '
  'va a hacer el viaje, los dos nulos por omisión: el recibo busca en toda la bodega porque '
  'el pallet que entra todavía no es de nadie, y quien ya trae la tarea en la mano pide su '
  'franja. Sin suelo el orden prefiere el nivel más bajo y devuelve piso siempre. Un hueco '
  'apartado cuyo plazo ya venció vuelve a estar libre: lo aparta de nuevo quien lo pida.';

grant execute on function suggest_putaway_location(uuid, text, date, smallint, smallint)
  to authenticated;

-- ---------------------------------------------------------------------------
-- 2. El plazo se dice en un solo sitio
-- ---------------------------------------------------------------------------
--
-- La 0131 sacó el plazo del código y lo puso en `site.hold_location_minutes`, que se lee con
-- `reserva_de_hueco()`. Pero sólo cambió `receive_pallet`: `buscar_hueco_otra_vez` se quedó
-- con su `now() + interval '2 hours'` escrito a mano, porque la 0129 la estaba reescribiendo
-- entera al mismo tiempo y el cambio se habría perdido. Con la parte 1 eso deja de ser un
-- detalle: el día que se cambie el parámetro, los huecos apartados desde la pantalla de
-- guardar vencerían a otra hora que los apartados al recibir.

drop function if exists buscar_hueco_otra_vez(uuid);

/**
 * Vuelve a preguntarle al motor dónde va este pallet, y aparta el hueco.
 *
 * Es la salida de la tarea que nació sin destino: cuando al recibir no había hueco, nadie
 * volvía a mirar. Sirve igual para la que lo tiene y ya no vale —porque el hueco se llenó
 * por otro lado— y no le quita el trabajo a nadie: el pallet, el lote y el vencimiento son
 * los de la tarea.
 *
 * La franja es la de la máquina de quien pregunta, igual que en la cola y en `reordenar`: el
 * de piso sólo a piso y el de rack sólo a rack.
 *
 * Si en su franja no hay y en la otra sí, se le aparta ése y la tarea vuelve a la cola de la
 * franja que le toca, con el aviso en `aviso`. Si no hay en ninguna, se levanta excepción y
 * la tarea se queda como estaba: devolver null dejaría a la pantalla diciendo «listo» sin
 * haber cambiado nada.
 */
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

  v_destino := suggest_putaway_location(
    v_task.product_id, v_task.lot, v_task.expiry_date, v_max, v_min
  );

  -- En su franja no hay. ¿Y en la otra? La pregunta vale la pena: la respuesta es la
  -- diferencia entre cambiar la tarea de cola y dejar el pallet varado en el andén.
  if v_destino is null then
    v_destino := suggest_putaway_location(v_task.product_id, v_task.lot, v_task.expiry_date);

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

  update location set reserved_by_task_id = null, reserved_until = null
  where reserved_by_task_id = p_task_id;

  update location
  set reserved_by_task_id = p_task_id, reserved_until = now() + reserva_de_hueco()
  where id = v_destino;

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
  'pregunta. Con `aviso` no nulo el hueco encontrado es de la otra franja y la tarea ya no es '
  'suya: volvió a la cola de quien sí puede hacerla.';

grant execute on function buscar_hueco_otra_vez(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Los huecos que guardaba una tarea que ya no existe
-- ---------------------------------------------------------------------------
--
-- 14 posiciones apartadas por tareas canceladas el 24 y el 25 de noviembre, con la razón
-- «Bodega vaciada para sembrar la existencia». `cancelar_guardado` suelta el hueco desde la
-- 0119, así que esto es residuo de haber vaciado la bodega por fuera de la aplicación, no un
-- agujero de los flujos. La parte 1 las habría soltado igual al vencer, pero sin tarea viva
-- detrás no tienen por qué seguir marcadas ni un minuto más.

update location
set reserved_by_task_id = null, reserved_until = null
where reserved_by_task_id in (
  select id from task where status in ('DONE', 'CANCELLED')
);
