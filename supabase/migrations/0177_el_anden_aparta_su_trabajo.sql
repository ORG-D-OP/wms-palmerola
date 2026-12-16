/**
 * El andén aparta su trabajo para quien está parado en él.
 *
 * Medido antes de tocar nada, con cuatro montacarguistas en «toda la bodega», uno parado en el
 * andén 9 y cuatro pallets bajados en el 9: **los cuatro sueltos se llevaron los cuatro pallets
 * y el que estaba parado ahí se quedó sin nada**. El filtro del andén sólo mira al que recibe
 * —`v_staging is null` da por buena cualquier tarea—, así que pararse restringe y nunca aparta:
 * el parado competía en desventaja por el trabajo de su propio andén, que es lo contrario de
 * para qué se le para ahí.
 *
 * La regla que pidió José: **si todos andan por toda la bodega, a todos les cae; en cuanto
 * alguien está parado en un andén, el trabajo de ese andén es suyo y de los que estén ahí.**
 *
 * ## Por qué «de los que puedan», y no «de los que estén»
 *
 * Literalmente «los que estén parados en el andén» dejaría el camión tirado el primer día. **El
 * chequeador también se para en su andén** —es como escoge qué camión trabaja— y
 * `tareas_de('chequeador')` es sólo `COUNT`: a él no le caen `PUTAWAY` ni `PICK` jamás. Con un
 * chequeador como único parado en el 9, los pallets no serían de nadie.
 *
 * Así que «parado ahí» quiere decir **parado ahí y capaz de hacer esa tarea**: su rol de hoy
 * recibe ese tipo, es de su oficio, alcanza el nivel, la máquina es la de esa altura, está del
 * lado de la operación que toca y no la devolvió él. Es la misma vara que ya usaba la escotilla
 * de «nadie más a quien dársela» de la 0141, y por eso sale de ahí a una función: estaba escrita
 * una vez y ahora hacía falta dos, que es de donde salen las diferencias que nadie ve
 * —`marchamo_usado_en` en la 0169 se hizo por lo mismo—.
 *
 * ## Lo que esto cuesta, dicho claro
 *
 * **Es reserva estricta, por decisión de José.** Si el parado agarra un pallet y se va al fondo,
 * los que el chequeador baje mientras tanto **se quedan esperándolo** aunque haya cuatro
 * montacarguistas sin nada que hacer. Con un chequeador bajando de uno en uno eso no se nota
 * —cuando aparece el pallet, el parado está libre—, y se nota cuando se amontonan.
 *
 * Si algún día estorba, la válvula es una línea: añadirle a `puede_con_la_tarea` que no tenga ya
 * una tarea en la mano. Entonces el andén se abre a los demás en cuanto su dueño está ocupado.
 * No se pone hoy porque lo que se pidió es que el trabajo del andén sea del que está ahí.
 *
 * ## Lo que no cambia
 *
 * El que **sí** está parado en un andén sigue viendo sólo el suyo: ese filtro ya estaba y no se
 * toca. Lo que se añade mira al revés, al que anda suelto. Y sólo mira `PUTAWAY` y `PICK`, que
 * son las que pasan por un andén; contar no se aparta.
 */

-- ---------------------------------------------------------------------------------------
-- La vara de «éste puede con esta tarea», en un solo sitio
-- ---------------------------------------------------------------------------------------

/**
 * Si a esta persona, tal como está trabajando hoy, esta cola le daría esta tarea.
 *
 * Son los mismos filtros que `claim_next_task` se aplica a sí misma, puestos sobre otra
 * persona. No mira el andén a propósito: el andén es la otra mitad y vive en
 * `es_del_anden_de`, porque las dos preguntas se hacen por separado.
 */
create or replace function puede_con_la_tarea(p_profile_id uuid, p_task_id uuid)
returns boolean
language sql
stable
set search_path to 'public'
as $$
  select exists (
    select 1
    from task t
    join shift_assignment sa
      on sa.profile_id = p_profile_id and sa.ended_at is null and sa.paused_at is null
    where t.id = p_task_id
      and es_rol_de_trabajo(rol_de_trabajo(p_profile_id))
      and t.type = any(tareas_de(rol_de_trabajo(p_profile_id)))
      and es_de_mi_oficio(rol_de_trabajo(p_profile_id), t.type, t.full_pallet)
      and llega_a_la_tarea(t.type, t.full_pallet, t.min_level, alcance_de(p_profile_id))
      and es_de_la_maquina(t.type, t.full_pallet, t.min_level, nivel_minimo_de(p_profile_id))
      and (
        flujo_de(p_profile_id) = 'BOTH'
        or t.flow is null
        or t.flow = flujo_de(p_profile_id)
      )
      and not exists (
        select 1 from tarea_devuelta td
        where td.task_id = p_task_id and td.de_quien = p_profile_id
      )
  );
$$;

comment on function puede_con_la_tarea(uuid, uuid) is
  'Si la cola de tareas le daria esta tarea a esta persona, por su rol de hoy, su oficio, su '
  'alcance, su maquina y su lado de la operacion. No mira el anden: eso es es_del_anden_de.';

/**
 * Si el andén por el que pasa esta tarea tiene dueño.
 *
 * Tiene dueño cuando hay alguien con turno abierto parado ahí que podría hacerla. Se pregunta
 * sólo desde el que anda por toda la bodega: el que está parado en un andén ya quedó limitado a
 * lo suyo por el filtro de siempre, y si ese andén es el suyo entonces el dueño es él.
 */
create or replace function anden_apartado(p_task_id uuid)
returns boolean
language sql
stable
set search_path to 'public'
as $$
  select exists (
    select 1
    from task t
    join location l on l.id in (t.from_location_id, t.to_location_id)
    join dock_door d on l.code = 'STG-' || d.code
    join shift_assignment sa on sa.dock_door_id = d.id and sa.ended_at is null
    where t.id = p_task_id
      and t.type in ('PUTAWAY', 'PICK')
      and puede_con_la_tarea(sa.profile_id, p_task_id)
  );
$$;

comment on function anden_apartado(uuid) is
  'Si el anden por el que pasa esta tarea tiene a alguien parado que pueda hacerla. Se pregunta '
  'desde el que anda por toda la bodega, para no quitarle el trabajo al que esta parado ahi.';

-- ---------------------------------------------------------------------------------------
-- La cola
-- ---------------------------------------------------------------------------------------

create or replace function claim_next_task(
  p_types task_type[] default null,
  p_zone_ids uuid[] default null
)
returns task
language plpgsql
security definer
set search_path to 'public'
as $$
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
      -- El oficio: las cajas son del auxiliar y los pallets completos del montacarguista.
      and es_de_mi_oficio(v_rol, c.type, c.full_pallet)
      -- Llegar es condición de todos: a nadie se le manda a un nivel que no alcanza.
      and llega_a_la_tarea(c.type, c.full_pallet, c.min_level, v_alcance)
      -- Y mover un pallet es cosa de la máquina: el de piso sólo piso, el de rack sólo rack.
      and es_de_la_maquina(c.type, c.full_pallet, c.min_level, v_minimo)
      and (v_flujo = 'BOTH' or c.flow is null or c.flow = v_flujo)
      and (
        v_staging is null
        or c.type not in ('PUTAWAY', 'PICK')
        or v_staging in (c.from_location_id, c.to_location_id)
      )
      -- Y al revés: el que anda por toda la bodega no le quita el trabajo al que está parado
      -- en el andén. Mientras ahí haya alguien que pueda con la tarea, es suya. Si no hay
      -- nadie parado, o el que está no puede con ella, vuelve a ser de todos.
      and (
        v_staging is not null
        or c.type not in ('PUTAWAY', 'PICK')
        or not anden_apartado(c.id)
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
        -- «Nadie» es nadie **a quien esta cola se la daría**: que su rol de hoy reciba tareas,
        -- que reciba las de este tipo, que sea de su oficio, que alcance el nivel, que la
        -- máquina sea la de esa altura, que esté del lado de la operación que toca, que no la
        -- haya devuelto él también, y el andén. Todo eso vive ahora en `puede_con_la_tarea` y
        -- en `es_del_anden_de`: estaba escrito aquí a mano y ahora hace falta en dos sitios.
        or not exists (
          select 1
          from shift_assignment sa
          where sa.ended_at is null
            and sa.profile_id <> auth.uid()
            and puede_con_la_tarea(sa.profile_id, c.id)
            and es_del_anden_de(sa.profile_id, c.type, c.from_location_id, c.to_location_id)
        )
      )
    -- La que él devolvió, de última. Entra en la lista sólo cuando no queda nadie más a
    -- quien dársela, y eso está bien, pero estaba saliendo **la primera**: con doscientas
    -- órdenes libres en el andén, el que soltaba una la veía volver en el mismo clic. Si hay
    -- otra cosa que hacer, se le da la otra cosa.
    order by
      exists (
        select 1 from tarea_devuelta td
        where td.task_id = c.id and td.de_quien = auth.uid()
      ),
      c.priority desc, c.created_at
    limit 1
    for update skip locked
  )
  returning t.* into v_task;

  return v_task;
end;
$$;
