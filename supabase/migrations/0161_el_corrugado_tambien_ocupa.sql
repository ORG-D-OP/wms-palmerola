/**
 * El corrugado también ocupa.
 *
 * El tablero decía «Corrugado y pallet de retorno: 0 de 11» mientras la pantalla de
 * Retornables enseñaba cinco posiciones con cosa adentro —240, 180, 120 y 60 de corrugado, y
 * 35 ramplas—. Las dos leían bien su propia fuente y juntas se contradecían en pantalla.
 *
 * `area_occupancy` cuenta ocupada la posición que tiene una fila en `stock`, y los retornables
 * no están en `stock`: no son producto, no tienen lote ni vencimiento ni matrícula, y por eso
 * desde la 0037 viven en `returnable_count`. Así que esas once posiciones no pueden salir
 * ocupadas nunca, por muchas tarimas que haya apiladas.
 *
 * La cuenta mira ahora las dos cosas. No cambia nada en las demás áreas: una posición de
 * producto no tiene cuenta de retornables, y una de retornables no tiene existencia.
 */

create or replace view area_occupancy as
  select
    a.code,
    a.name,
    tp.is_virtual,
    count(l.id)::integer as total,
    count(l.id) filter (
      where exists (select 1 from stock s where s.location_id = l.id and s.qty_base > 0)
         or exists (select 1 from returnable_count c where c.location_id = l.id and c.qty > 0)
    )::integer as ocupadas,
    tp.is_terminal as es_terminal,
    case when tp.is_terminal then (
      select count(*)::integer from stock_movement m
      where m.reason_code in (select code from motivo_de_desguace)
    ) end as sacado,
    case when tp.is_terminal then (
      select coalesce(sum(m.qty_base), 0) from stock_movement m
      where m.reason_code in (select code from motivo_de_desguace)
    ) end as unidades_fuera
  from area a
  join area_type tp on tp.code = a.type_code
  left join location_area lar on lar.area_id = a.id and lar.valid_to is null
  left join location l on l.id = lar.location_id and l.retired_at is null
  where a.is_active
  group by a.code, a.name, tp.is_virtual, tp.is_terminal;

comment on view area_occupancy is
  'Cuántas posiciones tiene cada área y cuántas tienen algo. «Algo» es existencia o cuenta de '
  'retornables: el corrugado y las tarimas vacías no están en `stock` y ocupan igual.';
