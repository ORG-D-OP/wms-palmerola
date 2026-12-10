-- Una cara por producto, y una sola vez
--
-- Salió al lanzarlo de verdad, el 10/12/2026: el aviso decía ocho caras por estrenar y el
-- reparto creó **veinte tareas**. Para ocho productos.
--
-- Por qué. El reparto va en vueltas —hasta cinco— porque un pallet sirve para una cara sola y
-- hay que volver a preguntar quién quedó sin él. La lista se protege de repetirse mirando el
-- **destino**: una posición que ya tiene tarea no se vuelve a ofrecer. Eso basta para la cara
-- que ya existe, porque su destino es siempre el mismo. Pero una cara por estrenar no tiene
-- destino propio: se le asigna la mejor posición libre en ese momento. Así que en la segunda
-- vuelta el producto seguía sin una caja en picking —la tarea no mueve nada hasta que alguien
-- la hace—, su posición de antes ya estaba tomada, y se le daba **la siguiente**. Y otra en la
-- tercera. Cinco vueltas, cinco caras para el mismo producto.
--
-- El arreglo es mirar el producto y no sólo la posición: **el que ya lleva un pallet en camino
-- a picking no pide otra cara**. Y de paso arregla el aviso, que después de lanzar seguía
-- ofreciendo ocho caras más encima de las que ya iban.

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
    -- El que ya lleva un pallet en camino a picking no pide otra cara. Sin esto, cada vuelta
    -- del reparto le daba una distinta, porque la tarea no mueve el producto hasta que se hace.
    and not exists (
      select 1 from task tk
      where tk.type = 'REPLENISH'
        and tk.status in ('READY', 'ASSIGNED', 'IN_PROGRESS')
        and tk.product_id = p.id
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
-- Y las que ya nacieron de más
-- ---------------------------------------------------------------------------------------

/*
 * Las veinte del 10/12. De cada producto se queda una —la que alguien ya empezó si la hay, y
 * si no la primera que nació— y las demás se cancelan. Lo empezado no se toca: alguien puede
 * estar con el pallet en la horquilla.
 */
with en_vuelo as (
  select
    t.id,
    row_number() over (
      partition by t.product_id
      order by (t.status = 'IN_PROGRESS') desc, t.created_at, t.id
    ) as n
  from task t
  where t.type = 'REPLENISH' and t.status in ('READY', 'ASSIGNED', 'IN_PROGRESS')
)
update task
set status = 'CANCELLED'
where id in (select id from en_vuelo where n > 1)
  and status in ('READY', 'ASSIGNED');
