/**
 * Lo que nadie chequeó no es cero.
 *
 * El histórico decía del camión SINT-TAB023 que salió con **0 unidades** y que le **faltaron
 * 32,064**, en rojo. No es verdad: ese camión salió, y su propia nota dice «solo subio un
 * pallet completo». Lo que pasó es que nadie chequeó ni una de sus cinco líneas.
 *
 * `subieron` sumaba sólo las líneas chequeadas, así que un camión sin chequear daba cero, y la
 * pantalla convertía ese cero en «faltaron todas». Son dos cosas distintas y la pantalla las
 * decía igual:
 *
 *   - **subió cero** — se chequeó y no subió nada;
 *   - **no se sabe** — nadie lo chequeó, o se chequeó sin corregir y lo que se surtió ya no
 *     consta en ninguna parte.
 *
 * Lo segundo pasa de verdad y no se puede arreglar con más consultas: cuando un camión sale,
 * sus apartados se consumen, y el rastro de los movimientos —lo único que quedaba— se vació el
 * 3 de diciembre. De los ocho camiones que han salido, cinco no tienen con qué contestar qué
 * subió. Inventarles un cero es peor que decir que no se sabe.
 *
 * Así que las dos funciones devuelven ahora `sin_dato`: cuántas líneas salieron sin número de
 * lo que subió. Con eso la pantalla puede callarse donde no sabe, y el filtro de «salió corto»
 * deja de señalar camiones de los que no consta nada: un camión corto es uno que se chequeó y
 * subió menos, no uno que nadie miró.
 *
 * Una línea tiene número si el chequeador escribió uno, o si sus apartados siguen ahí con la
 * tarea cerrada. Lo demás es no saber.
 */

-- Las dos ganan una columna, y `create or replace` no puede cambiarle el tipo de retorno a una
-- función que ya existe: hay que soltarla. Los permisos se vuelven a poner abajo, uno por uno,
-- porque un `drop` se los lleva.
drop function if exists historico_de_despachos(text, text, integer, text);
drop function if exists detalle_de_despacho(uuid);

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
  sin_dato integer,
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
      -- Lo que subió, de las líneas que tienen con qué contestarlo: lo que el chequeador
      -- corrigió y, donde no corrigió nada, lo que se surtió.
      coalesce(
        sum(coalesce(ol.checked_qty_base, surtido_de_linea(ol.id)))
          filter (
            where ol.checked_qty_base is not null or surtido_de_linea(ol.id) > 0
          ),
        0
      ) as subieron,
      -- Y de cuántas no consta nada. Sin esto, su cero se lee como «no subió».
      count(ol.id) filter (
        where ol.checked_qty_base is null and coalesce(surtido_de_linea(ol.id), 0) = 0
      )::integer as sin_dato,
      count(distinct ol.product_id)::integer as productos,
      count(ol.id) filter (where ol.checked_at is not null)::integer as chequeadas,
      (extract(epoch from (o.shipped_at - o.released_at)) / 60)::integer as minutos,
      o.ship_note as nota,
      quien.full_name as abrio,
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
      /*
        Salió corto es: se chequeó, hay número, y el número es menor que lo pedido. El camión
        del que no consta nada no entra, porque de ése no se sabe si salió corto o completo, y
        señalarlo sería acusar a la bodega de un faltante que nadie midió.
      */
      or (
        p_solo = 'corto'
        and count(ol.id) filter (
              where ol.checked_qty_base is null and coalesce(surtido_de_linea(ol.id), 0) = 0
            ) = 0
        and coalesce(
              sum(coalesce(ol.checked_qty_base, surtido_de_linea(ol.id)))
                filter (
                  where ol.checked_qty_base is not null or surtido_de_linea(ol.id) > 0
                ),
              0
            ) < coalesce(sum(ol.qty_base), 0)
      )
      or (
        p_solo = 'sin_chequear'
        and count(ol.id) filter (where ol.checked_at is not null) < count(ol.id)
      )
  )
  select
    j.id, j.code, j.transporte, j.entregas, j.cliente, j.anden,
    to_char(j.cuando_at at time zone reloj_de_bodega(), 'DD/MM/YYYY HH24:MI'),
    j.lineas, j.pedidas, j.subieron, j.sin_dato, j.productos, j.chequeadas, j.minutos, j.nota,
    j.abrio, j.chequeo, count(*) over ()::integer
  from junto j
  order by j.cuando_at desc;
$f$;

comment on function historico_de_despachos(text, text, integer, text) is
  'Los camiones que salieron, del último hacia atrás. p_texto busca por transporte, entrega, '
  'cliente o producto; p_solo es corto o sin_chequear. `sin_dato` son las líneas que salieron '
  'sin número de lo que subió: donde eso no es cero, `subieron` está incompleto y no se puede '
  'restar de lo pedido. La hora viene armada con el reloj de la bodega.';

revoke execute on function historico_de_despachos(text, text, integer, text) from public;
grant execute on function historico_de_despachos to authenticated;

/**
 * Y lo mismo línea por línea, con una columna que lo diga: `consta`.
 *
 * No se dice con un nulo en `subieron` a propósito. El generador de tipos da por no anulable
 * toda columna de una función que devuelve tabla, así que un nulo ahí viaja como cero hasta la
 * pantalla y la mentira vuelve por la puerta de atrás. Un booleano aparte sobrevive a que los
 * tipos se regeneren.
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
  consta boolean,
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
    coalesce(ol.checked_qty_base, surtido_de_linea(ol.id)),
    ol.checked_qty_base is not null or surtido_de_linea(ol.id) > 0,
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
