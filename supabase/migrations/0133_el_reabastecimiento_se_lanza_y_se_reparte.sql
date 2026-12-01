-- ---------------------------------------------------------------------------------------
-- El reabastecimiento se lanza y se reparte
-- ---------------------------------------------------------------------------------------
--
-- Desde la 0065 la pantalla de Reabastecer es un aviso: dice qué cara de picking está por
-- debajo del 50% y de dónde sacar el pallet. Ahí se acaba. El jefe tenía que irse a
-- `/reordenar` y hacer los movimientos **uno por uno, con su propio escaneo**, o ir diciéndole
-- a la gente de viva voz qué posición le toca a cada quien. El tipo de tarea `REPLENISH`
-- existe desde la 0009 y **nunca se creó ni una**.
--
-- Lo pedido (José, 01/12/2026): «el jefe de bodega o supervisor deben poder lanzar la orden de
-- reabastecer y el sistema debe lanzar las tareas a todo el personal auxiliar o montacarguista
-- dependiendo de el tipo de montacarga, y las tareas de cada uno deben estar cerca de sus
-- otras y que sea equitativo, que no se le cargue a una sola persona mientras otras no hacen
-- nada o menos».
--
-- Las cuatro decisiones que da el reparto, y de dónde salen:
--
-- 1. **Cuándo hay tarea y cuándo sólo aviso.** El pallet nuevo tiene que caber, y lo que queda
--    en la cara se le sube encima: «sube lo que queda al pallet nuevo, pero solo si son pocas
--    cajas, porque el espacio tambien es poco en racks, y no va a subir medio pallet a uno
--    nuevo porque no cabe, que eso solo pase si al pallet le queda un 15 porciento o menos».
--    Así que el aviso (`replenish_pct`, 50%) y la tarea (`consolida_pct`, 15%) son dos
--    listones distintos, y entre uno y otro no hay nada que mandar: hay que esperar a que la
--    cara baje.
--
-- 2. **De dónde sale el pallet.** «El fondo es la reserva del frente»: se surte siempre de la
--    cara, y el pallet de atrás es el que la repone. No hay que escoger entre eso y FEFO,
--    porque un carril va de un producto y un lote —lo defiende `reordenar` desde la 0056— y
--    medido hoy en la bodega: de las **70 caras** que están por debajo del 15%, **52 tienen de
--    dónde sacar, y las 52 lo tienen del mismo lote y en su propio carril**. Las otras 18 no
--    tienen pallet en almacén y no dan tarea: mandar a alguien a un hueco vacío es el callejón
--    sin salida de siempre.
--
-- 3. **Quién la hace.** El nivel más alto del viaje decide la máquina, como en `reordenar`
--    desde la 0107: una cara de rack y su fondo son nivel 1 y eso es montacargas de rack; una
--    boca de piso es nivel 0 y eso lo mueve el de piso, que es quien no puede subir. Por eso
--    el lote de tareas se parte por nivel y cada parte se reparte **sólo entre quien puede con
--    ella**. Medido: las 200 caras de picking de piso son nivel 0 y las 304 de rack, nivel 1.
--
-- 4. **Cómo se reparte.** Tramos seguidos del recorrido, como el conteo cíclico de la 0057, y
--    la vuelta empieza por **quien menos trabajo tiene en la mano**, no por orden alfabético.
--    Con tres personas y una tarea, repartir por nombre se la daba siempre al mismo.
--
-- Y nada de esto encierra a nadie: la tarea dice de dónde sacarlo, pero quien está parado ahí
-- puede traer **otro pallet del mismo producto** —el que de verdad esté—, y si no hay ninguno
-- puede devolver la tarea a la cola con su razón. `claim_next_task` ya sabe no dársela otra
-- vez (0126).

-- ---------------------------------------------------------------------------------------
-- El segundo listón: hasta cuánto cabe encima del pallet nuevo
-- ---------------------------------------------------------------------------------------

alter table area add column if not exists consolida_pct smallint not null default 15;

alter table area drop constraint if exists area_consolida_pct_ck;
alter table area add constraint area_consolida_pct_ck check (consolida_pct between 1 and 100);

comment on column area.consolida_pct is
  'Hasta este porcentaje de lo que cabe, lo que queda en la cara se sube encima del pallet nuevo y por lo tanto se puede mandar tarea. Por encima, sólo aviso.';

/** El jefe sube o baja el listón, igual que el del aviso. */
create or replace function ajustar_consolidacion(p_area_code text, p_pct smallint)
returns area
language plpgsql security definer set search_path = public as $f$
declare
  v_area area;
begin
  if not has_role('supervisor', 'admin') then
    raise exception 'Sólo el jefe de bodega cambia hasta cuánto se consolida';
  end if;
  if p_pct is null or p_pct < 1 or p_pct > 100 then
    raise exception 'Eso va de 1 a 100 por ciento';
  end if;

  update area set consolida_pct = p_pct
  where code = p_area_code and is_active
  returning * into v_area;

  if not found then
    raise exception 'No existe el área %', p_area_code;
  end if;

  return v_area;
end;
$f$;

-- ---------------------------------------------------------------------------------------
-- Qué hay que reabastecer, y con qué pallet
-- ---------------------------------------------------------------------------------------

/**
 * Las caras que piden pallet, en el orden del recorrido, cada una con el pallet que le toca.
 *
 * Tres cuidados que no se ven en la consulta:
 *
 * - **Se mira lo físico, no lo disponible.** El aviso usa `disponible` —lo apartado para un
 *   camión no sirve para el siguiente—, pero «no cabe medio pallet» es una cosa del espacio.
 *   Medido: hoy hay **4 caras** que por disponible están al 0% y físicamente tienen más del
 *   15% encima. Mandarles un pallet es mandarlo a donde no entra.
 *
 * - **Una tarea por cara y una por pallet.** La cara se escoge por producto, y una posición
 *   puede arrastrar filas en cero de un producto que ya no está ahí (`apply_stock_delta` no
 *   borra la fila al vaciarla), así que de cada posición se toma **un solo producto**: el que
 *   de verdad tiene encima. Y dos caras del mismo producto no se pueden llevar el mismo pallet
 *   del almacén: el que lo necesita más se lo lleva, el otro espera al siguiente lanzamiento.
 *
 * - **Lo que ya tiene tarea no vuelve a salir**, ni la cara ni el pallet. Lanzar dos veces no
 *   duplica el trabajo.
 */
create or replace function posiciones_a_reabastecer(p_zona text default null)
returns table (
  location_id uuid,
  zone_id uuid,
  product_id uuid,
  origen_id uuid,
  lpn_id uuid,
  lot text,
  expiry_date date,
  qty_base numeric,
  nivel smallint,
  pct integer,
  paso integer
)
language plpgsql stable security definer set search_path = public as $f$
declare
  v_zona text := nullif(lower(trim(coalesce(p_zona, ''))), '');
  v_code text;
  v_kind zone_type;
begin
  if v_zona is not null then
    if exists (select 1 from zone where lower(code) = v_zona) then
      v_code := v_zona;
    elsif v_zona = any (enum_range(null::zone_type)::text[]) then
      v_kind := v_zona::zone_type;
    else
      raise exception 'No hay zona ni clase de zona que se llame %', p_zona;
    end if;
  end if;

  return query
  with por_producto as (
    select
      l.id as loc_id,
      la.zone_id as zona_id,
      l.carril,
      l.pick_sequence,
      l.code,
      coalesce(l.level, 0)::smallint as nivel,
      s.product_id as prod_id,
      sum(s.qty_base) as hay,
      max(s.updated_at) as ultimo,
      min(a.consolida_pct) as consolida_pct
    from stock s
    join location l on l.id = s.location_id
    join lane la on la.id = l.lane_id
    join zone z on z.id = la.zone_id
    join location_area lar on lar.location_id = l.id and lar.valid_to is null
    join area a on a.id = lar.area_id and a.type_code = 'PICKING' and a.is_active
    where l.retired_at is null
      and (v_code is null or lower(z.code) = v_code)
      and (v_kind is null or z.kind = v_kind)
    group by l.id, la.zone_id, l.carril, l.pick_sequence, l.code, coalesce(l.level, 0),
             s.product_id
  ),
  cara as (
    select distinct on (loc_id) *
    from por_producto
    order by loc_id, hay desc, ultimo desc nulls last
  ),
  con_tope as (
    select
      cara.*,
      coalesce(pc.cases_per_pallet, 0) * coalesce(pl.qty_base_units, 1) as tope
    from cara
    left join packaging_level pl on pl.product_id = cara.prod_id and pl.code = 'CASE'
    left join pallet_config pc on pc.product_id = cara.prod_id and pc.is_default
  ),
  baja as (
    select
      t.*,
      -- El lote que manda el carril. Un carril va de un producto y un lote, así que el pallet
      -- que entre tiene que ser de ese lote o `reordenar` lo rechaza con razón.
      (
        select min(st.lot)
        from stock st
        join location l2 on l2.id = st.location_id
        where l2.carril = t.carril and st.qty_base > 0
      ) as lote_carril,
      exists (
        select 1
        from stock st
        join location l2 on l2.id = st.location_id
        where l2.carril = t.carril and st.qty_base > 0
      ) as carril_con_producto
    from con_tope t
    where t.tope > 0
      and t.hay <= t.tope * t.consolida_pct / 100.0
      and not exists (
        select 1 from task tk
        where tk.type = 'REPLENISH'
          and tk.status in ('READY', 'ASSIGNED', 'IN_PROGRESS')
          and tk.to_location_id = t.loc_id
      )
  ),
  con_origen as (
    select b.*, o.origen_id, o.lpn_id, o.lot, o.expiry_date, o.qty_base, o.nivel_origen
    from baja b
    join lateral (
      select
        l2.id as origen_id,
        s2.lpn_id,
        s2.lot,
        s2.expiry_date,
        s2.qty_base,
        coalesce(l2.level, 0)::smallint as nivel_origen
      from stock s2
      join location l2 on l2.id = s2.location_id
      join location_area la2 on la2.location_id = l2.id and la2.valid_to is null
      join area a2 on a2.id = la2.area_id and a2.type_code = 'ALMACEN' and a2.is_active
      where s2.product_id = b.prod_id
        -- Un pallet entero y entero de verdad: lo apartado para un camión no se mueve, y de
        -- cajas sueltas no se repone una cara.
        and s2.lpn_id is not null
        and s2.qty_base > 0
        and s2.qty_allocated = 0
        and l2.retired_at is null
        and l2.status = 'available'
        and l2.reserved_by_task_id is null
        and not vence_demasiado_pronto(s2.expiry_date)
        and (not b.carril_con_producto or s2.lot is not distinct from b.lote_carril)
        and not exists (
          select 1 from task tk
          where tk.type = 'REPLENISH'
            and tk.status in ('READY', 'ASSIGNED', 'IN_PROGRESS')
            and tk.lpn_id = s2.lpn_id
        )
      -- FEFO primero, y la cercanía desempata: el fondo del propio carril antes que un viaje.
      order by
        s2.expiry_date nulls last,
        (l2.carril = b.carril) desc,
        l2.dist_despacho_m nulls last,
        l2.code
      limit 1
    ) o on true
  ),
  -- Un pallet para una sola cara: la que peor está se lo lleva.
  unico as (
    select distinct on (lpn_id) *
    from con_origen
    order by lpn_id, (hay / tope), pick_sequence nulls last, code
  )
  select
    u.loc_id,
    u.zona_id,
    u.prod_id,
    u.origen_id,
    u.lpn_id,
    u.lot,
    u.expiry_date,
    u.qty_base,
    greatest(u.nivel, u.nivel_origen)::smallint,
    floor(u.hay / u.tope * 100)::integer,
    row_number() over (order by u.pick_sequence nulls last, u.code)::integer
  from unico u;
end;
$f$;

-- ---------------------------------------------------------------------------------------
-- Lanzar
-- ---------------------------------------------------------------------------------------

/**
 * El jefe lanza y el sistema reparte.
 *
 * El reparto va por nivel y dentro del nivel por tramos seguidos, que es lo que hace que las
 * tareas de uno estén cerca unas de otras. Quien no tenga la máquina de esa altura no entra en
 * ese reparto, y lo que no alcanza nadie queda `READY` en la cola, donde `claim_next_task` lo
 * ofrece al que entre con el equipo que haga falta. Nada se queda sin poder hacerse.
 *
 * Y va en vueltas porque un pallet sirve para una cara sola: cuando dos caras del mismo
 * producto piden pallet, las dos apuntan al mejor y en la primera vuelta sólo sale una. La
 * siguiente vuelta ya no ve esa cara ni ese pallet, así que la segunda cara se lleva el
 * siguiente. Hoy en la bodega son **2 productos de 347** los que tienen dos caras de picking,
 * así que casi siempre la segunda vuelta no encuentra nada y se sale.
 */
create or replace function lanzar_reabastecimiento(p_zona text default null)
returns table (tareas integer, personas integer, repartidas integer, en_cola integer)
language plpgsql security definer set search_path = public as $f$
declare
  v_tareas integer := 0;
  v_repartidas integer := 0;
  v_personas integer := 0;
  v_ids uuid[] := '{}';
  v_vuelta uuid[];
begin
  if not has_role('supervisor', 'admin') then
    raise exception 'Sólo el jefe de bodega lanza el reabastecimiento';
  end if;

  for v_i in 1..5 loop
  with pendiente as (
    select * from posiciones_a_reabastecer(p_zona)
  ),
  niveles as (
    select distinct nivel from pendiente
  ),
  -- Quién puede con cada nivel, el de menos carga primero. El chequeador no entra: su trabajo
  -- es el andén y `tareas_de` no le da ninguna (0083), así que asignarle un tramo era dejarlo
  -- apuntado a su nombre para que no lo hiciera nadie.
  gente as (
    select
      n.nivel,
      coalesce(
        array_agg(q.profile_id order by q.carga, q.full_name) filter (where q.profile_id is not null),
        '{}'::uuid[]
      ) as quienes
    from niveles n
    left join lateral (
      select
        sa.profile_id,
        p.full_name,
        (
          select count(*)
          from task t
          where t.assigned_to = sa.profile_id and t.status in ('ASSIGNED', 'IN_PROGRESS')
        ) as carga
      from shift_assignment sa
      join profile p on p.id = sa.profile_id
      where sa.ended_at is null
        and sa.paused_at is null
        and es_rol_de_trabajo(rol_de_trabajo(sa.profile_id))
        and 'REPLENISH' = any (tareas_de(rol_de_trabajo(sa.profile_id)))
        and alcance_de(sa.profile_id) >= n.nivel
        and nivel_minimo_de(sa.profile_id) <= n.nivel
    ) q on true
    group by n.nivel
  ),
  ruta as (
    select
      pe.*,
      row_number() over (partition by pe.nivel order by pe.paso) as paso_nivel,
      count(*) over (partition by pe.nivel) as total_nivel
    from pendiente pe
  ),
  nueva as (
    insert into task (
      type, status, priority, product_id, qty_base, lpn_id, lot, expiry_date,
      from_location_id, to_location_id, zone_id, min_level, assigned_to, assigned_at
    )
    select
      'REPLENISH',
      case
        when cardinality(g.quienes) > 0 then 'ASSIGNED'::task_status
        else 'READY'::task_status
      end,
      -- Por encima del surtido (200): si el jefe manda reabastecer es porque las caras se
      -- están quedando en nada, y surtir de una cara vacía no se puede.
      250,
      r.product_id,
      r.qty_base,
      r.lpn_id,
      r.lot,
      r.expiry_date,
      r.origen_id,
      r.location_id,
      r.zone_id,
      r.nivel,
      case
        when cardinality(g.quienes) > 0
        then g.quienes[
          (1 + ((r.paso_nivel - 1) * cardinality(g.quienes)) / greatest(r.total_nivel, 1))::integer
        ]
      end,
      case when cardinality(g.quienes) > 0 then now() end
    from ruta r
    join gente g on g.nivel = r.nivel
    returning id
  )
  select coalesce(array_agg(id), '{}'::uuid[]) into v_vuelta from nueva;

  exit when cardinality(v_vuelta) = 0;
  v_ids := v_ids || v_vuelta;
  end loop;

  select count(*)::integer, count(assigned_to)::integer, count(distinct assigned_to)::integer
    into v_tareas, v_repartidas, v_personas
  from task
  where id = any (v_ids);

  if v_tareas = 0 then
    raise exception 'No hay nada que mandar: o las caras bajas todavía tienen demasiado encima para subirlo al pallet nuevo, o no queda pallet de ese producto en almacén, o ya tienen tarea';
  end if;

  return query select v_tareas, v_personas, v_repartidas, v_tareas - v_repartidas;
end;
$f$;

-- ---------------------------------------------------------------------------------------
-- Hacerlo
-- ---------------------------------------------------------------------------------------

/** Lo que está sin hacer, para la pantalla del que lo hace y la del que reparte. */
create or replace view reabastecimientos_pendientes as
  select
    t.id as task_id,
    t.status,
    t.assigned_to,
    t.created_at,
    t.min_level as nivel,
    o.code as origen,
    d.code as destino,
    d.pick_sequence,
    z.name as zona,
    lp.code as matricula,
    pr.sku,
    pr.name as producto,
    t.lot,
    t.expiry_date,
    t.qty_base,
    coalesce(pl.qty_base_units, 1) as por_caja,
    (select count(*)::integer from tarea_devuelta td where td.task_id = t.id) as vueltas
  from task t
  join product pr on pr.id = t.product_id
  left join location o on o.id = t.from_location_id
  left join location d on d.id = t.to_location_id
  left join lane la on la.id = d.lane_id
  left join zone z on z.id = la.zone_id
  left join lpn lp on lp.id = t.lpn_id
  left join packaging_level pl on pl.product_id = t.product_id and pl.code = 'CASE'
  where t.type = 'REPLENISH' and t.status in ('READY', 'ASSIGNED', 'IN_PROGRESS');

/**
 * Lo que de verdad hay en el lugar de donde toca sacar, y la tarea queda empezada.
 *
 * Los cinco pasos del movimiento son los que él dio el 12/11: se le da la tarea, escanea el
 * origen, le sale qué producto hay ahí, confirma, y escanea el destino. Esto es el segundo y
 * el tercero.
 *
 * Y es abierto a propósito: si el pallet que dice la tarea no está, se escanea el que sí esté.
 * Lo único que no se negocia es el producto, porque una cara de picking lleva el suyo.
 */
create or replace function empezar_reabastecimiento(
  p_task_id uuid,
  p_origen text,
  p_pallet text default null
) returns table (
  pallet text,
  sku text,
  nombre text,
  cantidad numeric,
  lote text,
  vence date,
  de text,
  a text
)
language plpgsql security definer set search_path = public as $f$
declare
  v_task task;
  v_origen text := upper(trim(coalesce(p_origen, '')));
  v_pallet text := nullif(upper(trim(coalesce(p_pallet, ''))), '');
  v_cuantos integer;
  v_lista text;
  v_destino text;
  v_otro text;
  s record;
begin
  select * into v_task from task where id = p_task_id;
  if not found then
    raise exception 'La tarea no existe';
  end if;
  if v_task.type <> 'REPLENISH' then
    raise exception 'Esa tarea no es de reabastecer';
  end if;
  if v_task.assigned_to is distinct from auth.uid() then
    raise exception 'Esa tarea no es tuya';
  end if;
  if v_task.status not in ('ASSIGNED', 'IN_PROGRESS') then
    raise exception 'Esa tarea está %: ya no hay nada que hacer con ella', v_task.status;
  end if;
  if v_origen = '' then
    raise exception 'Escanea el lugar de donde vas a sacar el pallet';
  end if;

  select count(*), string_agg(coalesce(h.lpn_code, 'suelto') || ' (' || h.sku || ')', ', ')
    into v_cuantos, v_lista
  from hay_en(v_origen) h
  where (v_pallet is null or h.lpn_code = v_pallet)
    and h.product_id = v_task.product_id;

  if v_cuantos = 0 then
    select p.sku || ' ' || p.name into v_otro from product p where p.id = v_task.product_id;
    if v_pallet is not null then
      raise exception 'El pallet % no está en %', v_pallet, v_origen;
    end if;
    raise exception 'En % no hay nada de %. Si el pallet está en otro lado, escanea ese lugar; y si no hay de ese producto, devuelve la tarea',
      v_origen, v_otro;
  end if;
  if v_cuantos > 1 then
    raise exception 'En % hay % cosas de ese producto: %. Escanea la matrícula del pallet que vas a llevar',
      v_origen, v_cuantos, v_lista;
  end if;

  select * into s
  from hay_en(v_origen) h
  where (v_pallet is null or h.lpn_code = v_pallet)
    and h.product_id = v_task.product_id;

  if s.qty_allocated > 0 then
    raise exception 'Ese pallet está apartado para un pedido: avisa al jefe y trae otro';
  end if;

  if v_task.status = 'ASSIGNED' then
    update task set status = 'IN_PROGRESS', started_at = now() where id = p_task_id;
  end if;

  select l.code into v_destino from location l where l.id = v_task.to_location_id;

  return query
  select coalesce(s.lpn_code, 'suelto'), s.sku, s.nombre, s.qty_base, s.lot, s.expiry_date,
         s.location_code, v_destino;
end;
$f$;

/**
 * Y el pallet queda en la cara de picking.
 *
 * Lo que queda de antes en la cara se le sube encima, que es lo que pidió, y por eso aquí el
 * tope de pallets de la posición no aplica: las dos filas son una sola estiba. Pero sólo
 * mientras lo que queda sea poco —`consolida_pct`—; si hay media tarima, el pallet no entra y
 * el tope manda, que es la misma respuesta que daría `reordenar`.
 *
 * El destino no tiene que ser el de la tarea. Quien está parado ahí ve la bodega y el sistema
 * no: si lo deja en otra cara buena, se apunta donde lo dejó y la tarea se cierra igual.
 */
create or replace function completar_reabastecimiento(
  p_task_id uuid,
  p_origen text,
  p_destino text,
  p_pallet text default null
) returns table (pallet text, sku text, nombre text, cantidad numeric, de text, a text)
language plpgsql security definer set search_path = public as $f$
declare
  v_task task;
  v_origen text := upper(trim(coalesce(p_origen, '')));
  v_pallet text := nullif(upper(trim(coalesce(p_pallet, ''))), '');
  v_dest location;
  v_cuantos integer;
  v_min smallint;
  v_max smallint;
  v_nivel smallint;
  v_hay numeric;
  v_tope numeric;
  v_consolida smallint;
  v_cabe boolean;
  s record;
begin
  select * into v_task from task where id = p_task_id;
  if not found then
    raise exception 'La tarea no existe';
  end if;
  if v_task.type <> 'REPLENISH' then
    raise exception 'Esa tarea no es de reabastecer';
  end if;
  if v_task.assigned_to is distinct from auth.uid() then
    raise exception 'Esa tarea no es tuya';
  end if;
  if v_task.status <> 'IN_PROGRESS' then
    raise exception 'Primero escanea el lugar de donde sacas el pallet';
  end if;

  v_dest := destino_valido(p_destino);

  select count(*) into v_cuantos
  from hay_en(v_origen) h
  where (v_pallet is null or h.lpn_code = v_pallet)
    and h.product_id = v_task.product_id;

  if v_cuantos = 0 then
    raise exception 'En % ya no hay nada de ese producto', v_origen;
  end if;
  if v_cuantos > 1 then
    raise exception 'En % hay % cosas de ese producto: escanea la matrícula del pallet',
      v_origen, v_cuantos;
  end if;

  select * into s
  from hay_en(v_origen) h
  where (v_pallet is null or h.lpn_code = v_pallet)
    and h.product_id = v_task.product_id;

  if s.location_id = v_dest.id then
    raise exception 'Ya está en %', v_dest.code;
  end if;
  if s.qty_allocated > 0 then
    raise exception 'Ese pallet está apartado para un pedido: avisa al jefe y trae otro';
  end if;

  v_min := nivel_minimo_de(auth.uid());
  v_max := alcance_de(auth.uid());

  select greatest(coalesce(l.level, 0), coalesce(v_dest.level, 0)) into v_nivel
  from location l where l.id = s.location_id;

  if v_nivel > v_max then
    raise exception 'Ese movimiento toca el nivel % y tu equipo no llega. Entra a trabajo con el montacargas de rack',
      v_nivel;
  end if;
  if v_nivel < v_min then
    raise exception 'Ese movimiento es todo de piso y andas con el montacargas de rack: el piso lo mueve uno de piso';
  end if;

  if (select bool_or(segrega_no_alimento) from site)
     and v_dest.grupo is not null
     and v_dest.grupo <> grupo_del_producto(s.product_id)
  then
    if v_dest.grupo = 'NO_ALIMENTO' then
      raise exception 'Ahí sólo va lo que no es alimento. Busca otro hueco';
    end if;
    raise exception 'Eso no es alimento y ahí sí. Llévalo a su zona';
  end if;

  if exists (
    select 1 from stock st
    join location l on l.id = st.location_id
    where l.carril = v_dest.carril and st.qty_base > 0
      and (st.product_id <> s.product_id or st.lot is distinct from s.lot)
  ) then
    if v_dest.kind in ('rack_single', 'rack_double_deep') then
      raise exception 'El frente y el fondo de esa bahía van juntos, y ahí hay otro producto o lote. Busca otro hueco';
    end if;
    raise exception 'En ese carril hay otro producto o lote. Busca otro hueco';
  end if;

  -- Lo que queda en la cara: si es poco se le sube encima al pallet nuevo y el tope de la
  -- posición no cuenta, porque físicamente es una sola estiba.
  select
    coalesce(sum(st.qty_base), 0),
    coalesce(max(pc.cases_per_pallet), 0) * coalesce(max(pl.qty_base_units), 1)
    into v_hay, v_tope
  from stock st
  left join pallet_config pc on pc.product_id = st.product_id and pc.is_default
  left join packaging_level pl on pl.product_id = st.product_id and pl.code = 'CASE'
  where st.location_id = v_dest.id and st.qty_base > 0 and st.product_id = s.product_id;

  select coalesce(min(a.consolida_pct), 15) into v_consolida
  from location_area la
  join area a on a.id = la.area_id and a.is_active
  where la.location_id = v_dest.id and la.valid_to is null and a.type_code = 'PICKING';

  v_cabe := v_tope > 0 and v_hay <= v_tope * v_consolida / 100.0;

  if not v_cabe and s.lpn_id is not null and pallets_que_caben(v_dest.id, s.product_id) <= 0 then
    raise exception 'En % no cabe otro pallet de ese producto: todavía tiene demasiado encima para subirlo al nuevo',
      v_dest.code;
  end if;

  perform post_movement(
    'MOVE', s.product_id, s.qty_base, s.location_id, v_dest.id, s.lpn_id, s.lot,
    s.expiry_date, 'TRASLADO', null, null, p_task_id, null,
    'replenish-' || p_task_id::text
  );

  update task
  set status = 'DONE',
      completed_at = now(),
      from_location_id = s.location_id,
      to_location_id = v_dest.id,
      lpn_id = s.lpn_id,
      qty_base = s.qty_base
  where id = p_task_id;

  return query
  select coalesce(s.lpn_code, 'suelto'), s.sku, s.nombre, s.qty_base, s.location_code,
         v_dest.code;
end;
$f$;

-- ---------------------------------------------------------------------------------------
-- Y la salida: nadie se queda encerrado con una tarea que no puede hacer
-- ---------------------------------------------------------------------------------------

/**
 * Devolver a la cola, también el que la trae y también sin haberla empezado.
 *
 * Hasta aquí devolver era del jefe y sólo de lo empezado: una tarea asignada «se suelta sola
 * al salir de trabajo». Pero quien llega al hueco y no encuentra el pallet no quiere salir de
 * trabajo, quiere seguir con lo siguiente; y el reabastecimiento se reparte **antes** de que
 * nadie lo mire, así que la tarea que no se puede hacer está `ASSIGNED`, justo el estado que
 * no se podía devolver.
 *
 * Quien la trae puede soltar la suya, y el jefe sigue pudiendo con la de cualquiera. Las dos
 * cosas quedan apuntadas con nombre en `tarea_devuelta` —a quién se le quitó y quién la
 * quitó—, que es de donde sale que una tarea que vuelve tres veces de la misma persona y una
 * que vuelve de tres personas no son el mismo problema.
 */
create or replace function devolver_tarea(p_task_id uuid, p_razon text)
returns void
language plpgsql security definer set search_path = public as $f$
declare
  v_task task;
  v_razon text := nullif(trim(coalesce(p_razon, '')), '');
begin
  select * into v_task from task where id = p_task_id for update;
  if not found then
    raise exception 'La tarea no existe';
  end if;

  if v_task.assigned_to is distinct from auth.uid() and not has_role('supervisor', 'admin') then
    raise exception 'Esa tarea no es tuya: devolver la de otro es cosa del jefe de bodega';
  end if;

  if v_task.status not in ('ASSIGNED', 'IN_PROGRESS') then
    raise exception 'Esa tarea está %: ya no la trae nadie', v_task.status;
  end if;
  if v_razon is null then
    raise exception 'Escribe por qué vuelve a la cola';
  end if;

  insert into tarea_devuelta (task_id, de_quien, por_quien, razon)
  values (p_task_id, v_task.assigned_to, auth.uid(), v_razon);

  update task
  set status = 'READY', assigned_to = null, assigned_at = null, started_at = null
  where id = p_task_id;
end;
$f$;

grant select on reabastecimientos_pendientes to authenticated;
grant execute on function ajustar_consolidacion, posiciones_a_reabastecer,
  lanzar_reabastecimiento, empezar_reabastecimiento, completar_reabastecimiento to authenticated;
grant execute on function devolver_tarea(uuid, text) to authenticated;
