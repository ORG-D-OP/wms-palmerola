/**
 * La tarea que dos devolvieron no la tomaba nadie.
 *
 * La 0123 puso la regla y la 0124 la afinó: a quien le quitaron una tarea no se le vuelve a
 * dar, **salvo que no quede nadie a quien dársela**, porque una tarea que nadie puede tomar es
 * peor que una que vuelve a quien ya la tuvo.
 *
 * Y la 0124 definió bien ese «nadie»: nadie **a quien esta cola se la daría**, que son los
 * filtros que ella misma aplica, puestos sobre el candidato. Pero se le quedó fuera justo el
 * filtro que estaba escribiendo: el de las devueltas. La cola tampoco se la daría a quien ya
 * la devolvió, y al candidato no se le preguntaba eso.
 *
 * Con dos devoluciones de dos personas, la tarea se congela. Y no es un caso raro: es el
 * normal cuando el pallet no está donde el sistema dice. El primero no lo encuentra y el jefe
 * le quita la tarea; el segundo tampoco y el jefe se la quita también. Desde ahí, al preguntar
 * el primero, la cola ve al segundo —en turno, disponible, en el andén, con el rol y la
 * máquina buenas— y contesta «sí queda alguien»: se la guarda para él. Al preguntar el
 * segundo, ve al primero y hace lo mismo. Cada uno se la está guardando al otro. La tarea se
 * queda `READY` para siempre y no sale en ninguna parte, porque una tarea en la cola es lo
 * más normal del mundo: lo raro es que lleve tres días ahí con gente al lado.
 *
 * Se arregla preguntándole al candidato lo mismo que al que pregunta. Entonces, cuando los dos
 * la devolvieron y no hay un tercero, no queda nadie de verdad y le vuelve a caer a uno —que
 * es lo que la regla quiso decir desde el principio: puede que entre las dos veces alguien
 * haya puesto el pallet donde va.
 *
 * Lo demás de `claim_next_task` queda igual, declarado desde su versión vigente (0124).
 *
 * ---------------------------------------------------------------------------------------
 *
 * Y `task_queue` gana una columna, porque la pantalla mentía.
 *
 * Cuando la cola retiene una tarea con razón —la devolviste y sí hay otro que puede—, quien
 * pregunta se queda sin nada y el último mensaje de `porQueNoHayNada` le dice «queda trabajo,
 * pero no en tu andén; cámbiate de andén». Las dos mitades son falsas: la tarea está en su
 * andén, y si se cambia la pierde de verdad. Con la columna, la pantalla puede decir lo que
 * pasa.
 */

-- ---------------------------------------------------------------------------
-- 1. Al candidato se le pregunta lo mismo que al que pregunta
-- ---------------------------------------------------------------------------

create or replace function claim_next_task(
  p_types task_type[] default null,
  p_zone_ids uuid[] default null
) returns task
language plpgsql security definer set search_path = public as $f$
declare
  v_task task;
  v_turno shift_assignment;
  v_alcance smallint;
  v_minimo smallint;
  v_flujo text;
  v_staging uuid;
  v_rol user_role;
  v_suyas task_type[];
begin
  if auth.uid() is null then
    raise exception 'Hace falta una sesión para tomar trabajo';
  end if;

  select * into v_turno
  from shift_assignment
  where profile_id = auth.uid() and ended_at is null;
  if not found then
    raise exception 'Entra a trabajo para que te toquen tareas';
  end if;
  if v_turno.paused_at is not null then
    raise exception 'Estás marcado como no disponible';
  end if;

  -- Lo que ya trae en la mano, antes que nada y antes que nadie: primero lo empezado, luego lo
  -- asignado. Va antes del portón del rango y antes del filtro por rol a propósito. Quien
  -- anda con un pallet a medio camino lo termina, trabaje hoy de lo que trabaje.
  select * into v_task
  from task t
  where t.assigned_to = auth.uid()
    and t.status in ('IN_PROGRESS', 'ASSIGNED')
    and (p_types is null or t.type = any(p_types))
    and (p_zone_ids is null or t.zone_id = any(p_zone_ids))
  order by (t.status = 'IN_PROGRESS') desc, t.assigned_at
  limit 1;
  if found then
    return v_task;
  end if;

  v_rol := rol_de_trabajo(auth.uid());
  if not es_rol_de_trabajo(v_rol) then
    raise exception 'Con tu rango no te caen tareas solas: cámbiate a auxiliar, chequeador o montacarguista y el sistema te empieza a dar trabajo';
  end if;

  v_suyas := tareas_de(v_rol);

  -- Si no es de su rol, se lo dice. Devolver «no hay nada» sería mentirle: hay de sobra, pero
  -- no es suyo.
  if cardinality(v_suyas) = 0 or (p_types is not null and not (p_types && v_suyas)) then
    if v_rol = 'chequeador' then
      raise exception 'De chequeador tu trabajo es el andén: verificar lo que entra y lo que sale. Meter y sacar producto les toca a los auxiliares y a los montacarguistas';
    end if;
    raise exception 'Trabajando de % no te caen esas tareas', v_rol;
  end if;

  v_alcance := alcance_de(auth.uid());
  v_minimo := nivel_minimo_de(auth.uid());
  v_flujo := flujo_de(auth.uid());

  if v_turno.dock_door_id is not null then
    select l.id into v_staging
    from location l
    join dock_door d on d.id = v_turno.dock_door_id
    where l.code = 'STG-' || d.code;
  end if;

  update task t
  set status = 'ASSIGNED', assigned_to = auth.uid(), assigned_at = now()
  where t.id = (
    select c.id
    from task c
    where c.status = 'READY'
      and c.type = any(v_suyas)
      and (p_types is null or c.type = any(p_types))
      and (p_zone_ids is null or c.zone_id = any(p_zone_ids))
      -- Llegar es condición de todos: a nadie se le manda a un nivel que no alcanza.
      and coalesce(c.min_level, 0) <= v_alcance
      -- Y mover un pallet es cosa de la máquina: el de piso sólo piso, el de rack sólo rack.
      -- Contar queda fuera a propósito: no es tarea de máquina, es de los ojos, así que ahí
      -- sigue bastando con llegar.
      and (c.type = 'COUNT' or coalesce(c.min_level, 0) >= v_minimo)
      and (v_flujo = 'BOTH' or c.flow is null or c.flow = v_flujo)
      and (
        v_staging is null
        or c.type not in ('PUTAWAY', 'PICK')
        or v_staging in (c.from_location_id, c.to_location_id)
      )
      -- Y no se le devuelve lo que ya le quitaron. Quien devolvió una tarea es quien no la
      -- pudo hacer —el pallet no estaba, o no era ése—, así que dársela otra vez es mandarlo
      -- al mismo callejón y obligar al jefe a sacarlo dos veces.
      and (
        not exists (
          select 1 from tarea_devuelta td
          where td.task_id = c.id and td.de_quien = auth.uid()
        )
        -- Salvo que no quede nadie a quien dársela: una tarea que nadie puede tomar es peor
        -- que una que vuelve a quien ya la tuvo.
        --
        -- «Nadie» es nadie **a quien esta cola se la daría**, y eso son los filtros que ella
        -- misma aplica más arriba, puestos sobre el candidato: que su rol de hoy reciba
        -- tareas, que reciba las de este tipo, que alcance el nivel, que la máquina sea la de
        -- esa altura, que esté del lado de la operación que toca, y el andén. **Y que no la
        -- haya devuelto él también**, que es el que faltaba: a él tampoco se la daría, así que
        -- contarlo era guardarle la tarea a quien no la va a recibir.
        or not exists (
          select 1
          from shift_assignment sa
          where sa.ended_at is null
            and sa.paused_at is null
            and sa.profile_id <> auth.uid()
            and es_rol_de_trabajo(rol_de_trabajo(sa.profile_id))
            and c.type = any(tareas_de(rol_de_trabajo(sa.profile_id)))
            and coalesce(c.min_level, 0) <= alcance_de(sa.profile_id)
            and (
              c.type = 'COUNT'
              or coalesce(c.min_level, 0) >= nivel_minimo_de(sa.profile_id)
            )
            and (
              flujo_de(sa.profile_id) = 'BOTH'
              or c.flow is null
              or c.flow = flujo_de(sa.profile_id)
            )
            and not exists (
              select 1 from tarea_devuelta td
              where td.task_id = c.id and td.de_quien = sa.profile_id
            )
            and (
              sa.dock_door_id is null
              or exists (
                select 1
                from location l
                join dock_door d on d.id = sa.dock_door_id and l.code = 'STG-' || d.code
                where l.id in (c.from_location_id, c.to_location_id)
              )
            )
        )
      )
    order by c.priority desc, c.created_at
    limit 1
    for update skip locked
  )
  returning t.* into v_task;

  return v_task;
end;
$f$;

grant execute on function claim_next_task to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Y la cola dice si la tarea que queda es la que devolviste
-- ---------------------------------------------------------------------------
--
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
    ) as devuelta_por_mi
  from task t
  where t.status = 'READY';
