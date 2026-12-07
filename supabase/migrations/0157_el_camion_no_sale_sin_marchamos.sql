/**
 * El camión no sale sin marchamos.
 *
 * El marchamo es el plastiquito con un número que cierra las puertas del camión. Lo pone el
 * chequeador cuando ya terminó de chequear y antes de cerrar, y pueden ser 1, 2 o 3. Hasta
 * ahora no se anotaba en ninguna parte, así que cuando un cliente dice que el camión llegó
 * abierto no hay con qué contestarle: ni qué número llevaba, ni quién lo puso.
 *
 * Tres decisiones que vale explicar:
 *
 * **1. El candado es un disparador, no una línea dentro de `despachar`.** Igual que
 * `anotar_quien_recibio` en la 0156, y por la misma razón, más una: redeclarar `despachar`
 * aquí serían ciento cincuenta líneas copiadas que mañana se pisan en silencio con la versión
 * de otra migración. El disparador vigila la transición a SHIPPED, venga de donde venga —de
 * `despachar`, de una pantalla futura o de un `update` a mano—, y no se puede esquivar.
 *
 * **Y no está detrás de `p_forzar`.** Un camión corto sí se puede cerrar escribiendo por qué,
 * porque un camión que tiene que salir sale; uno sin marchamos no se cierra de ninguna manera.
 * Esa diferencia es a propósito y es de José: el faltante se explica después, el marchamo no
 * se puede inventar después.
 *
 * **2. Vigila la transición, no el estado.** `old.status is distinct from 'SHIPPED'` deja en
 * paz a los camiones que ya salieron: los ocho que hay salieron sin marchamo porque no había
 * dónde anotarlo, y un `update` cualquiera sobre esas filas no tiene por qué estrellarse. Las
 * inserciones tampoco se tocan, que es por donde entraría una carga de histórico.
 *
 * **Lo de antes se queda en blanco, y eso es correcto.** La pantalla no dice «sin marchamos»
 * en rojo de un camión de noviembre: dice que no se anotaron. Misma regla que `received_by`.
 *
 * **3. Un marchamo no se edita.** La tabla no tiene política de escritura: se entra y se
 * quita por las dos funciones de aquí, y por la API no se puede tocar. Es la lección de la
 * 0128: un registro que existe para que quede escrito qué pasó, y que cualquiera puede
 * reescribir, no sirve de nada. Quitarlo sólo se puede mientras el camión no haya salido —un
 * dígito mal tecleado se arregla—, y en cuanto sale queda congelado.
 */

-- ---------------------------------------------------------------------------
-- 1. Los marchamos de un camión
-- ---------------------------------------------------------------------------

create table if not exists despacho_marchamo (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references sales_order on delete cascade,
  -- Tal como viene escrito en el plastiquito. Sin formato: no lo tenemos, y los de distintas
  -- compras no se parecen entre sí. Lo que haya impreso es lo que sirve para reclamar.
  codigo text not null check (length(trim(codigo)) between 1 and 40),
  puesto_by uuid references profile on delete set null default auth.uid(),
  puesto_at timestamptz not null default now()
);

comment on table despacho_marchamo is
  'Los marchamos con que se cerró un camión: 1, 2 o 3. Los pone el chequeador al terminar de '
  'chequear y antes de cerrar. Vale desde el 07/12/2026; lo anterior no tiene ninguno porque '
  'no había dónde anotarlo.';

-- El mismo número dos veces en el mismo camión es el mismo plastiquito contado dos veces.
-- Se compara normalizado porque `a123` y `A123 ` son el mismo marchamo, y se guarda como lo
-- escribieron, que es lo que hay que poder leer contra el papel.
create unique index if not exists un_marchamo_por_camion
  on despacho_marchamo (order_id, upper(trim(codigo)));

-- Y por número suelto, que es la pregunta del cliente que llama: «el marchamo 4418293 venía
-- roto, ¿en qué camión salió?».
create index if not exists marchamo_por_codigo on despacho_marchamo (upper(trim(codigo)));

create index if not exists marchamo_por_camion on despacho_marchamo (order_id);

alter table despacho_marchamo enable row level security;

create policy despacho_marchamo_lectura on despacho_marchamo
  for select to authenticated using (true);

-- Sin política de escritura a propósito: se entra y se quita por las funciones de abajo.
grant select on despacho_marchamo to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Poner uno
-- ---------------------------------------------------------------------------

/**
 * Anotar un marchamo.
 *
 * Avisa —no rechaza— cuando ese número ya salió en otro camión. Un marchamo es de un solo uso,
 * así que repetido es casi siempre un dígito mal leído, pero rechazarlo dejaría a un chequeador
 * con un camión que no puede cerrar por un número que de verdad tiene en la mano. Se le dice y
 * él decide, que es quien está mirando el plastiquito.
 */
create or replace function poner_marchamo(p_order_id uuid, p_codigo text)
returns table (repetido boolean, en_el_camion text)
language plpgsql security definer set search_path = public as $f$
declare
  v_estado order_status;
  v_cuantos integer;
  v_codigo text := trim(p_codigo);
  v_otro text;
begin
  if not has_role('chequeador', 'supervisor', 'admin') then
    raise exception 'El marchamo lo pone el chequeador del andén';
  end if;

  if v_codigo = '' then
    raise exception 'Escribe o escanea el número del marchamo';
  end if;
  if length(v_codigo) > 40 then
    raise exception 'Ese número es demasiado largo para ser un marchamo';
  end if;

  select status into v_estado from sales_order where id = p_order_id for update;
  if v_estado is null then raise exception 'Ese camión no existe'; end if;
  if v_estado = 'SHIPPED' then
    raise exception 'Ese camión ya salió: sus marchamos no se cambian';
  end if;
  if v_estado = 'CANCELLED' then raise exception 'Ese camión está anulado'; end if;
  if v_estado = 'DRAFT' then
    raise exception 'Ese camión todavía no se ha abierto a surtido';
  end if;

  /*
    Y el código de una caja no es un marchamo.

    La caja de escaneo de los marchamos aparece debajo de la de productos y, por cómo está
    hecha, la última que aparece es la que se queda con lo que teclea el lector. Así que un
    chequeador que vuelva a escanear una caja para corregirla le mete el código del producto
    al marchamo, y queda guardado un número que no cierra ninguna puerta. Si ese código está
    en `barcode` o es un SKU, es un escaneo que se fue al campo de al lado y no hay que
    adivinar nada: los marchamos son seriales de siete u ocho dígitos y los SKU llevan punto.
  */
  if exists (select 1 from barcode b where b.code = v_codigo)
     or exists (select 1 from product p where p.sku = v_codigo) then
    raise exception 'Ese código es de un producto, no un marchamo';
  end if;

  -- El repetido en el mismo camión no es un aviso, es el mismo plastiquito dos veces.
  if exists (
    select 1 from despacho_marchamo
    where order_id = p_order_id and upper(trim(codigo)) = upper(v_codigo)
  ) then
    raise exception 'Ese marchamo ya está anotado en este camión';
  end if;

  -- Y el tope se mira después del repetido: con los tres puestos, volver a escanear uno de
  -- ellos contestaba «lleva hasta 3», que es verdad y no es la respuesta. El doble escaneo es
  -- el error de todos los días; quedarse corto de marchamos, no.
  select count(*) into v_cuantos from despacho_marchamo where order_id = p_order_id;
  if v_cuantos >= 3 then
    raise exception 'Un camión lleva hasta 3 marchamos, y éste ya tiene 3';
  end if;

  insert into despacho_marchamo (order_id, codigo) values (p_order_id, v_codigo);

  -- ¿Salió ya en otro camión? Se mira aparte y se devuelve en una sola fila, siempre: el
  -- generador de tipos da por no anulable toda columna de una función que devuelve tabla, así
  -- que el «no hay nada que avisar» se dice con un booleano y no con la ausencia de filas.
  select coalesce(o.transporte, o.code) into v_otro
  from despacho_marchamo m
  join sales_order o on o.id = m.order_id
  where m.order_id <> p_order_id and upper(trim(m.codigo)) = upper(v_codigo)
  order by o.shipped_at desc nulls last
  limit 1;

  return query select v_otro is not null, coalesce(v_otro, '');
end;
$f$;

comment on function poner_marchamo(uuid, text) is
  'Anota un marchamo en un camión abierto, hasta 3. Avisa si ese número ya salió en otro '
  'camión, sin rechazarlo: el que mira el plastiquito es el chequeador.';

revoke execute on function poner_marchamo(uuid, text) from public;
grant execute on function poner_marchamo to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Quitar uno mal tecleado
-- ---------------------------------------------------------------------------

create or replace function quitar_marchamo(p_order_id uuid, p_codigo text)
returns void
language plpgsql security definer set search_path = public as $f$
declare
  v_estado order_status;
begin
  if not has_role('chequeador', 'supervisor', 'admin') then
    raise exception 'El marchamo lo pone el chequeador del andén';
  end if;

  select status into v_estado from sales_order where id = p_order_id for update;
  if v_estado is null then raise exception 'Ese camión no existe'; end if;
  if v_estado = 'SHIPPED' then
    raise exception 'Ese camión ya salió: sus marchamos no se cambian';
  end if;

  delete from despacho_marchamo
  where order_id = p_order_id and upper(trim(codigo)) = upper(trim(p_codigo));
end;
$f$;

revoke execute on function quitar_marchamo(uuid, text) from public;
grant execute on function quitar_marchamo to authenticated;

-- ---------------------------------------------------------------------------
-- 4. Los que lleva, con quién los puso
-- ---------------------------------------------------------------------------

create or replace function marchamos_del_camion(p_order_id uuid)
returns table (codigo text, puso text, cuando text)
language sql stable security definer set search_path = public as $f$
  select
    m.codigo,
    coalesce(p.full_name, ''),
    to_char(m.puesto_at at time zone reloj_de_bodega(), 'DD/MM/YYYY HH24:MI')
  from despacho_marchamo m
  left join profile p on p.id = m.puesto_by
  where m.order_id = p_order_id
  order by m.puesto_at;
$f$;

comment on function marchamos_del_camion(uuid) is
  'Los marchamos de un camión en el orden en que se pusieron. La hora viene armada con el '
  'reloj de la bodega; `puso` va en blanco si no quedó quién.';

revoke execute on function marchamos_del_camion(uuid) from public;
grant execute on function marchamos_del_camion to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Y sin marchamos no sale
-- ---------------------------------------------------------------------------

create or replace function exigir_marchamos() returns trigger
language plpgsql security definer set search_path = public as $f$
begin
  if not exists (select 1 from despacho_marchamo where order_id = new.id) then
    raise exception 'Este camión no lleva marchamos: anótalos antes de cerrarlo';
  end if;
  return new;
end;
$f$;

-- Sólo la transición: el camión que ya estaba SHIPPED no se vuelve a juzgar, y las
-- inserciones quedan libres, que es por donde entraría una carga de histórico.
drop trigger if exists no_sale_sin_marchamos on sales_order;
create trigger no_sale_sin_marchamos
  before update of status on sales_order
  for each row when (new.status = 'SHIPPED' and old.status is distinct from 'SHIPPED')
  execute function exigir_marchamos();

-- ---------------------------------------------------------------------------
-- 6. Y en el histórico salen, y se puede buscar por ellos
-- ---------------------------------------------------------------------------

-- Gana una columna, y `create or replace` no puede cambiarle el tipo de retorno a una función
-- que ya existe. Los permisos se vuelven a poner abajo, porque un `drop` se los lleva.
drop function if exists historico_de_despachos(text, text, integer, text);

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
  marchamos text[],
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
      ) as chequeo,
      -- Vacío en los camiones de antes del 07/12/2026, que salieron sin dónde anotarlo.
      (
        select array_agg(m.codigo order by m.puesto_at)
        from despacho_marchamo m
        where m.order_id = o.id
      ) as marchamos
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
        -- Y por marchamo, que es la pregunta de quien llama diciendo que venía roto.
        or exists (
          select 1 from despacho_marchamo m
          where m.order_id = o.id and m.codigo ilike '%' || p_texto || '%'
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
    j.abrio, j.chequeo, j.marchamos, count(*) over ()::integer
  from junto j
  order by j.cuando_at desc;
$f$;

comment on function historico_de_despachos(text, text, integer, text) is
  'Los camiones que salieron, del último hacia atrás. p_texto busca por transporte, entrega, '
  'cliente, producto o marchamo; p_solo es corto o sin_chequear. `sin_dato` son las líneas que '
  'salieron sin número de lo que subió: donde eso no es cero, `subieron` está incompleto y no '
  'se puede restar de lo pedido. `marchamos` va vacío en lo anterior al 07/12/2026. La hora '
  'viene armada con el reloj de la bodega.';

revoke execute on function historico_de_despachos(text, text, integer, text) from public;
grant execute on function historico_de_despachos to authenticated;
