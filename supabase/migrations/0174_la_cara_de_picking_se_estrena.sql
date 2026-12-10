-- La cara de picking se estrena
--
-- El reabastecimiento sabía reponer una cara **que ya tenía producto**, y nada más. La lista
-- sale de `stock`: lo que no tiene ni un renglón de existencia no aparece, así que una
-- posición de picking que nunca ha tenido nada era invisible, y el producto que acaba de
-- entrar por primera vez se quedaba entero en almacén. Luego el despacho pedía veinte cajas
-- sueltas, el surtido buscaba en picking, no encontraba, y salía como faltante teniendo
-- cuarenta pallets a veinte metros.
--
-- Lo que se añade es la otra mitad de la misma idea: **un producto que tiene pallets en
-- almacén y ni una caja en picking es una cara al 0%**. No hay tabla que diga qué producto va
-- en qué posición —la cara de un producto es, simplemente, donde está hoy—, así que se le
-- estrena una: si ya es dueño de un carril cuya boca está libre, esa; y si no, se reparten
-- las posiciones libres por cercanía al andén, que es lo mismo que hace la colocación: lo que
-- más sale, más cerca.
--
-- Y de paso, una cara vacía entra a la lista **aunque el producto no tenga estiba cargada**.
-- El tope sale de `pallet_config`, que un producto nacido de un archivo de SAP no tiene, y la
-- condición `tope > 0` lo dejaba fuera para siempre. Vacía es vacía: no hace falta saber
-- cuánto cabe para saber que no hay nada.

-- ---------------------------------------------------------------------------------------
-- A qué posición va el que no tiene ninguna
-- ---------------------------------------------------------------------------------------

/**
 * El producto sin cara de picking, emparejado con la posición que le toca estrenar.
 *
 * Son dos repartos, en este orden:
 *
 * 1. **La boca de su propio carril.** Si el producto ya ocupa un carril y la posición de
 *    picking de ese carril está libre, esa es la suya: el pallet no viaja, sube del fondo a
 *    la boca. Dos productos no se pisan aquí porque un carril es de uno solo.
 * 2. **Las posiciones libres de carril vacío**, repartidas por orden: los productos por clase
 *    ABC y luego por código, las posiciones por recorrido. Así el que más sale se queda cerca
 *    del andén. Emparejar por número —el primero con la primera— es lo que impide que todos
 *    pidan la misma, que es lo que pasaría llamando a la función de colocación una vez por
 *    producto.
 *
 * Sólo entran los productos que de verdad tienen un pallet que mandar: entero, sin apartar y
 * sin vencer. Pedir la cara de uno que no tiene con qué llenarla gastaría la posición.
 *
 * **El jabón no duerme con la comida** (0097), así que el reparto va por grupo: una cara
 * marcada de no alimento no se le da a un alimento ni al revés, o la tarea nacería imposible
 * —el destino la rechazaría al escanearlo—. Mientras el sitio no segregue, el grupo no cuenta
 * y el reparto es uno solo. Y cuando sí segrega, una posición **sin grupo declarado** se queda
 * fuera del estreno: no se sabe de quién es, y dársela a los dos repartos la entregaría dos
 * veces.
 */
create or replace view caras_por_estrenar as
with dueno as materialized (
  select
    l.lane_id,
    min(s.product_id::text)::uuid as product_id,
    count(distinct s.product_id) as cuantos
  from stock s
  join location l on l.id = s.location_id
  where s.qty_base > 0
  group by l.lane_id
),
libre as (
  select
    l.id as location_id,
    la.zone_id,
    l.carril,
    l.pick_sequence,
    l.code as posicion,
    coalesce(l.level, 0)::smallint as nivel,
    case when d.cuantos = 1 then d.product_id end as dueno_id,
    case when (select bool_or(segrega_no_alimento) from site) then l.grupo else 'TODOS' end
      as reparto
  from location l
  join lane la on la.id = l.lane_id
  join location_usage u on u.code = l.usage_code
  join location_area lar on lar.location_id = l.id and lar.valid_to is null
  join area a on a.id = lar.area_id and a.type_code = 'PICKING' and a.is_active
  left join dueno d on d.lane_id = l.lane_id
  where l.retired_at is null
    and l.status = 'available'
    and l.reserved_by_task_id is null
    and u.holds_product
    and (d.cuantos is null or d.cuantos = 1)
    -- Ni un renglón de existencia, ni siquiera en cero: una posición con el renglón vacío de
    -- un producto sigue siendo la cara de ese producto, y a esa la llena la otra mitad de la
    -- lista. Dársela a otro sería mandar dos pallets distintos al mismo hueco.
    and not exists (select 1 from stock s2 where s2.location_id = l.id)
    and not exists (
      select 1 from task tk
      where tk.type = 'REPLENISH'
        and tk.status in ('READY', 'ASSIGNED', 'IN_PROGRESS')
        and tk.to_location_id = l.id
    )
),
sin_cara as (
  select
    p.id as product_id,
    p.sku,
    p.name as producto,
    coalesce(ab.clase, 'C') as clase,
    case
      when (select bool_or(segrega_no_alimento) from site) then grupo_del_producto(p.id)
      else 'TODOS'
    end as reparto
  from product p
  left join producto_abc ab on ab.product_id = p.id
  where not exists (
      select 1
      from stock s
      join location l on l.id = s.location_id
      join location_area la on la.location_id = l.id and la.valid_to is null
      join area a on a.id = la.area_id and a.type_code = 'PICKING' and a.is_active
      where s.product_id = p.id and s.qty_base > 0 and l.retired_at is null
    )
    and exists (
      select 1
      from stock s
      join location l on l.id = s.location_id
      join location_area la on la.location_id = l.id and la.valid_to is null
      join area a on a.id = la.area_id and a.type_code = 'ALMACEN' and a.is_active
      where s.product_id = p.id
        and s.lpn_id is not null
        and s.qty_base > 0
        and s.qty_allocated = 0
        and l.retired_at is null
        and l.status = 'available'
        and l.reserved_by_task_id is null
        and not vence_demasiado_pronto(s.expiry_date)
    )
),
propia as (
  select distinct on (sc.product_id) sc.*, lb.location_id, lb.zone_id, lb.carril,
         lb.pick_sequence, lb.posicion, lb.nivel
  from sin_cara sc
  -- Sin grupo declarado no hay nada que chocar: el destino sólo rechaza lo que está marcado.
  -- Y aquí no hay dos productos que puedan pelearse la misma, porque el carril es de uno.
  join libre lb on lb.dueno_id = sc.product_id
    and (lb.reparto is null or lb.reparto = sc.reparto)
  order by sc.product_id, lb.pick_sequence nulls last, lb.posicion
),
resto as (
  select sc.*, row_number() over (partition by sc.reparto order by sc.clase, sc.sku) as n
  from sin_cara sc
  where not exists (select 1 from propia pr where pr.product_id = sc.product_id)
),
vacia as (
  select
    lb.*,
    row_number() over (partition by lb.reparto order by lb.pick_sequence nulls last, lb.posicion)
      as n
  from libre lb
  where lb.dueno_id is null and lb.reparto is not null
)
select product_id, sku, producto, clase, location_id, zone_id, carril, pick_sequence,
       posicion, nivel
from propia
union all
select r.product_id, r.sku, r.producto, r.clase, v.location_id, v.zone_id, v.carril,
       v.pick_sequence, v.posicion, v.nivel
from resto r
join vacia v on v.reparto = r.reparto and v.n = r.n;

grant select on caras_por_estrenar to authenticated;

-- ---------------------------------------------------------------------------------------
-- La lista que se lanza
-- ---------------------------------------------------------------------------------------

/**
 * Qué caras de picking hay que llenar y con qué pallet, ahora con las que no existen todavía.
 *
 * Dos orígenes y la misma salida:
 *
 * - **La cara baja**: ya tiene producto y le queda menos de lo que el área dice (`consolida_pct`).
 * - **La cara por estrenar**: el producto está en almacén y no tiene ni una caja en picking.
 *
 * Y la cara vacía entra siempre, tenga estiba o no. Antes `tope > 0` la dejaba fuera, que es
 * como pedirle las medidas del hueco a quien sólo necesita saber que está vacío.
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
    -- Vacía entra siempre; con algo encima, sólo cuando lo que queda cabe junto al pallet nuevo.
    where (t.hay <= 0 or (t.tope > 0 and t.hay <= t.tope * t.consolida_pct / 100.0))
      and not exists (
        select 1 from task tk
        where tk.type = 'REPLENISH'
          and tk.status in ('READY', 'ASSIGNED', 'IN_PROGRESS')
          and tk.to_location_id = t.loc_id
      )
  ),
  con_origen as (
    select
      b.loc_id, b.zona_id, b.prod_id, b.carril, b.pick_sequence, b.code, b.nivel,
      o.origen_id, o.lpn_id, o.lot, o.expiry_date, o.qty_base, o.nivel_origen,
      case when b.tope > 0 then floor(b.hay / b.tope * 100)::integer else 0 end as pct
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
  -- La cara que todavía no existe. El carril de destino está vacío o es suyo, así que al
  -- pallet no se le pide lote: manda el FEFO.
  estreno as (
    select
      e.location_id as loc_id, e.zone_id as zona_id, e.product_id as prod_id, e.carril,
      e.pick_sequence, e.posicion as code, e.nivel,
      o.origen_id, o.lpn_id, o.lot, o.expiry_date, o.qty_base, o.nivel_origen,
      0 as pct
    from caras_por_estrenar e
    join zone z on z.id = e.zone_id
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
      where s2.product_id = e.product_id
        and s2.lpn_id is not null
        and s2.qty_base > 0
        and s2.qty_allocated = 0
        and l2.retired_at is null
        and l2.status = 'available'
        and l2.reserved_by_task_id is null
        and not vence_demasiado_pronto(s2.expiry_date)
        and not exists (
          select 1 from task tk
          where tk.type = 'REPLENISH'
            and tk.status in ('READY', 'ASSIGNED', 'IN_PROGRESS')
            and tk.lpn_id = s2.lpn_id
        )
      order by
        s2.expiry_date nulls last,
        (l2.carril = e.carril) desc,
        l2.dist_despacho_m nulls last,
        l2.code
      limit 1
    ) o on true
    where (v_code is null or lower(z.code) = v_code)
      and (v_kind is null or z.kind = v_kind)
  ),
  todas as (
    select * from con_origen
    union all
    select * from estreno
  ),
  -- Un pallet para una sola cara: la que peor está se lo lleva.
  unico as (
    select distinct on (lpn_id) *
    from todas
    order by lpn_id, pct, pick_sequence nulls last, code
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
    u.pct,
    row_number() over (order by u.pick_sequence nulls last, u.code)::integer
  from unico u;
end;
$f$;

-- ---------------------------------------------------------------------------------------
-- Y el jefe las ve antes de lanzar
-- ---------------------------------------------------------------------------------------

/**
 * El aviso: qué caras de picking están por debajo del umbral, de la peor a la mejor.
 *
 * Tiene que enseñar lo mismo que se va a lanzar, o el jefe aprieta el botón a ciegas y le
 * salen tareas que la lista no mencionaba. Así que aquí también entran las caras por estrenar
 * —al 0%, porque no existen todavía— y las vacías de un producto sin estiba cargada.
 *
 * Lo que no cambia es que son dos umbrales distintos a propósito: éste es el del aviso
 * (`replenish_pct`), y el de lanzar es el de consolidación (`consolida_pct`), más bajo, porque
 * para meter el pallet nuevo tiene que caber encima de lo que queda.
 */
create or replace view picking_bajo as
with slot as (
  select
    l.code as posicion,
    min(l.pick_sequence) as pick_sequence,
    min(l.carril) as carril,
    min(a.replenish_pct) as replenish_pct,
    s.product_id,
    greatest(
      sum(
        case
          when vence_demasiado_pronto(s.expiry_date) then 0
          else s.qty_base - s.qty_allocated
        end
      ),
      0
    ) as disponible
  from stock s
  join location l on l.id = s.location_id
  join location_area la on la.location_id = l.id and la.valid_to is null
  join area a on a.id = la.area_id and a.type_code = 'PICKING' and a.is_active
  where l.retired_at is null
  group by l.code, s.product_id
),
con_tope as (
  select
    slot.*,
    p.sku,
    p.name as producto,
    coalesce(pl.qty_base_units, 1) as por_caja,
    coalesce(pc.cases_per_pallet, 0) * coalesce(pl.qty_base_units, 1) as tope
  from slot
  join product p on p.id = slot.product_id
  left join packaging_level pl on pl.product_id = slot.product_id and pl.code = 'CASE'
  left join pallet_config pc on pc.product_id = slot.product_id and pc.is_default
),
baja as (
  select
    t.posicion,
    t.pick_sequence,
    t.sku,
    t.producto,
    t.disponible,
    t.tope,
    t.por_caja,
    t.replenish_pct,
    case when t.tope > 0 then floor(t.disponible / t.tope * 100)::int else 0 end as pct,
    o.posicion as sacar_de,
    o.expiry_date as vence_origen,
    ocupa.producto as ocupada_por
  from con_tope t
  left join lateral (
    select l2.code as posicion, s2.expiry_date
    from stock s2
    join location l2 on l2.id = s2.location_id
    join location_area la2 on la2.location_id = l2.id and la2.valid_to is null
    join area a2 on a2.id = la2.area_id and a2.type_code = 'ALMACEN' and a2.is_active
    where s2.product_id = t.product_id
      and s2.qty_base - s2.qty_allocated > 0
      and l2.retired_at is null
      and not vence_demasiado_pronto(s2.expiry_date)
    order by
      s2.expiry_date nulls last,
      (l2.carril = t.carril) desc,
      l2.dist_despacho_m nulls last,
      l2.code
    limit 1
  ) o on true
  left join lateral (
    select p3.name as producto
    from stock s3
    join location l3 on l3.id = s3.location_id
    join product p3 on p3.id = s3.product_id
    where l3.code = t.posicion
      and s3.product_id <> t.product_id
      and s3.qty_base > 0
    order by s3.qty_base desc, p3.name
    limit 1
  ) ocupa on true
  where t.disponible <= 0
     or (t.tope > 0 and t.disponible < t.tope * t.replenish_pct / 100.0)
),
nueva as (
  select
    e.posicion,
    e.pick_sequence,
    e.sku,
    e.producto,
    0::numeric as disponible,
    -- Sin estiba cargada, lo que cabe es lo que trae el pallet que va a subir.
    coalesce(nullif(coalesce(pc.cases_per_pallet, 0) * coalesce(pl.qty_base_units, 1), 0),
             o.qty_base, 0) as tope,
    coalesce(pl.qty_base_units, 1) as por_caja,
    a.replenish_pct,
    0 as pct,
    o.posicion as sacar_de,
    o.expiry_date as vence_origen,
    null::text as ocupada_por
  from caras_por_estrenar e
  join location_area la on la.location_id = e.location_id and la.valid_to is null
  join area a on a.id = la.area_id and a.type_code = 'PICKING' and a.is_active
  left join packaging_level pl on pl.product_id = e.product_id and pl.code = 'CASE'
  left join pallet_config pc on pc.product_id = e.product_id and pc.is_default
  left join lateral (
    select l2.code as posicion, s2.expiry_date, s2.qty_base
    from stock s2
    join location l2 on l2.id = s2.location_id
    join location_area la2 on la2.location_id = l2.id and la2.valid_to is null
    join area a2 on a2.id = la2.area_id and a2.type_code = 'ALMACEN' and a2.is_active
    where s2.product_id = e.product_id
      and s2.qty_base - s2.qty_allocated > 0
      and l2.retired_at is null
      and not vence_demasiado_pronto(s2.expiry_date)
    order by
      s2.expiry_date nulls last,
      (l2.carril = e.carril) desc,
      l2.dist_despacho_m nulls last,
      l2.code
    limit 1
  ) o on true
)
select t.posicion, t.sku, t.producto, t.disponible, t.tope, t.por_caja, t.replenish_pct,
       t.pct, t.sacar_de, t.vence_origen, t.ocupada_por
from (select * from baja union all select * from nueva) t
order by t.pct, t.pick_sequence nulls last, t.posicion;

grant select on picking_bajo to authenticated;

-- ---------------------------------------------------------------------------------------
-- Y cómo se apila al llegar
-- ---------------------------------------------------------------------------------------

/**
 * Lo que está sin hacer, para la pantalla del que lo hace y la del que reparte.
 *
 * Nuevo: **cuánto hay ya en la cara**. El listón de consolidación existe justamente para que
 * lo que queda quepa encima del pallet nuevo, pero la pantalla sólo lo decía de pasada y en
 * gris, así que el 10/12 alguien dejó el pallet nuevo encima de las cajas que ya estaban. Con
 * el número a la vista la instrucción se puede escribir entera: el pallet entero va al piso y
 * lo que había se sube encima.
 */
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
    (select count(*)::integer from tarea_devuelta td where td.task_id = t.id) as vueltas,
    coalesce(
      (select sum(s.qty_base) from stock s where s.location_id = t.to_location_id),
      0
    ) as hay_en_destino
  from task t
  join product pr on pr.id = t.product_id
  left join location o on o.id = t.from_location_id
  left join location d on d.id = t.to_location_id
  left join lane la on la.id = d.lane_id
  left join zone z on z.id = la.zone_id
  left join lpn lp on lp.id = t.lpn_id
  left join packaging_level pl on pl.product_id = t.product_id and pl.code = 'CASE'
  where t.type = 'REPLENISH' and t.status in ('READY', 'ASSIGNED', 'IN_PROGRESS');

grant select on reabastecimientos_pendientes to authenticated;
