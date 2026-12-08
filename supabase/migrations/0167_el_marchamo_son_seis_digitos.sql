/**
 * El marchamo son seis dígitos.
 *
 * Los dos formatos que usa Dinant llevan seis números y nada más: la tira blanca «CD
 * COMAYAGUA» imprime 105907, y el perno verde «Dinant CD CMY» imprime 000441, con sus ceros.
 * No hay letras, ni guiones, ni nada que teclear de más.
 *
 * Hasta ahora la caja aceptaba cualquier cosa de hasta 40 caracteres, que es lo que se puso
 * mientras no sabíamos el formato. Con eso, un escaneo que se va al campo equivocado o un
 * dedo que resbala quedaban guardados como si fueran un marchamo.
 *
 * **Son seis, y los seis los escribe quien lo tiene en la mano.** El sistema no rellena con
 * ceros: si rellenara, cinco dígitos teclelados por error pasarían por bueno y nadie se
 * enteraría hasta que el papel no cuadrara. Si el plastiquito dice 000441, se escriben los
 * tres ceros; si faltan, la caja lo dice y no guarda nada.
 *
 * Se van dos pruebas de hoy que no cumplen —un 1123545 y un 12121231231231—, porque no son
 * marchamos de nada y con ellas dentro la regla no se puede poner.
 *
 * Si aparece un lote con otro largo, esto es un número en dos sitios y una expresión regular.
 */

delete from ingreso_marchamo where codigo !~ '^[0-9]{6}$';
delete from despacho_marchamo where codigo !~ '^[0-9]{6}$';

alter table ingreso_marchamo drop constraint if exists ingreso_marchamo_codigo_check;
alter table ingreso_marchamo add constraint ingreso_marchamo_son_seis_digitos
  check (codigo ~ '^[0-9]{6}$');

alter table despacho_marchamo drop constraint if exists despacho_marchamo_codigo_check;
alter table despacho_marchamo add constraint despacho_marchamo_son_seis_digitos
  check (codigo ~ '^[0-9]{6}$');

comment on column ingreso_marchamo.codigo is
  'Los seis dígitos impresos en el plastiquito, tal como vienen y con sus ceros de adelante. '
  'Ni se rellena ni se recorta: lo que no sean seis dígitos no entra.';
comment on column despacho_marchamo.codigo is
  'Los seis dígitos impresos en el plastiquito, tal como vienen y con sus ceros de adelante. '
  'Ni se rellena ni se recorta: lo que no sean seis dígitos no entra.';

/** El mensaje es el mismo en las dos pantallas, así que la regla vive en un solo sitio. */
create or replace function marchamo_limpio(p_codigo text) returns text
language plpgsql immutable set search_path = public as $f$
declare
  v text := trim(coalesce(p_codigo, ''));
begin
  if v = '' then
    raise exception 'Escribe o escanea el número del marchamo';
  end if;
  if v !~ '^[0-9]+$' then
    raise exception 'El marchamo son números, sin letras ni guiones: %', v;
  end if;
  -- Al que le faltan se le dice por qué, que es el error fácil de cometer: el perno verde
  -- lleva ceros delante y la mano los salta. No se rellenan aquí a propósito —rellenar haría
  -- bueno un número que nadie leyó.
  if length(v) < 6 then
    raise exception
      'El marchamo son 6 dígitos y ése trae %: escribe también los ceros de adelante (%)',
      length(v), v;
  end if;
  if length(v) > 6 then
    raise exception 'El marchamo son 6 dígitos y ése trae %: %', length(v), v;
  end if;
  return v;
end;
$f$;

comment on function marchamo_limpio(text) is
  'Comprueba que el marchamo sean los seis dígitos impresos y lo devuelve tal cual. No '
  'rellena con ceros: eso daría por bueno un número corto. Se queja con el mensaje que lee '
  'el chequeador.';

revoke execute on function marchamo_limpio(text) from public;
grant execute on function marchamo_limpio to authenticated;

-- Y las dos cajas, con la regla puesta donde llega el número.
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

  -- ¿Ese número ya se usó? Se mira en los dos lados, porque los plastiquitos son los mismos
  -- y uno de un solo uso que aparece dos veces es casi siempre un dígito mal leído.
  select nombre into v_otro from (
    select coalesce(d.transporte, d.pedido) as nombre, m.puesto_at
    from ingreso_marchamo m join inbound_doc d on d.id = m.doc_id
    where m.doc_id <> p_doc_id and upper(trim(m.codigo)) = upper(v_codigo)
    union all
    select coalesce(o.transporte, o.code), m.puesto_at
    from despacho_marchamo m join sales_order o on o.id = m.order_id
    where upper(trim(m.codigo)) = upper(v_codigo)
  ) t order by t.puesto_at desc limit 1;

  return query select v_otro is not null, coalesce(v_otro, '');
end;
$f$;

revoke execute on function poner_marchamo(uuid, text) from public;
grant execute on function poner_marchamo to authenticated;
revoke execute on function poner_marchamo_de_ingreso(uuid, text) from public;
grant execute on function poner_marchamo_de_ingreso to authenticated;
