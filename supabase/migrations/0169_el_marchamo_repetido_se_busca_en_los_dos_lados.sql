/**
 * El marchamo repetido se busca en los dos lados, y en un solo sitio.
 *
 * El aviso de «ese número ya se usó en otro camión» existe porque el plastiquito es de un
 * solo uso: si aparece dos veces, es casi siempre un dígito mal leído. En ingreso ese aviso
 * mira los dos lados —los de entrada y los de salida—, porque son los mismos plastiquitos.
 * **En despacho sólo miraba los de despacho**, así que un número que se leyó al recibir un
 * camión y se volvía a teclear al despachar otro no avisaba nada. Venía así desde la 0166.
 *
 * La consulta estaba escrita cuatro veces, una por función, y de ahí salió la diferencia. Así
 * que ahora vive en un solo sitio y las cuatro preguntan ahí. Si mañana hay que mirar también
 * los marchamos de un tercer sitio, es un `union all` más y no cuatro.
 *
 * El orden es por cuándo se anotó el marchamo, no por cuándo salió el camión: lo que se
 * quiere decir es «el último sitio donde se vio este número», y el de despacho se ordenaba
 * por `shipped_at`, que está vacío mientras el camión no haya salido.
 */

/** El último camión donde se vio este número, saltándose el que pregunta. Vacío si ninguno. */
create or replace function marchamo_usado_en(
  p_codigo text,
  p_salvo_order uuid default null,
  p_salvo_doc uuid default null
) returns text
language sql stable security definer set search_path = public as $f$
  select nombre from (
    select coalesce(d.transporte, d.pedido) as nombre, m.puesto_at
    from ingreso_marchamo m
    join inbound_doc d on d.id = m.doc_id
    where m.codigo = p_codigo and (p_salvo_doc is null or m.doc_id <> p_salvo_doc)
    union all
    select coalesce(o.transporte, o.code), m.puesto_at
    from despacho_marchamo m
    join sales_order o on o.id = m.order_id
    where m.codigo = p_codigo and (p_salvo_order is null or m.order_id <> p_salvo_order)
  ) t
  order by t.puesto_at desc
  limit 1;
$f$;

comment on function marchamo_usado_en(text, uuid, uuid) is
  'El último camión donde se anotó este marchamo, de entrada o de salida, saltándose el que '
  'pregunta. Los plastiquitos son los mismos en ingreso y en despacho.';

revoke execute on function marchamo_usado_en(text, uuid, uuid) from public;
grant execute on function marchamo_usado_en to authenticated;

-- Y las cuatro preguntan ahí. Se redeclaran enteras porque en Postgres no hay otra forma.

create or replace function poner_marchamo(p_order_id uuid, p_codigo text)
returns table (repetido boolean, en_el_camion text)
language plpgsql security definer set search_path = public as $f$
declare
  v_estado order_status;
  v_cuantos integer;
  v_codigo text;
  v_otro text;
begin
  if not has_role('chequeador', 'supervisor', 'admin') then
    raise exception 'El marchamo lo pone el chequeador del andén';
  end if;

  -- Seis dígitos, con sus ceros, y después de mirar quién pregunta: a quien no tiene permiso
  -- no se le contesta por el formato.
  v_codigo := marchamo_limpio(p_codigo);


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

  -- ¿Ese número ya se usó? Se devuelve en una sola fila, siempre: el generador de tipos da
  -- por no anulable toda columna de una función que devuelve tabla, así que el «no hay nada
  -- que avisar» se dice con un booleano y no con la ausencia de filas.
  v_otro := marchamo_usado_en(v_codigo, p_order_id, null);

  return query select v_otro is not null, coalesce(v_otro, '');
end;
$f$;

create or replace function poner_marchamo_de_ingreso(p_doc_id uuid, p_codigo text)
returns table (repetido boolean, en_el_camion text)
language plpgsql security definer set search_path = public as $f$
declare
  v_estado text;
  v_cuantos integer;
  v_codigo text;
  v_otro text;
begin
  if not has_role('chequeador', 'supervisor', 'admin') then
    raise exception 'El marchamo lo anota el chequeador del andén';
  end if;

  v_codigo := marchamo_limpio(p_codigo);


  select status into v_estado from inbound_doc where id = p_doc_id for update;
  if v_estado is null then raise exception 'Ese camión no existe'; end if;
  if v_estado = 'CLOSED' then
    raise exception 'Ese camión ya se cerró: sus marchamos no se cambian';
  end if;

  -- El escaneo que se fue al campo de al lado: la caja de los marchamos convive con la de
  -- los pallets, y un código de producto no cierra ninguna puerta.
  if exists (select 1 from barcode b where b.code = v_codigo)
     or exists (select 1 from product p where p.sku = v_codigo) then
    raise exception 'Ese código es de un producto, no un marchamo';
  end if;

  if exists (
    select 1 from ingreso_marchamo
    where doc_id = p_doc_id and upper(trim(codigo)) = upper(v_codigo)
  ) then
    raise exception 'Ese marchamo ya está anotado en este camión';
  end if;

  select count(*) into v_cuantos from ingreso_marchamo where doc_id = p_doc_id;
  if v_cuantos >= 3 then
    raise exception 'Un camión lleva hasta 3 marchamos, y éste ya tiene 3';
  end if;

  insert into ingreso_marchamo (doc_id, codigo) values (p_doc_id, v_codigo);

  v_otro := marchamo_usado_en(v_codigo, null, p_doc_id);

  return query select v_otro is not null, coalesce(v_otro, '');
end;
$f$;

create or replace function cambiar_marchamo(p_order_id uuid, p_viejo text, p_nuevo text)
returns table (repetido boolean, en_el_camion text)
language plpgsql security definer set search_path = public as $f$
declare
  v_estado order_status;
  v_viejo text := trim(coalesce(p_viejo, ''));
  v_nuevo text;
  v_otro text;
begin
  if not has_role('chequeador', 'supervisor', 'admin') then
    raise exception 'El marchamo lo pone el chequeador del andén';
  end if;

  -- El formato se mira después del permiso: en plpgsql lo que se declara arriba corre antes
  -- del cuerpo, y un auxiliar vería el error del número en vez del suyo.
  v_nuevo := marchamo_limpio(p_nuevo);

  select status into v_estado from sales_order where id = p_order_id for update;
  if v_estado is null then raise exception 'Ese camión no existe'; end if;
  if v_estado = 'SHIPPED' then
    raise exception 'Ese camión ya salió: sus marchamos no se cambian';
  end if;

  -- Dejarlo igual no es corregir, y firmarlo como corrección sería mentir: le quitaría el
  -- renglón a quien sí lo corrigió antes.
  if v_nuevo = v_viejo then
    return query select false, '';
    return;
  end if;

  -- Y el código de una caja no es un marchamo, se escriba a mano o se escanee.
  if exists (select 1 from barcode b where b.code = v_nuevo)
     or exists (select 1 from product p where p.sku = v_nuevo) then
    raise exception 'Ese código es de un producto, no un marchamo';
  end if;

  if exists (
    select 1 from despacho_marchamo
    where order_id = p_order_id and codigo = v_nuevo
  ) then
    raise exception 'El marchamo % ya está anotado en este camión', v_nuevo;
  end if;

  update despacho_marchamo
  set codigo = v_nuevo, corregido_by = auth.uid(), corregido_at = clock_timestamp()
  where order_id = p_order_id and codigo = v_viejo;

  if not found then
    raise exception 'El marchamo % no está anotado en este camión', v_viejo;
  end if;

  v_otro := marchamo_usado_en(v_nuevo, p_order_id, null);

  return query select v_otro is not null, coalesce(v_otro, '');
end;
$f$;

create or replace function cambiar_marchamo_de_ingreso(p_doc_id uuid, p_viejo text, p_nuevo text)
returns table (repetido boolean, en_el_camion text)
language plpgsql security definer set search_path = public as $f$
declare
  v_estado text;
  v_viejo text := trim(coalesce(p_viejo, ''));
  v_nuevo text;
  v_otro text;
begin
  if not has_role('chequeador', 'supervisor', 'admin') then
    raise exception 'El marchamo lo anota el chequeador del andén';
  end if;

  v_nuevo := marchamo_limpio(p_nuevo);

  select status into v_estado from inbound_doc where id = p_doc_id for update;
  if v_estado is null then raise exception 'Ese camión no existe'; end if;
  if v_estado = 'CLOSED' then
    raise exception 'Ese camión ya se cerró: sus marchamos no se cambian';
  end if;

  if v_nuevo = v_viejo then
    return query select false, '';
    return;
  end if;

  if exists (select 1 from barcode b where b.code = v_nuevo)
     or exists (select 1 from product p where p.sku = v_nuevo) then
    raise exception 'Ese código es de un producto, no un marchamo';
  end if;

  if exists (
    select 1 from ingreso_marchamo
    where doc_id = p_doc_id and codigo = v_nuevo
  ) then
    raise exception 'El marchamo % ya está anotado en este camión', v_nuevo;
  end if;

  update ingreso_marchamo
  set codigo = v_nuevo, corregido_by = auth.uid(), corregido_at = clock_timestamp()
  where doc_id = p_doc_id and codigo = v_viejo;

  if not found then
    raise exception 'El marchamo % no está anotado en este camión', v_viejo;
  end if;

  v_otro := marchamo_usado_en(v_nuevo, null, p_doc_id);

  return query select v_otro is not null, coalesce(v_otro, '');
end;
$f$;

revoke execute on function poner_marchamo(uuid, text) from public;
grant execute on function poner_marchamo to authenticated;
revoke execute on function poner_marchamo_de_ingreso(uuid, text) from public;
grant execute on function poner_marchamo_de_ingreso to authenticated;
revoke execute on function cambiar_marchamo(uuid, text, text) from public;
grant execute on function cambiar_marchamo to authenticated;
revoke execute on function cambiar_marchamo_de_ingreso(uuid, text, text) from public;
grant execute on function cambiar_marchamo_de_ingreso to authenticated;
