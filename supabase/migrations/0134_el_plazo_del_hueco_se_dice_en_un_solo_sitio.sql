-- Cuánto se le guarda un hueco a un pallet: una sola voz, y ningún hueco apartado de más
--
-- La 0131 sacó el plazo del código y lo puso en `site.hold_location_minutes`, que se lee con
-- `reserva_de_hueco()`. Pero sólo cambió `receive_pallet`: `buscar_hueco_otra_vez` se quedó
-- con su `now() + interval '2 hours'` escrito a mano, porque la 0129 la estaba reescribiendo
-- entera al mismo tiempo y el cambio se habría perdido.
--
-- Hoy los dos dicen lo mismo, 120 minutos, así que no se nota. Se notaría el día que se
-- cambie el parámetro: el hueco apartado al recibir el camión se soltaría al plazo nuevo y el
-- apartado desde la pantalla de guardar seguiría aguantando dos horas, sin que nada lo diga.
--
-- Y de paso se sueltan los huecos que quedaron apartados por tareas que ya murieron. Son 14
-- posiciones que vienen de vaciar la bodega para sembrar la existencia, el 24 y el 25 de
-- noviembre: la tarea quedó cancelada y el hueco se quedó marcado. En el mapa se ven
-- apartadas y el motor no las ofrece, así que son huecos muertos.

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
-- Los huecos que guardaba una tarea que ya no existe
-- ---------------------------------------------------------------------------

update location
set reserved_by_task_id = null, reserved_until = null
where reserved_by_task_id in (
  select id from task where status in ('DONE', 'CANCELLED')
);
