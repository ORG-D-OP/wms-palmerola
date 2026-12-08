/**
 * De dónde volvió, sin que nadie lo teclee.
 *
 * Una devolución no decía de dónde venía. Ni ruta, ni camión, ni cliente, ni el despacho del
 * que había salido: sólo quién la recibió y cuándo. Y para reclamarle a un transportista o a
 * un cliente, eso es la primera pregunta.
 *
 * **Pero pedírselo al que está en el andén cuesta más de lo que vale.** Está descargando un
 * camión con el guante puesto, y un campo más es un campo que se va a rellenar mal o se va a
 * dejar vacío. Así que no se pregunta: se busca el último despacho que salió con ese producto
 * y se da por bueno, marcado como lo que es —**adivinado**—. Si ese producto salió en tres
 * camiones esta semana, el más reciente es el más probable y no es seguro, y la diferencia
 * entre «probable» y «seguro» tiene que estar escrita en la fila, no en la cabeza de nadie.
 *
 * Nada de esto bloquea nada, a propósito:
 *
 * - Sin ningún candidato, la devolución entra igual con el origen en blanco. El camión pudo
 *   salir antes de que este sistema existiera.
 * - **Si vuelve más de lo que salió, se dice y se recibe igual.** Rechazarlo dejaría producto
 *   físico sin ningún sitio en el sistema, que es peor que un número que no cuadra. Es el
 *   mismo criterio del marchamo repetido: avisar no es rechazar.
 *
 * Lo que alguien ponga a mano manda sobre lo adivinado, y entonces deja de estar marcado.
 */

alter table devolucion add column if not exists order_id uuid references sales_order;
alter table devolucion add column if not exists origen_adivinado boolean not null default false;

-- Marcado como adivinado sin saber de dónde no quiere decir nada.
alter table devolucion drop constraint if exists devolucion_origen_check;
alter table devolucion add constraint devolucion_origen_check
  check (order_id is not null or not origen_adivinado);

create index if not exists devolucion_order_id_idx on devolucion (order_id);

comment on column devolucion.order_id is
  'El despacho del que se cree que salió esto. Casi siempre lo adivina el sistema, así que no '
  'es un dato para reclamar sin mirarlo: `origen_adivinado` dice si lo puso alguien.';
comment on column devolucion.origen_adivinado is
  'Cierto cuando el despacho lo sacó el sistema del último que salió con ese producto, falso '
  'cuando lo escogió una persona. Vale para saber de qué se puede uno fiar.';

/**
 * De qué despachos pudo haber salido este producto, el más reciente primero.
 *
 * Y de cada uno: cuánto de ese producto subió al camión y cuánto ha vuelto ya. Con eso la
 * pantalla puede decir «de ese producto salieron 40 cajas, ya volvieron 4 y ahora vuelven 10»,
 * que es la trazabilidad que se pidió: informar, no rechazar.
 *
 * Lo que subió es `checked_qty_base` cuando el chequeador lo contó, y lo surtido cuando no:
 * la misma cuenta que `detalle_de_despacho` llama «subieron».
 */
create or replace function de_donde_pudo_volver(
  p_product_id uuid,
  p_dias integer default 30
) returns table (
  order_id uuid,
  camion text,
  cliente text,
  salio date,
  dias integer,
  salieron numeric,
  ya_volvieron numeric
)
language sql stable security definer set search_path = public as $f$
  select
    o.id,
    coalesce(o.transporte, o.code),
    coalesce(o.customer, ''),
    (o.shipped_at at time zone reloj_de_bodega())::date,
    (((now() at time zone reloj_de_bodega())::date)
     - ((o.shipped_at at time zone reloj_de_bodega())::date))::integer,
    sum(coalesce(ol.checked_qty_base, surtido_de_linea(ol.id))),
    coalesce((
      select sum(d.qty_base) from devolucion d
      where d.order_id = o.id and d.product_id = p_product_id
    ), 0)
  from sales_order o
  join order_line ol on ol.order_id = o.id and ol.product_id = p_product_id
  where o.status = 'SHIPPED'
    and o.shipped_at is not null
    and o.shipped_at >= now() - make_interval(days => greatest(p_dias, 0))
  group by o.id, o.transporte, o.code, o.customer, o.shipped_at
  order by o.shipped_at desc;
$f$;

comment on function de_donde_pudo_volver(uuid, integer) is
  'Los despachos de los últimos días que llevaron este producto, el más reciente primero, con '
  'cuánto subió y cuánto ha vuelto ya. Es para adivinar un origen y para comparar, no para '
  'rechazar nada.';

revoke execute on function de_donde_pudo_volver(uuid, integer) from public;
grant execute on function de_donde_pudo_volver to authenticated;

-- La jaula dice de qué camión se cree que vino, y si eso lo adivinó el sistema.
create or replace view en_la_jaula as
select
  d.id,
  d.registrada_at,
  (((now() at time zone reloj_de_bodega())::date)
   - ((d.registrada_at at time zone reloj_de_bodega())::date)) as dias,
  p.sku,
  p.name as producto,
  d.qty_base,
  coalesce(pl.qty_base_units, 1) as por_caja,
  d.lot,
  d.expiry_date,
  d.nota,
  m.code as motivo_code,
  m.name as motivo,
  m.destino,
  l.code as jaula,
  quien.full_name as registrada_por,
  (((now() at time zone reloj_de_bodega())::date)
   - ((d.registrada_at at time zone reloj_de_bodega())::date))
    >= (select min(dias_en_jaula_avisa) from site) as lleva_mucho,
  d.qty_base - coalesce(salidas.ya, 0) as queda,
  coalesce(salidas.ya, 0) as ya_salio,
  coalesce(o.transporte, o.code, '') as camion,
  d.origen_adivinado
from devolucion d
join product p on p.id = d.product_id
join motivo_de_devolucion m on m.code = d.motivo
join location l on l.id = d.location_id
left join packaging_level pl on pl.id = d.packaging_level_id
left join profile quien on quien.id = d.registrada_por
left join sales_order o on o.id = d.order_id
left join lateral (
  select sum(x.qty_base) as ya from devolucion_salida x where x.devolucion_id = d.id
) salidas on true
where d.resuelta_at is null;

comment on view en_la_jaula is
  'Lo que sigue en la jaula esperando que alguien lo mire: `queda` es lo que hay de verdad y '
  '`camion` de dónde se cree que vino, que casi siempre es adivinado.';

-- La firma y el retorno cambian, así que se tira la vieja.
drop function if exists registrar_devolucion(text, numeric, numeric, text, text, date, text);

create or replace function registrar_devolucion(
  p_codigo text,
  p_cajas numeric,
  p_sueltas numeric,
  p_motivo text,
  p_lote text default null,
  p_vence date default null,
  p_nota text default null,
  p_order_id uuid default null
) returns table (
  devolucion_id uuid, sku text, nombre text, cantidad numeric, motivo text, jaula text,
  camion text, salieron numeric, ya_volvieron numeric, de_mas boolean
)
language plpgsql security definer set search_path = public as $f$
declare
  v_motivo motivo_de_devolucion;
  v_jaula location;
  v_prod record;
  v_por_caja numeric;
  v_cajas numeric := coalesce(p_cajas, 0);
  v_sueltas numeric := coalesce(p_sueltas, 0);
  v_qty numeric;
  v_nota text := nullif(trim(coalesce(p_nota, '')), '');
  v_lote text := nullif(trim(coalesce(p_lote, '')), '');
  v_id uuid;
  v_sale record;
  v_order_id uuid;
  v_adivinado boolean := false;
  v_camion text := '';
  v_salieron numeric := 0;
  v_volvieron numeric := 0;
begin
  if not has_role('chequeador', 'supervisor', 'admin') then
    raise exception 'Las devoluciones las recibe quien atiende el andén o el jefe de bodega';
  end if;

  select * into v_motivo
  from motivo_de_devolucion
  where code = upper(trim(coalesce(p_motivo, ''))) and is_active;
  if not found then
    raise exception 'Escoge por qué vuelve ese producto';
  end if;

  v_jaula := jaula_de_devoluciones();
  if v_jaula is null then
    raise exception
      'No hay ningún andén con el oficio de devoluciones. El jefe de bodega se lo pone a uno';
  end if;

  select * into v_prod from producto_para_recibir(p_codigo);

  -- Cajas y sueltas, las dos enteras: media caja son unidades sueltas, y media bolsa no
  -- existe. Cualquiera de las dos puede ir en cero, pero no las dos.
  if v_cajas < 0 or v_sueltas < 0 then
    raise exception 'Las cajas y las sueltas no pueden ser negativas';
  end if;
  if v_cajas <> trunc(v_cajas) or v_sueltas <> trunc(v_sueltas) then
    raise exception 'Las cajas y las sueltas van en números enteros: media caja son sueltas';
  end if;
  if v_cajas + v_sueltas <= 0 then
    raise exception 'Di cuántas cajas y cuántas sueltas volvieron';
  end if;

  select pl.qty_base_units into v_por_caja
  from packaging_level pl where pl.id = v_prod.case_id;
  if v_por_caja is null then
    raise exception 'El producto % no tiene caja declarada: no se puede contar', v_prod.sku;
  end if;
  v_qty := v_cajas * v_por_caja + v_sueltas;

  -- El vencimiento siempre: es lo que decide si eso se vuelve a vender, y leerlo es mirar la
  -- caja que ya se tiene en la mano. El lote no, que no siempre está legible.
  if p_vence is null then
    raise exception 'Léele el vencimiento a la caja: sin eso no entra a la jaula';
  end if;

  perform post_movement(
    'RECEIPT', v_prod.product_id, v_qty, null, v_jaula.id, null,
    v_lote, p_vence, null, v_nota, v_prod.case_id
  );

  /*
    De dónde volvió, sin que nadie lo teclee.

    Se busca el último despacho que salió con ese producto y se da por bueno. **No es un dato
    tecleado y queda marcado como adivinado**, porque adivinando se falla: si ese producto
    salió en tres camiones esta semana, el más reciente es el más probable y no es seguro.

    Nada de esto bloquea nada. Si no hay ningún candidato, la devolución entra igual con el
    origen en blanco: una devolución sin despacho que la explique sigue siendo una devolución,
    y el camión pudo salir antes de que este sistema existiera.

    Lo que pone alguien a mano manda sobre lo adivinado, y entonces deja de estar marcado.
  */
  select * into v_sale from de_donde_pudo_volver(v_prod.product_id) limit 1;

  if p_order_id is not null then
    v_order_id := p_order_id;
    -- Si alguien escogió justo el que el sistema iba a adivinar, sigue siendo lo mismo. El
    -- coalesce hace falta porque sin candidato `v_sale.order_id` es nulo y la columna no lo
    -- admite: comparar contra nulo da nulo, no falso.
    v_adivinado := coalesce(v_order_id = v_sale.order_id, false);
  else
    v_order_id := v_sale.order_id;
    v_adivinado := v_order_id is not null;
  end if;

  if v_order_id is not null then
    select coalesce(o.transporte, o.code) into v_camion from sales_order o where o.id = v_order_id;
    select coalesce(d.salieron, 0), coalesce(d.ya_volvieron, 0)
      into v_salieron, v_volvieron
    from de_donde_pudo_volver(v_prod.product_id, 3650) d
    where d.order_id = v_order_id;
  end if;

  insert into devolucion (
    product_id, packaging_level_id, qty_base, lot, expiry_date, motivo, nota, location_id,
    registrada_por, order_id, origen_adivinado
  ) values (
    v_prod.product_id, v_prod.case_id, v_qty, v_lote, p_vence, v_motivo.code, v_nota,
    v_jaula.id, auth.uid(), v_order_id, v_adivinado
  ) returning devolucion.id into v_id;

  -- ¿Vuelve más de lo que salió? Se dice y se recibe igual, como el marchamo repetido: el que
  -- lo tiene delante decide. Rechazarlo dejaría producto físico sin ningún sitio en el
  -- sistema, que es peor que un número que no cuadra.
  return query
  select v_id, v_prod.sku, v_prod.name, v_qty, v_motivo.name, v_jaula.code,
         coalesce(v_camion, ''), v_salieron, v_volvieron + v_qty,
         v_salieron > 0 and v_volvieron + v_qty > v_salieron;
end;
$f$;

revoke execute on function
  registrar_devolucion(text, numeric, numeric, text, text, date, text, uuid) from public;
grant execute on function registrar_devolucion to authenticated;
