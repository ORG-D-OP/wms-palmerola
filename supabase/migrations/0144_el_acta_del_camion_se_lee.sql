-- Cerrar el camión no decía nada, y la corrección de cajas no se veía en la lista.
--
-- Probando a clic: recibí dos pallets de veintiocho, corregí uno de 16 cajas a 12, y cerré el
-- camión corto con su razón. La base lo guardó todo bien —dos recibidos, 28 cajas, veintiséis
-- marcados como no llegados, la razón escrita— y la pantalla volvió al principio sin una
-- palabra. El que acaba de cerrar un camión no tiene cómo saber si se cerró ni qué entró.
--
-- Y la lista seguía diciendo «16 cajas» en el pallet que corregí a 12, porque `inbound_detail`
-- enseña lo que dice la hoja y no lo que se contó. La hoja hace falta —es contra lo que se
-- compara— pero sola miente.
--
-- Dos cosas, entonces: la vista lleva las cajas contadas, y hay un acta que se puede leer.

-- La columna va al final: `create or replace view` no deja cambiar el nombre, el sitio ni el
-- tipo de las que ya están.
create or replace view inbound_detail as
select
  p.id,
  p.doc_id,
  d.pedido,
  p.pallet_code,
  p.qty_cases,
  p.lot,
  p.expiry_date,
  p.received_at,
  p.received_lpn_id,
  pr.id as product_id,
  pr.sku,
  pr.name,
  pr.base_code,
  bt.name as tipo_caja,
  destino.code as destino,
  -- Las cajas que se contaron en el andén. Nula mientras el pallet no se haya bajado.
  p.received_cases
from inbound_pallet p
join inbound_doc d on d.id = p.doc_id
join product pr on pr.id = p.product_id
left join packaging_level pl on pl.product_id = pr.id and pl.code = 'CASE'
left join box_type bt on bt.code = pl.box_type_code
left join lateral (
  select coalesce(
    (
      select l.code
      from task t
      join location l on l.id = t.to_location_id
      where t.lpn_id = p.received_lpn_id and t.type = 'PUTAWAY' and t.status <> 'CANCELLED'
      order by t.created_at desc
      limit 1
    ),
    (
      select l.code
      from stock s
      join location l on l.id = s.location_id
      where s.lpn_id = p.received_lpn_id and s.qty_base > 0
      limit 1
    )
  ) as code
) destino on true;

grant select on inbound_detail to authenticated;

/**
 * El acta del camión: lo que la hoja decía y lo que entró de verdad.
 *
 * Una sola fila, y por eso una función y no una vista: PostgREST corta en mil filas sin
 * avisar, y una vista de resumen invita a filtrarla desde la pantalla.
 *
 * Vale para cualquier ingreso, abierto o cerrado. Un camión a ciegas no tiene lista, así que
 * ahí `pallets` es cero y lo único cierto es lo recibido.
 */
create or replace function acta_de_ingreso(p_pedido text)
returns table (
  pedido text,
  sin_aviso boolean,
  cerrado boolean,
  nota text,
  pallets integer,
  recibidos integer,
  no_llegaron integer,
  cajas_hoja numeric,
  cajas_contadas numeric
)
language sql
security definer
set search_path = public
as $f$
  select
    d.pedido,
    d.sin_aviso,
    d.status = 'CLOSED',
    d.cierre_nota,
    count(p.id)::integer,
    count(p.id) filter (where p.received_at is not null)::integer,
    count(p.id) filter (where p.no_llego_at is not null)::integer,
    coalesce(sum(p.qty_cases) filter (where p.received_at is not null), 0),
    coalesce(sum(coalesce(p.received_cases, p.qty_cases)) filter (where p.received_at is not null), 0)
  from inbound_doc d
  left join inbound_pallet p on p.doc_id = d.id
  where d.pedido = p_pedido
  group by d.id, d.pedido, d.sin_aviso, d.status, d.cierre_nota;
$f$;

grant execute on function acta_de_ingreso to authenticated;
