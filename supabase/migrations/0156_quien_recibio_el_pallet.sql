/**
 * Quién recibió cada pallet.
 *
 * El histórico de despachos dice quién chequeó el camión, porque `order_line.checked_by` lo
 * guarda desde la 0109. El de ingresos no podía decirlo: `inbound_pallet` no tenía dónde. Y es
 * el mismo dato y la misma pregunta —«¿quién contó esto?»— la que se hace cuando un pallet
 * llegó con menos cajas de las que decía la hoja.
 *
 * Lo estampa un disparador y no las tres funciones que reciben —`recibir_del_documento`,
 * `recibir_mixto` y `recibir_sin_aviso`—, por dos razones: son tres y mañana puede haber una
 * cuarta que nadie se acuerde de tocar, y así la regla vive donde no se puede esquivar. El
 * mismo patrón que `anotar_anden` ya usa en esta tabla.
 *
 * **Lo de antes se queda en blanco, y eso es correcto.** No hay de dónde sacarlo: el rastro de
 * movimientos, que llevaba el actor de cada recibo, se vació el 3 de diciembre. Las pantallas
 * no dicen un nombre cuando no lo hay, en vez de inventar uno.
 */

alter table inbound_pallet add column if not exists received_by uuid references profile(id);

comment on column inbound_pallet.received_by is
  'Quién bajó y contó este pallet. Lo pone el disparador al marcar `received_at`, así que vale '
  'desde el 07/12/2026; lo anterior está en blanco porque no había dónde guardarlo.';

create or replace function marcar_quien_recibio() returns trigger
language plpgsql security definer set search_path = public as $f$
begin
  -- Sólo al pasar de «no recibido» a «recibido»: una corrección posterior de las cajas no le
  -- cambia el dueño al recibo, que es quien lo bajó y lo contó.
  if new.received_at is not null and new.received_by is null then
    new.received_by := auth.uid();
  end if;
  return new;
end;
$f$;

create trigger anotar_quien_recibio
  before insert or update of received_at on inbound_pallet
  for each row when (new.received_at is not null)
  execute function marcar_quien_recibio();

-- Las dos del histórico ganan el nombre, y `create or replace` no puede cambiarle el tipo de
-- retorno a una función que ya existe. Los permisos se vuelven a poner abajo.
drop function if exists historico_de_ingresos(text, text, integer, text);
drop function if exists detalle_de_ingreso(uuid);

create or replace function historico_de_ingresos(
  p_texto text default null,
  p_anden text default null,
  p_dias integer default 30,
  p_solo text default null
) returns table (
  id uuid,
  pedido text,
  transporte text,
  entrega text,
  planta text,
  anden text,
  estado text,
  sin_aviso boolean,
  cuando text,
  pallets integer,
  recibidos integer,
  no_llegaron integer,
  cajas_sap numeric,
  cajas_hoja numeric,
  cajas_contadas numeric,
  productos integer,
  minutos integer,
  nota text,
  recibieron text,
  renglones integer
)
language sql stable set search_path = public as $f$
  with junto as (
    select
      d.id,
      d.pedido,
      d.transporte,
      d.entrega,
      d.origin_plant as planta,
      dd.code as anden,
      d.status as estado,
      d.sin_aviso,
      coalesce(max(p.received_at), d.updated_at) as cuando_at,
      count(p.id)::integer as pallets,
      count(p.id) filter (where p.received_at is not null)::integer as recibidos,
      count(p.id) filter (where p.no_llego_at is not null)::integer as no_llegaron,
      coalesce(d.cajas_sap, 0) as cajas_sap,
      coalesce(sum(p.qty_cases) filter (where p.received_at is not null), 0) as cajas_hoja,
      coalesce(
        sum(coalesce(p.received_cases, p.qty_cases)) filter (where p.received_at is not null),
        0
      ) as cajas_contadas,
      count(distinct p.product_id) filter (where p.received_at is not null)::integer as productos,
      (extract(epoch from (max(p.received_at) - min(p.received_at))) / 60)::integer as minutos,
      d.cierre_nota as nota,
      -- Quién lo bajó. Normalmente uno; si entre dos descargaron el camión, salen los dos.
      (
        select string_agg(distinct pr.full_name, ', ')
        from inbound_pallet q
        join profile pr on pr.id = q.received_by
        where q.doc_id = d.id
      ) as recibieron
    from inbound_doc d
    left join dock_door dd on dd.id = d.dock_door_id
    left join inbound_pallet p on p.doc_id = d.id
    where
      (
        d.status = 'CLOSED'
        or exists (
          select 1 from inbound_pallet q
          where q.doc_id = d.id and (q.received_at is not null or q.no_llego_at is not null)
        )
      )
      and (p_anden is null or dd.code = p_anden)
      and (
        p_texto is null
        or d.pedido ilike '%' || p_texto || '%'
        or d.transporte ilike '%' || p_texto || '%'
        or d.entrega ilike '%' || p_texto || '%'
        or d.origin_plant ilike '%' || p_texto || '%'
        -- Y por producto, que es la pregunta de trazabilidad: en qué camión vino esto.
        or exists (
          select 1
          from inbound_pallet q
          join product pr on pr.id = q.product_id
          where q.doc_id = d.id
            and (pr.sku ilike '%' || p_texto || '%' or pr.name ilike '%' || p_texto || '%')
        )
      )
    group by d.id, d.pedido, d.transporte, d.entrega, d.origin_plant, dd.code, d.status,
             d.sin_aviso, d.updated_at, d.cajas_sap, d.cierre_nota
    having
      (
        p_dias is null
        or coalesce(max(p.received_at), d.updated_at) >= now() - make_interval(days => p_dias)
      )
      and (
        p_solo is null
        or (p_solo = 'corto' and count(p.id) filter (where p.no_llego_at is not null) > 0)
        or (
          p_solo = 'descuadre'
          and coalesce(sum(p.qty_cases) filter (where p.received_at is not null), 0)
            <> coalesce(
                 sum(coalesce(p.received_cases, p.qty_cases))
                   filter (where p.received_at is not null),
                 0
               )
        )
        or (p_solo = 'sin_aviso' and d.sin_aviso)
      )
  )
  select
    j.id, j.pedido, j.transporte, j.entrega, j.planta, j.anden, j.estado, j.sin_aviso,
    to_char(j.cuando_at at time zone reloj_de_bodega(), 'DD/MM/YYYY HH24:MI'),
    j.pallets, j.recibidos, j.no_llegaron, j.cajas_sap, j.cajas_hoja, j.cajas_contadas,
    j.productos, j.minutos, j.nota, j.recibieron, count(*) over ()::integer
  from junto j
  order by j.cuando_at desc nulls last;
$f$;

comment on function historico_de_ingresos(text, text, integer, text) is
  'Los camiones que descargaron, del último hacia atrás. p_texto busca por pedido, transporte, '
  'entrega, planta o producto; p_solo es corto, descuadre o sin_aviso. `recibieron` va en '
  'blanco en lo anterior al 07/12/2026. La hora viene armada con el reloj de la bodega.';

revoke execute on function historico_de_ingresos(text, text, integer, text) from public;
grant execute on function historico_de_ingresos to authenticated;

/** Lo que trajo un camión, pallet por pallet: la hoja contra lo contado, y quién lo contó. */
create or replace function detalle_de_ingreso(p_doc_id uuid)
returns table (
  pallet text,
  sku text,
  producto text,
  cajas_hoja numeric,
  cajas_contadas numeric,
  lot text,
  expiry_date date,
  destino text,
  matricula text,
  recibido text,
  recibio text,
  no_llego boolean
)
language sql stable set search_path = public as $f$
  select
    v.pallet_code,
    v.sku,
    v.name,
    v.qty_cases,
    coalesce(v.received_cases, v.qty_cases),
    v.lot,
    v.expiry_date,
    v.destino,
    l.code,
    to_char(v.received_at at time zone reloj_de_bodega(), 'DD/MM/YYYY HH24:MI'),
    quien.full_name,
    p.no_llego_at is not null
  from inbound_detail v
  join inbound_pallet p on p.id = v.id
  left join lpn l on l.id = v.received_lpn_id
  left join profile quien on quien.id = p.received_by
  where v.doc_id = p_doc_id
  order by v.received_at nulls last, v.pallet_code;
$f$;

revoke execute on function detalle_de_ingreso(uuid) from public;
grant execute on function detalle_de_ingreso to authenticated;

/**
 * Y en el despacho, quién chequeó **cada línea**.
 *
 * El renglón del histórico ya decía quién chequeó el camión, junto. Pero `checked_by` es por
 * línea, y en un camión que chequean entre dos lo que hace falta saber es quién firmó la que
 * no cuadró. Es el mismo dato que `recibio` en el ingreso, en el mismo sitio.
 */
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
  where ol.order_id = p_order_id
  order by ol.line_no;
$f$;

revoke execute on function detalle_de_despacho(uuid) from public;
grant execute on function detalle_de_despacho to authenticated;
