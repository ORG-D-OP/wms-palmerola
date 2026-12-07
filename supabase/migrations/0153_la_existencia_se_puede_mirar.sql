/**
 * La existencia se puede mirar, no sólo buscar.
 *
 * La bodega tenía una caja de búsqueda —SKU, DUN-14, matrícula o posición— que contesta «¿dónde
 * está esto?» pero exige saber de antemano qué se busca. Ninguna pantalla contestaba las dos
 * preguntas con las que empieza cualquier consulta de inventario:
 *
 *   - ¿Cuánto tengo de este producto, y en cuántos sitios está repartido?
 *   - ¿Qué tengo en la zona F3, de clase A, que se vence este mes?
 *
 * Los quants ya están todos en la vista `inventario` —producto, posición, lote, vencimiento y
 * pallet, con lo apartado aparte—, que es la misma unidad con la que trabajan los WMS grandes.
 * Lo que faltaba era sumarlos por producto con los filtros puestos, y eso no se puede hacer en
 * la pantalla: son 5,323 renglones y PostgREST corta en mil sin avisar. Así que se suma aquí.
 *
 * **Las tres cantidades van juntas y nunca una sola.** En existencia, apartado y disponible.
 * Enseñar sólo la primera es lo que manda a alguien a un pallet que ya está comprometido con
 * otro camión.
 *
 * El vencimiento se mide con `hoy_de_bodega()` y no con `current_date`: el servidor vive en
 * UTC y a las seis de la tarde de Honduras ya es mañana allá. Esa confusión ya costó dos
 * arreglos (0139 y 0143).
 *
 * Los filtros se aplican al quant **antes** de sumar, que es la única forma de que «lo que
 * vence en 30 días en la zona F3» signifique algo: filtrar después de sumar daría el total del
 * producto entero por el hecho de tener un lote que cumple.
 */

create or replace function existencia_resumen(
  p_texto text default null,
  p_zona text default null,
  p_clase text default null,
  p_donde text default null,
  p_vence_en integer default null,
  p_solo text default null
) returns table (
  product_id uuid,
  sku text,
  producto text,
  clase text,
  unidades numeric,
  apartadas numeric,
  disponibles numeric,
  por_caja integer,
  posiciones integer,
  pallets integer,
  lotes integer,
  proximo date,
  dias integer,
  renglones integer
)
language sql stable set search_path = public as $f$
  with dia as (select hoy_de_bodega() as hoy),
  quants as (
    select
      s.product_id,
      s.location_id,
      s.lpn_id,
      s.lot,
      s.expiry_date,
      s.qty_base,
      s.qty_allocated,
      p.sku,
      p.name,
      coalesce(ab.clase, 'C') as clase
    from stock s
    join product p on p.id = s.product_id
    join location l on l.id = s.location_id
    join lane la on la.id = l.lane_id
    join zone z on z.id = la.zone_id
    left join producto_abc ab on ab.product_id = p.id
    cross join dia d
    where s.qty_base > 0
      -- El SKU y el nombre se escriben a medias; el código base se teclea entero o no sirve.
      and (
        p_texto is null
        or p.sku ilike '%' || p_texto || '%'
        or p.name ilike '%' || p_texto || '%'
        or p.base_code = p_texto
      )
      and (p_zona is null or z.code = p_zona)
      and (p_clase is null or coalesce(ab.clase, 'C') = p_clase)
      -- Piso y rack no son un gusto de quien mira: deciden quién puede ir por el pallet.
      and (
        p_donde is null
        or (p_donde = 'piso' and coalesce(l.level, 0) = 0)
        or (p_donde = 'rack' and coalesce(l.level, 0) > 0)
      )
      -- «Vence dentro de N días» incluye lo ya vencido, que es lo primero que hay que ver.
      and (
        p_vence_en is null
        or (s.expiry_date is not null and s.expiry_date - d.hoy <= p_vence_en)
      )
      and (
        p_solo is null
        or (p_solo = 'disponible' and s.qty_base - s.qty_allocated > 0)
        or (p_solo = 'apartado' and s.qty_allocated > 0)
        or (p_solo = 'vencido' and s.expiry_date is not null and s.expiry_date < d.hoy)
      )
  ),
  junto as (
    select
      q.product_id,
      q.sku,
      q.name as producto,
      q.clase,
      sum(q.qty_base) as unidades,
      sum(q.qty_allocated) as apartadas,
      sum(q.qty_base - q.qty_allocated) as disponibles,
      coalesce(max(pl.qty_base_units), 1)::integer as por_caja,
      count(distinct q.location_id)::integer as posiciones,
      -- El pallet nulo es producto suelto en una posición de picking, y no es un pallet.
      count(distinct q.lpn_id)::integer as pallets,
      count(distinct q.lot)::integer as lotes,
      min(q.expiry_date) as proximo
    from quants q
    left join packaging_level pl on pl.product_id = q.product_id and pl.code = 'CASE'
    group by q.product_id, q.sku, q.name, q.clase
  )
  select j.*, (j.proximo - (select hoy from dia))::integer as dias, count(*) over ()::integer
  from junto j
  order by j.sku;
$f$;

comment on function existencia_resumen(text, text, text, text, integer, text) is
  'La existencia sumada por producto, con los filtros aplicados al quant antes de sumar. '
  'p_donde es piso o rack; p_solo es disponible, apartado o vencido; p_vence_en son días desde '
  'hoy en la bodega e incluye lo vencido.';

-- Postgres le da `execute` a `public` a toda función nueva. Las filas las tapa el RLS de
-- `stock`, pero la existencia de la bodega no se le contesta a quien no ha entrado.
revoke execute on function existencia_resumen(text, text, text, text, integer, text) from public;

grant execute on function existencia_resumen to authenticated;
