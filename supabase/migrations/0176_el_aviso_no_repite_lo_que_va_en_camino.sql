-- El aviso no repite lo que ya va en camino
--
-- Probándolo a clic el 10/12: se lanzó el reabastecimiento, nacieron las tareas, y el aviso
-- **seguía enseñando las mismas ocho caras**. Está bien contado —siguen vacías hasta que
-- alguien lleve el pallet— pero leído desde la pantalla parece que el botón no hizo nada, y
-- lo que invita es a volver a apretarlo.
--
-- La lista del jefe es **lo que el botón va a hacer**, no un censo. `posiciones_a_reabastecer`
-- ya salta las caras que tienen tarea; el aviso tiene que saltarlas igual, o enseña trabajo
-- que el botón no va a tocar.

create or replace view picking_bajo as
with en_camino as (
  select distinct t.to_location_id as location_id
  from task t
  where t.type = 'REPLENISH'
    and t.status in ('READY', 'ASSIGNED', 'IN_PROGRESS')
    and t.to_location_id is not null
),
slot as (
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
    and not exists (select 1 from en_camino e where e.location_id = l.id)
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
