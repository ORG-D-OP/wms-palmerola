/**
 * Surtir son dos trabajos distintos, y la cola los repartía como si fueran uno.
 *
 * En la bodega está dicho desde siempre: **las cajas las sacan los auxiliares y los pallets
 * completos los mueven los montacarguistas**. Nadie baja de un montacargas a romper el
 * emplayado de un pallet para contar dos cajas, y nadie se lleva un pallet de 1,200 unidades
 * a pie. El sistema no sabía nada de eso: `claim_next_task` filtra por rol —y ahí sólo el
 * chequeador es distinto—, por nivel y por máquina, así que al montacarguista de piso le
 * caían las mismas tareas de dos cajas que al auxiliar. Visto a clic en el acto 2 del guion:
 * al montacarguista le salió «saca 2 cajas» tres veces.
 *
 * El oficio de una tarea de surtido **no se decide al repartirla: se sabe al crearla**.
 * `apartar_linea` tiene dos pasadas y son exactamente las dos: la primera se lleva pallets
 * enteros del almacén sin partir ninguno, y la segunda saca cajas de las caras de picking. Lo
 * único que faltaba era que la tarea lo dijera, así que lo dice: `task.full_pallet`.
 *
 * Con eso el reparto queda con dos cortes que no se pisan:
 *
 * - **El oficio** —de aquí— dice si la tarea es de pallet o de cajas.
 * - **La máquina** —desde la 0107, por `min_level`— dice si es de piso o de rack.
 *
 * Así que un pallet del nivel 2 sólo le cae al montacarguista de rack y uno del piso sólo al
 * de piso.
 *
 * Y con eso sale a la luz una tercera regla que hasta hoy no hacía falta escribir: **sacar
 * cajas de una cara no pide máquina**. Las caras de picking están en dos sitios y nada más
 * —medido hoy: 198 en el suelo y 304 en el nivel de abajo del rack, ninguna más arriba—, y a
 * las dos se llega con la mano. Pero el reparto mide la altura con el alcance del equipo, y
 * el del que anda a pie es cero: sin esto, las 172 caras de rack que hoy tienen producto se
 * quedarían sin nadie que las pueda surtir —el auxiliar no «alcanza» el nivel 1 y el
 * montacarguista ya no hace cajas—. Así que una orden de cajas deja de medirse con la
 * máquina, igual que contar, y se mide contra hasta dónde llega una mano: `site.hand_pick_level`.
 *
 * Lo que **no** cambia: guardar. Un guardado es siempre un pallet entero y hoy le puede caer
 * a un auxiliar. Es la misma regla y habría que aplicarla ahí también, pero eso toca el acto 1
 * del guion la víspera de la demostración, así que se decide aparte.
 */

-- ---------------------------------------------------------------------------
-- 1. La tarea dice si el pallet va entero
-- ---------------------------------------------------------------------------

alter table task add column if not exists full_pallet boolean not null default false;

comment on column task.full_pallet is
  'El pallet se va entero: no hay emplayado que romper ni nada que contar. Decide a qué '
  'oficio le cae una tarea de surtido.';

/**
 * Lo que ya está repartido se marca por el área de donde sale, que es la misma frontera.
 *
 * Del área `ALMACEN` sólo salen pallets completos —`apartar_linea` no parte ninguno ahí— y de
 * `PICKING` sólo salen cajas. Así que el área del origen dice lo mismo que la columna, sin
 * tener que adivinar nada mirando el saldo, que además ya no existe para las que están hechas.
 */
update task t
set full_pallet = true
where t.type = 'PICK'
  and exists (
    select 1
    from location_area la
    join area a on a.id = la.area_id
    where la.location_id = t.from_location_id
      and la.valid_to is null
      and a.code = 'ALMACEN'
  );

-- ---------------------------------------------------------------------------
-- 2. A qué oficio le toca
-- ---------------------------------------------------------------------------

/**
 * Si esa tarea es del oficio con el que esa persona está trabajando hoy.
 *
 * Es el rol **del turno**, no el rango: el auxiliar que entró de montacarguista se lleva
 * pallets. Y sólo manda en el surtido: guardar, contar, reabastecer y reordenar le caen a
 * cualquiera que camine la bodega, como hasta ahora.
 */
create or replace function es_de_mi_oficio(
  p_rol user_role,
  p_type task_type,
  p_full_pallet boolean
) returns boolean
language sql immutable set search_path = public as $f$
  select case
    when p_type <> 'PICK' then true
    when coalesce(p_full_pallet, false) then p_rol = 'montacargista'
    else p_rol = 'auxiliar'
  end;
$f$;

comment on function es_de_mi_oficio is
  'Las cajas las sacan los auxiliares y los pallets completos los montacarguistas. Fuera del '
  'surtido no manda: devuelve verdadero.';

grant execute on function es_de_mi_oficio to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Y hasta dónde llega una mano
-- ---------------------------------------------------------------------------

alter table site add column if not exists hand_pick_level smallint not null default 1;

alter table site drop constraint if exists site_hand_pick_ck;
alter table site add constraint site_hand_pick_ck check (hand_pick_level between 0 and 12);

comment on column site.hand_pick_level is
  'Hasta qué nivel se saca una caja con la mano, sin máquina. Es donde pueden estar las caras '
  'de picking: aquí, el suelo y el nivel de abajo del rack.';

/** El nivel más alto del que se saca una caja sin máquina. */
create or replace function nivel_a_mano() returns smallint
language sql stable set search_path = public as $f$
  select coalesce(min(hand_pick_level), 1::smallint) from site;
$f$;

grant execute on function nivel_a_mano to authenticated;

/**
 * Si llega a la altura de esa tarea.
 *
 * Escrito una vez y leído en los dos sitios que tienen que decir lo mismo: el reparto y la
 * cola que le explica a la persona por qué no le cayó nada. Si se separan, la pantalla le
 * cuenta una cosa y la cola hace otra.
 */
create or replace function llega_a_la_tarea(
  p_type task_type,
  p_full_pallet boolean,
  p_min_level smallint,
  p_alcance smallint
) returns boolean
language sql stable set search_path = public as $f$
  select coalesce(p_min_level, 0) <= case
    -- Las cajas se sacan de una cara, y a una cara se llega con la mano.
    when p_type = 'PICK' and not coalesce(p_full_pallet, false) then nivel_a_mano()
    else p_alcance
  end;
$f$;

grant execute on function llega_a_la_tarea to authenticated;

/**
 * Si la altura de esa tarea es la de su máquina: el de piso sólo piso, el de rack sólo rack.
 *
 * Contar queda fuera desde la 0107 —no es trabajo de máquina, es de los ojos— y ahora también
 * sacar cajas, que es de la mano. Lo que mide la máquina es mover un pallet.
 */
create or replace function es_de_la_maquina(
  p_type task_type,
  p_full_pallet boolean,
  p_min_level smallint,
  p_minimo smallint
) returns boolean
language sql immutable set search_path = public as $f$
  select p_type = 'COUNT'
      or (p_type = 'PICK' and not coalesce(p_full_pallet, false))
      or coalesce(p_min_level, 0) >= p_minimo;
$f$;

grant execute on function es_de_la_maquina to authenticated;

-- ---------------------------------------------------------------------------
-- 4. El reparto
-- ---------------------------------------------------------------------------

/**
 * `claim_next_task` declarada desde su versión vigente (0141). Lo único que se le añade es el
 * oficio, en los dos sitios donde hace falta: el filtro del que pide, y el «no queda nadie a
 * quien dársela» que decide si se le puede devolver una tarea que él mismo soltó. Si ahí no
 * se mirara, la cola le guardaría a un auxiliar una tarea de pallet que ningún auxiliar va a
 * recibir nunca.
 */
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
        -- tareas, que reciba las de este tipo, que sea de su oficio, que alcance el nivel, que
        -- la máquina sea la de esa altura, que esté del lado de la operación que toca, y el
        -- andén. **Y que no la haya devuelto él también**: a él tampoco se la daría, así que
        -- contarlo era guardarle la tarea a quien no la va a recibir.
        or not exists (
          select 1
          from shift_assignment sa
          where sa.ended_at is null
            and sa.paused_at is null
            and sa.profile_id <> auth.uid()
            and es_rol_de_trabajo(rol_de_trabajo(sa.profile_id))
            and c.type = any(tareas_de(rol_de_trabajo(sa.profile_id)))
            and es_de_mi_oficio(rol_de_trabajo(sa.profile_id), c.type, c.full_pallet)
            and llega_a_la_tarea(
              c.type, c.full_pallet, c.min_level, alcance_de(sa.profile_id)
            )
            and es_de_la_maquina(
              c.type, c.full_pallet, c.min_level, nivel_minimo_de(sa.profile_id)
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
$f$;

-- ---------------------------------------------------------------------------
-- 5. Y la cola lo explica
-- ---------------------------------------------------------------------------

/**
 * `task_queue` gana las dos columnas al final —`create or replace view` no deja meterlas en
 * medio—: si la tarea es de pallet entero y si es del oficio de quien mira. Hacen falta las
 * dos porque las dos razones se cuentan al revés una de la otra: al montacarguista lo que le
 * sobra son cajas, y al auxiliar lo que le sobra son pallets.
 *
 * Y `al_alcance` y `de_mi_equipo` pasan por las mismas funciones que el reparto, para que la
 * pantalla no le diga a un auxiliar que una cara del nivel 1 «está muy alta» cuando la cola
 * se la va a dar.
 */
create or replace view task_queue as
  select
    t.id, t.type, t.status, t.priority, t.min_level, t.flow, t.created_at,
    t.product_id, t.qty_base, t.from_location_id, t.to_location_id,
    llega_a_la_tarea(t.type, t.full_pallet, t.min_level, alcance_de(auth.uid()))
      as al_alcance,
    flujo_de(auth.uid()) in ('BOTH', coalesce(t.flow, flujo_de(auth.uid()))) as de_mi_flujo,
    es_de_la_maquina(t.type, t.full_pallet, t.min_level, nivel_minimo_de(auth.uid()))
      as de_mi_equipo,
    exists (
      select 1 from tarea_devuelta td
      where td.task_id = t.id and td.de_quien = auth.uid()
    ) as devuelta_por_mi,
    es_del_anden_de(auth.uid(), t.type, t.from_location_id, t.to_location_id) as en_mi_anden,
    t.full_pallet,
    es_de_mi_oficio(rol_de_trabajo(auth.uid()), t.type, t.full_pallet) as de_mi_oficio
  from task t
  where t.status = 'READY';

-- ---------------------------------------------------------------------------
-- 6. Y la tarea nace diciendo lo que es
-- ---------------------------------------------------------------------------

/**
 * `apartar_linea` declarada desde su versión vigente (0118). Lo único que cambia es que cada
 * pasada marca lo que arma: la del almacén, pallets enteros; la de picking, cajas. La tarea
 * que se reutiliza para no hacer dos viajes al mismo pallet de picking se busca además con
 * `not full_pallet`, que no puede fallar hoy —ninguna del almacén está en picking— pero deja
 * dicho que una de pallet no se engorda con cajas.
 */
create or replace function apartar_linea(p_order_line_id uuid) returns integer
language plpgsql security definer set search_path = public as $f$
declare
  v_line order_line;
  v_destino uuid;
  v_falta numeric;
  v_toma numeric;
  v_task uuid;
  v_tareas integer := 0;
  s record;
begin
  select * into v_line from order_line where id = p_order_line_id;
  if not found then
    raise exception 'Esa línea del pedido no existe';
  end if;

  select l.id into v_destino
  from sales_order o
  join dock_door d on d.id = o.dock_door_id
  join location l on l.code = 'STG-' || d.code
  where o.id = v_line.order_id;

  if v_destino is null then
    raise exception 'El pedido necesita un andén de carga';
  end if;

  v_falta := v_line.qty_base
    - coalesce((select sum(a.qty_base) from allocation a where a.order_line_id = v_line.id), 0);

  if v_falta <= 0 then
    return 0;
  end if;

  -- Primera pasada: pallets enteros de almacén, sin partir ninguno. Son del montacarguista.
  for s in
    select st.id, st.location_id, st.lot, st.expiry_date, st.lpn_id, st.qty_base as libre,
           coalesce(lo.level, 0) as nivel
    from stock st
    join location lo on lo.id = st.location_id
    join location_usage u on u.code = lo.usage_code
    join location_area lar on lar.location_id = lo.id and lar.valid_to is null
    join area a on a.id = lar.area_id
    where st.product_id = v_line.product_id
      and st.qty_allocated = 0
      and st.qty_base > 0
      and st.lpn_id is not null
      and a.code = 'ALMACEN'
      and u.holds_product
      and a.is_active
      and not vence_demasiado_pronto(st.expiry_date)
    order by st.expiry_date nulls last, lo.depth_index, coalesce(lo.level, 0), lo.code
  loop
    exit when v_falta <= 0;
    continue when s.libre > v_falta;

    update stock set qty_allocated = qty_base where id = s.id;

    insert into task (
      type, product_id, qty_base, packaging_level_id, lpn_id, lot, expiry_date,
      from_location_id, to_location_id, priority, min_level, flow, full_pallet
    )
    values (
      'PICK', v_line.product_id, s.libre, v_line.packaging_level_id, s.lpn_id, s.lot,
      s.expiry_date, s.location_id, v_destino, 200, s.nivel, 'OUTBOUND', true
    )
    returning id into v_task;

    insert into allocation (order_line_id, stock_id, qty_base, task_id)
    values (v_line.id, s.id, s.libre, v_task);

    v_falta := v_falta - s.libre;
    v_tareas := v_tareas + 1;
  end loop;

  -- Segunda pasada: lo que ya no llena un pallet sale de picking, y sólo de picking. Son del
  -- auxiliar: se cuentan cajas y se sacan a mano.
  for s in
    select st.id, st.location_id, st.lot, st.expiry_date, st.lpn_id,
           st.qty_base - st.qty_allocated as libre,
           coalesce(lo.level, 0) as nivel
    from stock st
    join location lo on lo.id = st.location_id
    join location_usage u on u.code = lo.usage_code
    join location_area lar on lar.location_id = lo.id and lar.valid_to is null
    join area a on a.id = lar.area_id
    where st.product_id = v_line.product_id
      and st.qty_base > st.qty_allocated
      and u.holds_product
      and a.code = 'PICKING'
      and a.is_active
      and not vence_demasiado_pronto(st.expiry_date)
    order by
      st.expiry_date nulls last,
      lo.depth_index,
      lo.pick_sequence nulls last,
      lo.code
  loop
    exit when v_falta <= 0;

    v_task := null;
    v_toma := least(v_falta, s.libre);
    update stock set qty_allocated = qty_allocated + v_toma where id = s.id;

    /*
      ¿Ya hay una tarea de este camión que salga de este mismo pallet?

      El ZRDT trae una línea por cliente, así que un camión puede pedir veintiuna veces el
      mismo producto; si las veintiuna salen del mismo pallet de picking, veintiuna tareas son
      veintiún viajes a la misma posición a sacar un puñado de cajas cada vez. La tarea se
      reutiliza y se le suma la cantidad: un viaje, el total junto, y cada línea conserva su
      apartado, que es lo que la hoja del chequeador enseña.

      Sólo si está **READY y sin dueño**: una que alguien ya tomó o empezó lleva una cantidad
      que esa persona está contando, y cambiársela por detrás es mandarla a buscar cajas que
      no sabe que le pidieron. Y sólo dentro del mismo camión, porque el destino es el andén
      de ese camión y juntar dos camiones sería cargar el de al lado.
    */
    select t.id into v_task
    from task t
    where t.type = 'PICK'
      and t.status = 'READY'
      and t.assigned_to is null
      and not t.full_pallet
      and t.product_id = v_line.product_id
      and t.from_location_id = s.location_id
      and t.to_location_id = v_destino
      and t.lpn_id is not distinct from s.lpn_id
      and t.lot is not distinct from s.lot
      and t.expiry_date is not distinct from s.expiry_date
      and t.packaging_level_id is not distinct from v_line.packaging_level_id
      and exists (
        select 1 from allocation a
        join order_line ol on ol.id = a.order_line_id
        where a.task_id = t.id and ol.order_id = v_line.order_id
      )
    limit 1;

    if v_task is null then
      insert into task (
        type, product_id, qty_base, packaging_level_id, lpn_id, lot, expiry_date,
        from_location_id, to_location_id, priority, min_level, flow, full_pallet
      )
      values (
        'PICK', v_line.product_id, v_toma, v_line.packaging_level_id, s.lpn_id, s.lot,
        s.expiry_date, s.location_id, v_destino, 200, s.nivel, 'OUTBOUND', false
      )
      returning id into v_task;

      v_tareas := v_tareas + 1;
    else
      update task set qty_base = qty_base + v_toma where id = v_task;
    end if;

    insert into allocation (order_line_id, stock_id, qty_base, task_id)
    values (v_line.id, s.id, v_toma, v_task);

    v_falta := v_falta - v_toma;
  end loop;

  -- Lo que quede sin apartar es el faltante. No se levanta excepción: el camión se abre
  -- igual, la hoja lo pinta, y `apartar_lo_que_falta` lo vuelve a intentar cuando haya.
  return v_tareas;
end;
$f$;
