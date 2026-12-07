/**
 * El histórico de los camiones que entraron y salieron.
 *
 * La bodega no tenía dónde mirar atrás. Ingreso y Despacho enseñan lo que está pasando ahora;
 * en cuanto un camión se cierra desaparece de la pantalla, y lo que trajo o se llevó queda
 * sólo en las tablas. Las preguntas que llegan después —«¿cuándo salió este producto y en qué
 * camión?», «¿qué camión llegó corto la semana pasada y por qué?», «¿cuánto nos descuadró la
 * hoja de SAP este mes?»— no se podían contestar sin entrar a la base.
 *
 * **Se arma con los documentos, no con el libro mayor, y es a propósito.** El libro mayor se
 * vació el 3 de diciembre para bajar del tope de Supabase, así que el rastro de movimientos de
 * antes de esa fecha no existe. `inbound_doc`, `inbound_pallet`, `sales_order` y `order_line`
 * no se tocaron: ahí está lo que cada camión trajo y se llevó, con sus horas.
 *
 * Dos sentidos y dos preguntas distintas, así que dos funciones: al que entra se le compara
 * con la hoja de SAP, y al que sale con lo que el chequeador dijo que subió.
 *
 * Y el histórico es lo que **pasó**, no lo que SAP anunció: de los 969 pedidos del ZRDN, un
 * camión entra aquí cuando se cerró o cuando ya bajó —o se dio por no llegado— algún pallet.
 * Los demás son lista de espera, y ésa ya la tiene Ingreso.
 *
 * **La hora se arma aquí, con el reloj de la bodega.** El servidor vive en UTC, seis horas
 * adelante de Honduras, así que a las seis de la tarde allá una fecha cruda ya dice mañana. Ya
 * pasó dos veces (0139 y 0143). Por eso estas funciones devuelven la hora **en texto, ya
 * armada**, y no un `timestamptz` que cada pantalla formatee a su manera.
 */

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
      -- Cuándo pasó: el último pallet que bajó, y si no bajó ninguno, cuándo se cerró.
      coalesce(max(p.received_at), d.updated_at) as cuando_at,
      count(p.id)::integer as pallets,
      count(p.id) filter (where p.received_at is not null)::integer as recibidos,
      count(p.id) filter (where p.no_llego_at is not null)::integer as no_llegaron,
      coalesce(d.cajas_sap, 0) as cajas_sap,
      -- Lo que decía la hoja de los pallets que de verdad bajaron, para poder compararlo con
      -- lo que se contó. El que no llegó no entra en ninguna de las dos.
      coalesce(sum(p.qty_cases) filter (where p.received_at is not null), 0) as cajas_hoja,
      coalesce(
        sum(coalesce(p.received_cases, p.qty_cases)) filter (where p.received_at is not null),
        0
      ) as cajas_contadas,
      count(distinct p.product_id) filter (where p.received_at is not null)::integer as productos,
      -- Cuánto duró la descarga, del primer pallet al último.
      (extract(epoch from (max(p.received_at) - min(p.received_at))) / 60)::integer as minutos,
      d.cierre_nota as nota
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
      -- La fecha se mira sobre un agregado, así que va aquí y no arriba.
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
    j.productos, j.minutos, j.nota, count(*) over ()::integer
  from junto j
  order by j.cuando_at desc nulls last;
$f$;

comment on function historico_de_ingresos(text, text, integer, text) is
  'Los camiones que descargaron, del último hacia atrás. p_texto busca por pedido, transporte, '
  'entrega, planta o producto; p_solo es corto, descuadre o sin_aviso. La hora viene armada '
  'con el reloj de la bodega.';

revoke execute on function historico_de_ingresos(text, text, integer, text) from public;
grant execute on function historico_de_ingresos to authenticated;

/** Lo que trajo un camión, pallet por pallet: la hoja contra lo contado, y dónde se guardó. */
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
    p.no_llego_at is not null
  from inbound_detail v
  join inbound_pallet p on p.id = v.id
  left join lpn l on l.id = v.received_lpn_id
  where v.doc_id = p_doc_id
  order by v.received_at nulls last, v.pallet_code;
$f$;

revoke execute on function detalle_de_ingreso(uuid) from public;
grant execute on function detalle_de_ingreso to authenticated;

create or replace function historico_de_despachos(
  p_texto text default null,
  p_anden text default null,
  p_dias integer default 30,
  p_solo text default null
) returns table (
  id uuid,
  code text,
  transporte text,
  entregas text[],
  cliente text,
  anden text,
  cuando text,
  lineas integer,
  pedidas numeric,
  subieron numeric,
  productos integer,
  chequeadas integer,
  minutos integer,
  nota text,
  abrio text,
  chequeo text,
  renglones integer
)
language sql stable set search_path = public as $f$
  with junto as (
    select
      o.id,
      o.code,
      o.transporte,
      o.entregas,
      o.customer as cliente,
      dd.code as anden,
      o.shipped_at as cuando_at,
      count(ol.id)::integer as lineas,
      coalesce(sum(ol.qty_base), 0) as pedidas,
      -- Lo que subió de verdad: lo que el chequeador corrigió y, donde no corrigió nada, lo
      -- que se surtió. Es la misma cuenta que la pantalla del andén canta al escanear.
      coalesce(
        sum(coalesce(ol.checked_qty_base, surtido_de_linea(ol.id)))
          filter (where ol.checked_at is not null),
        0
      ) as subieron,
      count(distinct ol.product_id)::integer as productos,
      count(ol.id) filter (where ol.checked_at is not null)::integer as chequeadas,
      (extract(epoch from (o.shipped_at - o.released_at)) / 60)::integer as minutos,
      o.ship_note as nota,
      quien.full_name as abrio,
      -- Quién chequeó: normalmente uno, y si fueron dos salen los dos.
      (
        select string_agg(distinct pr.full_name, ', ')
        from order_line l
        join profile pr on pr.id = l.checked_by
        where l.order_id = o.id
      ) as chequeo
    from sales_order o
    left join dock_door dd on dd.id = o.dock_door_id
    left join profile quien on quien.id = o.released_by
    left join order_line ol on ol.order_id = o.id
    where o.shipped_at is not null
      and (p_dias is null or o.shipped_at >= now() - make_interval(days => p_dias))
      and (p_anden is null or dd.code = p_anden)
      and (
        p_texto is null
        or o.code ilike '%' || p_texto || '%'
        or o.transporte ilike '%' || p_texto || '%'
        or o.customer ilike '%' || p_texto || '%'
        or exists (
          select 1 from unnest(coalesce(o.entregas, '{}')) e where e ilike '%' || p_texto || '%'
        )
        or exists (
          select 1
          from order_line l
          join product pr on pr.id = l.product_id
          where l.order_id = o.id
            and (pr.sku ilike '%' || p_texto || '%' or pr.name ilike '%' || p_texto || '%')
        )
      )
    group by o.id, o.code, o.transporte, o.entregas, o.customer, dd.code, o.shipped_at,
             o.released_at, o.ship_note, quien.full_name
    having
      p_solo is null
      -- Salió corto: lo que subió no llegó a lo pedido. Es el renglón que se va a reclamar.
      or (
        p_solo = 'corto'
        and coalesce(
              sum(coalesce(ol.checked_qty_base, surtido_de_linea(ol.id)))
                filter (where ol.checked_at is not null),
              0
            ) < coalesce(sum(ol.qty_base), 0)
      )
      -- Y el que salió sin que nadie chequeara todas sus líneas.
      or (
        p_solo = 'sin_chequear'
        and count(ol.id) filter (where ol.checked_at is not null) < count(ol.id)
      )
  )
  select
    j.id, j.code, j.transporte, j.entregas, j.cliente, j.anden,
    to_char(j.cuando_at at time zone reloj_de_bodega(), 'DD/MM/YYYY HH24:MI'),
    j.lineas, j.pedidas, j.subieron, j.productos, j.chequeadas, j.minutos, j.nota,
    j.abrio, j.chequeo, count(*) over ()::integer
  from junto j
  order by j.cuando_at desc;
$f$;

comment on function historico_de_despachos(text, text, integer, text) is
  'Los camiones que salieron, del último hacia atrás. p_texto busca por transporte, entrega, '
  'cliente o producto; p_solo es corto o sin_chequear. La hora viene armada con el reloj de '
  'la bodega.';

revoke execute on function historico_de_despachos(text, text, integer, text) from public;
grant execute on function historico_de_despachos to authenticated;

/**
 * Lo que se llevó un camión, línea por línea, y de qué posiciones salió.
 *
 * Es «que salga el producto de lo que salió»: la hoja con lo pedido, lo que se surtió, lo que
 * el chequeador dijo que subió, y los huecos de donde se bajó cada cosa.
 */
create or replace function detalle_de_despacho(p_order_id uuid)
returns table (
  linea smallint,
  sku text,
  producto text,
  por_caja integer,
  pedidas numeric,
  surtidas numeric,
  subieron numeric,
  chequeada boolean,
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
    case when ol.checked_at is null then null
         else coalesce(ol.checked_qty_base, surtido_de_linea(ol.id)) end,
    ol.checked_at is not null,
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
  where ol.order_id = p_order_id
  order by ol.line_no;
$f$;

revoke execute on function detalle_de_despacho(uuid) from public;
grant execute on function detalle_de_despacho to authenticated;
