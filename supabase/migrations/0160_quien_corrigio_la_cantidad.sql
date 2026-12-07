/**
 * Quién corrigió la cantidad.
 *
 * El chequeo ya es por línea: `verificar_linea` pone `checked_by = auth.uid()` en cada línea
 * que marca, y sólo en las que nadie había marcado. Así que un camión que empieza Ana y
 * termina Beto queda con las de Ana a nombre de Ana y las de Beto a nombre de Beto. Eso está
 * bien y ahora hay una prueba que lo sujeta.
 *
 * Lo que faltaba es la otra firma. Cuando Beto **corrige la cantidad** de una línea que marcó
 * Ana, `corregir_chequeo_en_unidades` deja `checked_by` como estaba —bien, la chequeó Ana— y
 * no guarda en ninguna parte que el número lo cambió Beto. Y el número es lo que se discute
 * cuando mañana aparece un faltante: quien va a tener que explicar por qué puso 24 en vez de
 * 48 es Beto, no Ana.
 *
 * Dos firmas distintas porque son dos actos distintos: quién comprobó la línea y quién puso
 * la cantidad. Lo estampa un disparador, para que valga venga el cambio de donde venga.
 */

alter table order_line add column if not exists corregido_by uuid references profile(id);
alter table order_line add column if not exists corregido_at timestamptz;

comment on column order_line.corregido_by is
  'Quién cambió `checked_qty_base` por última vez. Distinto de `checked_by`: una cosa es '
  'comprobar la línea y otra poner la cantidad, y no siempre es la misma persona.';

create or replace function anotar_quien_corrigio() returns trigger
language plpgsql security definer set search_path = public as $f$
begin
  -- Sólo cuando el número cambia de verdad: volver a guardar el mismo no es corregir.
  if new.checked_qty_base is distinct from old.checked_qty_base then
    new.corregido_by := auth.uid();
    new.corregido_at := now();
  end if;
  return new;
end;
$f$;

drop trigger if exists anotar_quien_corrigio on order_line;
create trigger anotar_quien_corrigio
  before update of checked_qty_base on order_line
  for each row execute function anotar_quien_corrigio();

-- Y el detalle lo dice, al lado de quién la chequeó.
drop function if exists detalle_de_despacho(uuid);

create or replace function detalle_de_despacho(p_order_id uuid)
returns table (
  linea smallint,
  sku text,
  producto text,
  por_caja integer,
  pedidas numeric,
  surtidas numeric,
  subieron numeric,
  consta boolean,
  chequeada boolean,
  chequeo text,
  corrigio text,
  desde text[]
)
language sql stable set search_path = public as $f$
  select
    ol.line_no,
    p.sku,
    p.name,
    coalesce(pl.qty_base_units, 1)::integer,
    ol.qty_base,
    surtido_de_linea(ol.id),
    coalesce(ol.checked_qty_base, surtido_de_linea(ol.id)),
    ol.checked_qty_base is not null or surtido_de_linea(ol.id) > 0,
    ol.checked_at is not null,
    quien.full_name,
    -- Sólo cuando no es el mismo: «chequeó Ana · corrigió Ana» no le dice nada a nadie.
    case when otro.id is distinct from quien.id then otro.full_name end,
    (
      select array_agg(distinct l.code order by l.code)
      from allocation a
      join task t on t.id = a.task_id
      join location l on l.id = t.from_location_id
      where a.order_line_id = ol.id
    )
  from order_line ol
  join product p on p.id = ol.product_id
  left join packaging_level pl on pl.product_id = p.id and pl.code = 'CASE'
  left join profile quien on quien.id = ol.checked_by
  left join profile otro on otro.id = ol.corregido_by
  where ol.order_id = p_order_id
  order by ol.line_no;
$f$;

revoke execute on function detalle_de_despacho(uuid) from public;
grant execute on function detalle_de_despacho to authenticated;
