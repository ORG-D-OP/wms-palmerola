/**
 * Los camiones que hay en un andén.
 *
 * Hoy, con dos camiones abiertos —uno en el andén 5 y otro en el 7—, el chequeador no puede
 * pasar de uno al otro. `despacho_en_curso()` devuelve **uno solo** (`limit 1`), el de su
 * andén o el último que abrió, y la pantalla lo pone puesto; para llegar al otro hay que
 * saberse de memoria su número de transporte y teclearlo. Si sale de la pantalla, vuelve al
 * mismo. Eso no es una cola de trabajo, es un camión pegado.
 *
 * **Esto no es la lista que quitamos en el PR 176.** Aquella era el índice de SAP: los
 * seiscientos y pico camiones que no han salido, de los que la bodega no sabe ni cuál llega
 * hoy ni a qué andén, y que no son trabajo de nadie. Ésta es otra cosa: los camiones que
 * **están en un andén ahora**, abiertos, con su hoja a medio chequear. Ésos sí son trabajo, y
 * son dos o tres, no seiscientos.
 *
 * Y el trabajo es del andén, no de la persona: lo que un chequeador deja a medias lo sigue el
 * que entra, porque el camión está en el andén y la hoja está en la base. Esta función no
 * mira `auth.uid()` en ninguna parte, a propósito.
 *
 * `p_anden` en nulo devuelve los de todos los andenes, que es lo que pide la pantalla de una
 * sola vez: con eso pinta cuántos camiones tiene cada andén sin una consulta por andén. Son
 * pocos —los abiertos, no los de SAP—, así que traerlos todos sale más barato que preguntar
 * ocho veces.
 */

create or replace function camiones_en_despacho(p_anden text default null)
returns table (
  id uuid,
  code text,
  transporte text,
  cliente text,
  entregas text[],
  anden text,
  estado text,
  lineas integer,
  chequeadas integer,
  pendientes integer,
  marchamos integer,
  abrio text,
  chequeo text,
  cuando text
)
language sql stable set search_path = public as $f$
  select
    o.id,
    o.code,
    o.transporte,
    o.customer,
    o.entregas,
    dd.code,
    o.status::text,
    count(ol.id)::integer,
    count(ol.id) filter (where ol.checked_at is not null)::integer,
    -- Tareas de surtido vivas: con alguna abierta el camión todavía se está cargando.
    (
      select count(*)::integer
      from order_line l
      join allocation a on a.order_line_id = l.id
      join task t on t.id = a.task_id
      where l.order_id = o.id and t.status in ('READY', 'ASSIGNED', 'IN_PROGRESS', 'BLOCKED')
    ),
    (select count(*)::integer from despacho_marchamo m where m.order_id = o.id),
    quien.full_name,
    -- Quién lo está chequeando, que es lo que dice si hay otro metido en esta hoja.
    (
      select string_agg(distinct pr.full_name, ', ')
      from order_line l
      join profile pr on pr.id = l.checked_by
      where l.order_id = o.id
    ),
    to_char(o.released_at at time zone reloj_de_bodega(), 'DD/MM/YYYY HH24:MI')
  from sales_order o
  left join dock_door dd on dd.id = o.dock_door_id
  left join profile quien on quien.id = o.released_by
  left join order_line ol on ol.order_id = o.id
  where o.status in ('RELEASED', 'PICKING', 'PICKED')
    and (p_anden is null or dd.code = p_anden)
  group by o.id, o.code, o.transporte, o.customer, o.entregas, dd.code, o.status,
           o.released_at, quien.full_name
  order by o.released_at desc nulls last;
$f$;

comment on function camiones_en_despacho(text) is
  'Los camiones abiertos en un andén, o en todos si p_anden va en nulo. No son los de SAP: '
  'son los que están cargando ahora, y son trabajo del andén y no de quien los abrió, así que '
  'esto no mira quién pregunta. La hora viene armada con el reloj de la bodega.';

revoke execute on function camiones_en_despacho(text) from public;
grant execute on function camiones_en_despacho to authenticated;
