/**
 * Lo que está por vencerse no se ve en ninguna parte.
 *
 * La 0077 enseñó al sistema a **no surtir** lo vencido, y ahí se quedó: lo aparta del reparto
 * y nadie se entera. No hay una sola pantalla que conteste «¿qué se me vence este mes?», que
 * es la pregunta con la que se decide bajar un precio, mandar una promoción o devolverle el
 * lote al proveedor mientras todavía vale algo. Y tampoco hay ninguna que enseñe lo que **ya**
 * venció, que es lo que más corre prisa: hoy se descubre cuando el reparto lo salta.
 *
 * Con cuántos días de anticipación se avisa es del sitio, no del código: José pidió 45 para
 * empezar, pero el que planea quiere mirar 120 y el que corre, 7. Son **dos parámetros
 * distintos** y por eso son dos columnas:
 *
 * - `expiry_block_days` (0077) es el **margen de salida**: cuántos días antes de la fecha el
 *   producto deja de poder surtirse. Hoy en cero: sólo lo ya vencido no sale.
 * - `expiry_warning_days`, el de aquí, es el **horizonte de aviso**: hasta dónde mira la
 *   pantalla. No bloquea nada; sólo decide qué se enseña.
 *
 * El día es el de la bodega —`hoy_de_bodega()`, de la 0077, que sale de `site.time_zone`— y no
 * el del servidor: Postgres corre en UTC, donde «hoy» cambia a media tarde de Comayagua, y con
 * `current_date` la lista de la noche saldría corrida un día.
 */
alter table site add column if not exists expiry_warning_days smallint not null default 45;

alter table site drop constraint if exists site_expiry_warning_days_ck;
alter table site add constraint site_expiry_warning_days_ck
  check (expiry_warning_days between 1 and 365);

comment on column site.expiry_warning_days is
  'Hasta cuántos días adelante avisa la pantalla de vencimientos. Es el horizonte del aviso, '
  'no el margen con el que el producto deja de surtirse: ése es expiry_block_days.';

create or replace function horizonte_de_vencimiento() returns smallint
language sql stable set search_path = public as $f$
  select coalesce(min(expiry_warning_days), 45)::smallint from site;
$f$;

/**
 * Lo que vence dentro del horizonte, y lo que ya venció, de lo que falta menos a lo que falta
 * más. Negativo es vencido; **cero es hoy, que todavía no está vencido**.
 *
 * Es una función y no una vista con filtro porque PostgREST corta en mil filas sin decirlo, y
 * hay 5,295 posiciones con existencia: a 120 días una lista posición por posición se pasa y se
 * queda muda. Esto viene agregado por producto, lote y fecha —un lote parado en ocho huecos es
 * un renglón con sus ocho posiciones—, que además es como se lee: lo que se decide es qué
 * hacer con el lote, no con el hueco. `renglones` dice cuántos hay en total, contados antes de
 * cualquier recorte, para que la pantalla pueda avisar que está enseñando sólo los primeros.
 *
 * Sale todo lo que tenga saldo y fecha, esté donde esté: lo retenido en calidad vence igual, y
 * del desguace no hay nada que decir porque eso ya salió del inventario (0132).
 */
create or replace function por_vencer(p_dias integer default null)
returns table (
  product_id uuid,
  sku text,
  producto text,
  lot text,
  expiry_date date,
  dias integer,
  unidades numeric,
  apartadas numeric,
  por_caja integer,
  posiciones text[],
  renglones integer
)
language sql stable set search_path = public as $f$
  with dia as (
    select hoy_de_bodega() as hoy, coalesce(p_dias, horizonte_de_vencimiento()) as horizonte
  ),
  junto as (
    select
      p.id,
      p.sku,
      p.name,
      s.lot,
      s.expiry_date,
      (s.expiry_date - d.hoy)::integer as dias,
      sum(s.qty_base) as unidades,
      sum(s.qty_allocated) as apartadas,
      coalesce(max(pl.qty_base_units), 1)::integer as por_caja,
      array_agg(distinct l.code order by l.code) as posiciones
    from stock s
    join product p on p.id = s.product_id
    join location l on l.id = s.location_id
    cross join dia d
    left join packaging_level pl on pl.product_id = p.id and pl.code = 'CASE'
    where s.qty_base > 0
      and s.expiry_date is not null
      and s.expiry_date - d.hoy <= d.horizonte
    group by p.id, p.sku, p.name, s.lot, s.expiry_date, d.hoy
  )
  select j.*, count(*) over ()::integer
  from junto j
  order by j.expiry_date, j.sku, j.lot;
$f$;

grant execute on function horizonte_de_vencimiento to authenticated;
grant execute on function por_vencer to authenticated;
