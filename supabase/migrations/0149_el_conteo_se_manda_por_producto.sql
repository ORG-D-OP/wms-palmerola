-- ---------------------------------------------------------------------------------------
-- El conteo se manda por producto, se reparte parejo y se camina en ruta
-- ---------------------------------------------------------------------------------------
--
-- Lo pidió él con estas palabras: «en la opción que tiene el administrador de mandar a contar
-- también debe haber un filtro de conteos por producto, para poder mandar a contar un solo
-- tipo de producto, y eso lanza las tareas a los auxiliares y montacarguistas y chequeadores y
-- les da las ubicaciones de esos productos […] aquí y en todas las tareas deben equilibrarse
-- en todo el personal para que una persona no trabaje más que la otra y obvio pensar en que la
-- lista de tareas asignadas a una persona sea el camino más corto».
--
-- Lo que había, medido leyendo las funciones de la 0057:
--
-- 1. **No se puede contar un producto.** `posiciones_a_contar` filtra por zona, área y nivel y
--    nada más, así que «mándame a contar la galleta» no se puede decir.
-- 2. **El reparto no es parejo cuando el conteo mezcla alturas.** `lanzar_conteo` saca el
--    nivel más alto de todo el conteo y **sólo reparte entre quien alcanza ese nivel**. Un
--    conteo de una zona con piso y racks se lo lleva entero el de rack, y los dos auxiliares
--    que andan a pie se quedan sin una sola posición, teniendo el piso delante.
-- 3. **El tramo se corta por el número de orden, no por el carril.** El corte
--    `(paso - 1) * n / total` cae donde caiga: dos personas pueden acabar metiéndose en el
--    mismo carril, que es justo el viaje que se quería ahorrar.
-- 4. **No mira si al que le toca le caen tareas de conteo.** Reparte a cualquiera que esté
--    trabajando, sin preguntar `tareas_de`, mientras la cola —`claim_next_task`— sí pregunta.
--    Las dos cosas tienen que decir lo mismo o la tarea se queda a nombre de quien la cola
--    nunca le habría dado.
--
-- Y el conteo no tenía forma de empezar: ninguna función ponía la tarea en `IN_PROGRESS`, así
-- que `started_at` nacía igual que `completed_at` y **el KPI no podía medir cuánto se tardó**.
-- De paso, `devolver_tarea` sólo acepta `ASSIGNED` e `IN_PROGRESS`: sin empezar, la salida de
-- la tarea existía a medias.

-- ---------------------------------------------------------------------------------------
-- 1. Contar vuelve a ser trabajo del chequeador
-- ---------------------------------------------------------------------------------------

/**
 * La 0079 le dejó el conteo al chequeador, la 0083 se lo quitó —«contar es irse a una posición
 * de racks: eso también es salir del andén»— y hoy lo vuelve a pedir, nombrando a los tres:
 * «lanza las tareas a los auxiliares y montacarguistas y chequeadores». Manda lo último que
 * dijo.
 *
 * El resto se queda como en la 0083: ni guardar, ni surtir, ni reabastecer, ni reordenar. Sólo
 * contar, que es lo que puede hacer entre camión y camión.
 */
create or replace function tareas_de(p_rol user_role) returns task_type[]
language sql immutable set search_path = public as $f$
  select case p_rol
    -- El chequeador trabaja en el andén. Lo único que sale de ahí es contar, y es él quien lo
    -- pidió así el 3/12/2026.
    when 'chequeador' then array['COUNT']::task_type[]
    else enum_range(null::task_type)::task_type[]
  end;
$f$;

-- ---------------------------------------------------------------------------------------
-- 2. Qué producto es
-- ---------------------------------------------------------------------------------------

/**
 * El producto que el jefe escribió, por código o por nombre.
 *
 * **Manda el SKU**: en el maestro hay 81 códigos de barras repetidos y 60 que llevan cajas de
 * distinto tamaño, así que un código de barras no identifica un producto fuera de su contexto
 * y aquí no hay contexto ninguno. Por nombre se acepta sólo si no hay dudas: dos productos que
 * se llamen parecido se contestan pidiendo el código, no escogiendo uno por el jefe.
 *
 * El desplegable de la pantalla manda «SKU · nombre», que es lo que el que escoge lee; de ahí
 * sale el código y lo demás sobra.
 */
create or replace function producto_por_texto(p_texto text) returns uuid
language plpgsql stable security definer set search_path = public as $f$
declare
  v_texto text := nullif(trim(coalesce(p_texto, '')), '');
  v_sku text;
  v_id uuid;
  v_cuantos integer;
begin
  if v_texto is null then
    return null;
  end if;

  v_sku := upper(trim(split_part(v_texto, '·', 1)));

  select id into v_id from product where upper(sku) = v_sku;
  if v_id is not null then
    return v_id;
  end if;

  select count(*) into v_cuantos from product where name ilike '%' || v_texto || '%';

  if v_cuantos = 0 then
    raise exception 'No hay ningún producto que se llame % ni que tenga ese código', v_texto;
  end if;
  if v_cuantos > 1 then
    raise exception 'Hay % productos que se llaman así: escribe el código del que quieres contar',
      v_cuantos;
  end if;

  select id into v_id from product where name ilike '%' || v_texto || '%';
  return v_id;
end;
$f$;

grant execute on function producto_por_texto to authenticated;

/** Lo que hay en la bodega ahora mismo, para escoger qué mandar a contar. */
create or replace view productos_con_existencia as
  select
    p.id as product_id,
    p.sku,
    p.name as producto,
    count(distinct s.location_id)::integer as posiciones
  from stock s
  join product p on p.id = s.product_id
  where s.qty_base > 0
  group by p.id, p.sku, p.name;

grant select on productos_con_existencia to authenticated;

-- ---------------------------------------------------------------------------------------
-- 3. Las posiciones que contar, agrupadas por carril
-- ---------------------------------------------------------------------------------------

/**
 * Las posiciones que toca contar, en el orden del recorrido y partidas en tramos.
 *
 * Un **tramo** es lo que se cuenta sin volver a salir al pasillo: las posiciones seguidas del
 * mismo carril. Desde la 0096 `pick_sequence` es un recorrido de verdad —los carriles por su
 * distancia a despacho y cada carril desde su boca—, así que las posiciones de un mismo carril
 * salen juntas, y basta mirar dónde cambia el carril para saber dónde se corta.
 *
 * Importa que el corte sea ése y no el número de orden: a un carril de rack **se entra por su
 * cara**, y partir un carril entre dos personas las manda a las dos a la misma boca. Lo que
 * sobra de agrupar mejor no es exactitud, es metros.
 *
 * Se cuentan las que **tienen existencia**: una posición que el sistema cree vacía no tiene
 * nada que contar, y el descuadre al revés —hay producto donde el sistema no sabe— se atiende
 * con la carga inicial, no con un conteo.
 */
drop function if exists posiciones_a_contar(text, text, integer);

create or replace function posiciones_a_contar(
  p_zona text default null,
  p_area text default null,
  p_nivel integer default null,
  p_producto text default null
) returns table (
  location_id uuid,
  zone_id uuid,
  lane_id uuid,
  nivel smallint,
  paso integer,
  tramo integer
)
language plpgsql stable security definer set search_path = public as $f$
declare
  v_zona text := nullif(lower(trim(coalesce(p_zona, ''))), '');
  v_area text := nullif(upper(trim(coalesce(p_area, ''))), '');
  v_code text;
  v_kind zone_type;
  v_producto uuid := producto_por_texto(p_producto);
begin
  if v_zona is null and v_area is null and p_nivel is null and v_producto is null then
    raise exception 'Dime al menos una cosa: el producto, la zona, el área o el nivel';
  end if;

  if v_zona is not null then
    if exists (select 1 from zone where lower(code) = v_zona) then
      v_code := v_zona;
    elsif v_zona = any (enum_range(null::zone_type)::text[]) then
      v_kind := v_zona::zone_type;
    else
      raise exception 'No hay zona ni clase de zona que se llame %', p_zona;
    end if;
  end if;

  if v_area is not null and not exists (select 1 from area where code = v_area) then
    raise exception 'No hay ningún área que se llame %', p_area;
  end if;

  return query
  with elegida as (
    select
      l.id,
      la.zone_id as zona,
      l.lane_id as carril,
      coalesce(l.level, 0)::smallint as altura,
      row_number() over (order by l.pick_sequence nulls last, l.code)::integer as orden
    from location l
    join lane la on la.id = l.lane_id
    join zone z on z.id = la.zone_id
    join location_usage u on u.code = l.usage_code
    where l.retired_at is null
      and u.holds_product
      and (v_code is null or lower(z.code) = v_code)
      and (v_kind is null or z.kind = v_kind)
      and (p_nivel is null or l.level = p_nivel)
      and (
        v_area is null
        or exists (
          select 1 from location_area lar
          join area ar on ar.id = lar.area_id
          where lar.location_id = l.id and lar.valid_to is null and ar.code = v_area
        )
      )
      and exists (
        select 1 from stock s
        where s.location_id = l.id and s.qty_base > 0
          and (v_producto is null or s.product_id = v_producto)
      )
      and not exists (
        select 1 from task t
        where t.from_location_id = l.id and t.type = 'COUNT'
          and t.status in ('READY', 'ASSIGNED', 'IN_PROGRESS')
      )
  ),
  cambio as (
    select
      e.*,
      case when lag(e.carril) over (order by e.orden) is distinct from e.carril then 1 else 0 end
        as entra
    from elegida e
  )
  select
    c.id,
    c.zona,
    c.carril,
    c.altura,
    c.orden,
    sum(c.entra) over (order by c.orden)::integer
  from cambio c;
end;
$f$;

grant execute on function posiciones_a_contar to authenticated;

-- ---------------------------------------------------------------------------------------
-- 4. El reparto
-- ---------------------------------------------------------------------------------------

/**
 * Si a esa persona se le puede dar esa posición de conteo.
 *
 * Son las tres preguntas de la 0147 juntas —el oficio, la altura y la máquina—, escritas una
 * sola vez para que el reparto no pueda decir una cosa y `claim_next_task` otra. El oficio y la
 * máquina dejan pasar todo conteo a propósito: contar no es trabajo de máquina, es de los ojos.
 * Lo que de verdad corta es la altura.
 */
create or replace function alcanza_el_conteo(
  p_rol user_role,
  p_nivel smallint,
  p_alcance smallint,
  p_minimo smallint
) returns boolean
language sql stable set search_path = public as $f$
  select es_de_mi_oficio(p_rol, 'COUNT', false)
     and llega_a_la_tarea('COUNT', false, p_nivel, p_alcance)
     and es_de_la_maquina('COUNT', false, p_nivel, p_minimo);
$f$;

grant execute on function alcanza_el_conteo to authenticated;

/**
 * Lanza un conteo y lo reparte parejo entre quien está trabajando.
 *
 * El reparto es de cuatro reglas, en este orden:
 *
 * 1. **Cupo igual.** Las posiciones entre la gente, y el resto de la división a los primeros:
 *    con 10 posiciones y 3 personas son 4, 3 y 3. Eso es «que una persona no trabaje más que
 *    la otra» dicho en números, y no depende de la suerte del corte.
 * 2. **El carril no se parte si cabe.** Los tramos se dan enteros, en el orden del recorrido, al
 *    primero de la fila donde quepan: así a cada quien le toca un trozo seguido y dos personas
 *    no se meten en el mismo carril. Un tramo no puede pasar de **la mitad del cupo** —si pasa,
 *    se parte en trozos de esa medida—, y de ahí sale el único desequilibrio posible: lo que
 *    sobra al final de cada cupo es menos de medio tramo.
 * 3. **El de rack no se gasta en el piso.** De los que caben, se escoge el de **menos alcance**:
 *    mientras haya alguien a pie con sitio, una posición del suelo no se le da al del
 *    montacargas de rack, que es el único que puede con lo alto. A igualdad, el primero de la
 *    fila, que va por carga: quien menos trae en la mano.
 * 4. **Quien pueda.** Alcanzar se pregunta con las mismas funciones que usa la cola
 *    —`es_de_mi_oficio`, `llega_a_la_tarea` y `es_de_la_maquina`, de la 0147—, para que el
 *    reparto y `claim_next_task` no puedan decir cosas distintas. Si nadie tiene sitio, al que
 *    más le quede; y si no alcanza nadie, la posición se queda en la cola.
 */
drop function if exists lanzar_conteo(text, text, integer);

create or replace function lanzar_conteo(
  p_zona text default null,
  p_area text default null,
  p_nivel integer default null,
  p_producto text default null
) returns table (tareas integer, personas integer, repartidas integer, en_cola integer)
language plpgsql security definer set search_path = public as $f$
declare
  v_producto uuid := producto_por_texto(p_producto);
  v_gente uuid[] := '{}';
  v_alcance smallint[] := '{}';
  v_minimo smallint[] := '{}';
  v_rol user_role[] := '{}';
  v_cupo integer[] := '{}';
  v_lleva integer[] := '{}';
  v_n integer;
  v_total integer;
  v_tope integer;
  v_lugares uuid[] := '{}';
  v_duenos uuid[] := '{}';
  v_tareas integer;
  v_personas integer;
  v_repartidas integer;
  v_quien integer;
  v_ultimo integer;
  i integer;
  v_tramo record;
begin
  if not has_role('supervisor', 'admin') then
    raise exception 'Sólo la supervisión lanza conteos';
  end if;

  select count(*)::integer into v_total
  from posiciones_a_contar(p_zona, p_area, p_nivel, p_producto);

  if v_total = 0 then
    raise exception 'Ahí no hay nada que contar: o no hay existencia, o el conteo ya está lanzado';
  end if;

  select
    coalesce(array_agg(q.profile_id order by q.carga, q.full_name), '{}'::uuid[]),
    coalesce(array_agg(q.alcance order by q.carga, q.full_name), '{}'::smallint[]),
    coalesce(array_agg(q.minimo order by q.carga, q.full_name), '{}'::smallint[]),
    coalesce(array_agg(q.rol order by q.carga, q.full_name), '{}'::user_role[])
  into v_gente, v_alcance, v_minimo, v_rol
  from (
    select
      sa.profile_id,
      p.full_name,
      rol_de_trabajo(sa.profile_id) as rol,
      alcance_de(sa.profile_id) as alcance,
      nivel_minimo_de(sa.profile_id) as minimo,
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
      -- Lo mismo que pregunta la cola: si al rol de hoy le caen conteos. Sin esto la tarea
      -- queda a nombre de quien `claim_next_task` nunca se la habría dado.
      and 'COUNT' = any (tareas_de(rol_de_trabajo(sa.profile_id)))
  ) q;

  v_n := coalesce(array_length(v_gente, 1), 0);

  if v_n > 0 then
    -- Medio cupo: un carril más largo que eso se parte. Es lo que acota el desequilibrio, que
    -- es el hueco que queda sin llenar al final de cada cupo.
    v_tope := greatest(1, ((v_total + v_n - 1) / v_n + 1) / 2);
    for i in 1..v_n loop
      v_cupo := array_append(v_cupo, v_total / v_n + (case when i <= v_total % v_n then 1 else 0 end));
      v_lleva := array_append(v_lleva, 0);
    end loop;
  else
    v_tope := v_total;
  end if;

  -- Los tramos, en el orden del recorrido.
  for v_tramo in
    with pos as (
      select * from posiciones_a_contar(p_zona, p_area, p_nivel, p_producto)
    ),
    partido as (
      select
        p.*,
        ((row_number() over (partition by p.tramo order by p.paso) - 1) / v_tope)::integer
          as trozo
      from pos p
    )
    select
      min(paso) as desde,
      max(nivel) as alto,
      count(*)::integer as cuantas,
      array_agg(location_id order by paso) as lugares
    from partido
    group by tramo, trozo
    order by min(paso)
  loop
    v_quien := null;

    -- Donde quepa el tramo entero, y de ésos el de menos alcance: el carril no se parte entre
    -- dos y el del montacargas de rack se queda para lo que sólo él puede hacer.
    for i in 1..v_n loop
      if v_lleva[i] + v_tramo.cuantas <= v_cupo[i]
         and alcanza_el_conteo(v_rol[i], v_tramo.alto::smallint, v_alcance[i], v_minimo[i])
         and (v_quien is null or v_alcance[i] < v_alcance[v_quien]) then
        v_quien := i;
      end if;
    end loop;

    -- Nadie tiene sitio. Pasa con el último carril del reparto, cuando los cupos ya están
    -- llenos, y cuando el conteo mezcla piso y rack y los de rack cubrieron lo suyo. Se le da
    -- a quien venga del carril de al lado, que es el que está ahí, y si ése no alcanza, al que
    -- más sitio le quede.
    if v_quien is null and v_ultimo is not null
       and alcanza_el_conteo(
         v_rol[v_ultimo], v_tramo.alto::smallint, v_alcance[v_ultimo], v_minimo[v_ultimo]
       ) then
      v_quien := v_ultimo;
    end if;

    if v_quien is null then
      for i in 1..v_n loop
        if alcanza_el_conteo(v_rol[i], v_tramo.alto::smallint, v_alcance[i], v_minimo[i])
           and (
             v_quien is null
             or v_cupo[i] - v_lleva[i] > v_cupo[v_quien] - v_lleva[v_quien]
           ) then
          v_quien := i;
        end if;
      end loop;
    end if;

    v_lugares := v_lugares || v_tramo.lugares;
    v_duenos := v_duenos || array_fill(
      (case when v_quien is null then null else v_gente[v_quien] end)::uuid,
      array[v_tramo.cuantas]
    );

    if v_quien is not null then
      v_lleva[v_quien] := v_lleva[v_quien] + v_tramo.cuantas;
      v_ultimo := v_quien;
    end if;
  end loop;

  with pos as (
    select * from posiciones_a_contar(p_zona, p_area, p_nivel, p_producto)
  ),
  reparto as (
    select * from unnest(v_lugares, v_duenos) as r(location_id, duena)
  ),
  nueva as (
    insert into task (
      type, status, priority, product_id, from_location_id, zone_id, min_level,
      assigned_to, assigned_at
    )
    select
      'COUNT',
      case when r.duena is null then 'READY'::task_status else 'ASSIGNED'::task_status end,
      150,
      v_producto,
      p.location_id,
      p.zone_id,
      p.nivel,
      r.duena,
      case when r.duena is not null then now() end
    from pos p
    left join reparto r on r.location_id = p.location_id
    returning assigned_to
  )
  select count(*)::integer, count(assigned_to)::integer, count(distinct assigned_to)::integer
    into v_tareas, v_repartidas, v_personas
  from nueva;

  if v_tareas = 0 then
    raise exception 'Ahí no hay nada que contar: o no hay existencia, o el conteo ya está lanzado';
  end if;

  return query select v_tareas, v_personas, v_repartidas, v_tareas - v_repartidas;
end;
$f$;

grant execute on function lanzar_conteo to authenticated;

-- ---------------------------------------------------------------------------------------
-- 5. Empezarla, para que se sepa cuánto se tardó
-- ---------------------------------------------------------------------------------------

/**
 * La tarea de conteo queda empezada cuando la persona llega y abre la posición.
 *
 * Hasta hoy ninguna función ponía un `COUNT` en `IN_PROGRESS`: `cerrar_conteo` escribía
 * `started_at` en el mismo instante que `completed_at`, así que el tiempo de la tarea era
 * siempre cero y el KPI no tenía nada que medir. Y `devolver_tarea` quiere `ASSIGNED` o
 * `IN_PROGRESS`, así que sin esto «no puedo con esta posición» funcionaba a medias.
 *
 * Es idempotente: volver a abrir la misma posición no mueve la hora de empezar.
 */
create or replace function empezar_conteo(p_task_id uuid) returns task
language plpgsql security definer set search_path = public as $f$
declare
  v_task task;
begin
  update task
  set status = 'IN_PROGRESS', started_at = coalesce(started_at, now())
  where id = p_task_id and assigned_to = auth.uid()
    and type = 'COUNT' and status in ('ASSIGNED', 'IN_PROGRESS')
  returning * into v_task;

  if not found then
    raise exception 'Esa tarea de conteo no es tuya o ya está cerrada';
  end if;

  return v_task;
end;
$f$;

grant execute on function empezar_conteo to authenticated;

-- ---------------------------------------------------------------------------------------
-- 6. Lo que la pantalla enseña
-- ---------------------------------------------------------------------------------------

/**
 * `conteos_pendientes` gana cuatro columnas al final —`create or replace view` no deja meterlas
 * en medio—: el producto cuando el conteo se mandó por producto, el carril al que hay que
 * entrar, y cuántas veces volvió la tarea a la cola.
 *
 * El producto es el del conteo, no el de la posición: cuando el jefe manda a contar una galleta
 * la persona tiene que saber qué va a buscar. En un conteo de zona o de área sale en nulo y la
 * pantalla cuenta a ciegas, como debe.
 */
create or replace view conteos_pendientes as
  select
    t.id as task_id,
    t.status,
    t.assigned_to,
    t.created_at,
    l.id as location_id,
    l.code as posicion,
    z.name as zona,
    l.level as nivel,
    l.pick_sequence,
    pr.sku,
    pr.name as producto,
    la.code as carril,
    (select count(*)::integer from tarea_devuelta td where td.task_id = t.id) as vueltas
  from task t
  join location l on l.id = t.from_location_id
  join lane la on la.id = l.lane_id
  join zone z on z.id = la.zone_id
  left join product pr on pr.id = t.product_id
  where t.type = 'COUNT' and t.status in ('READY', 'ASSIGNED', 'IN_PROGRESS');

grant select on conteos_pendientes to authenticated;
