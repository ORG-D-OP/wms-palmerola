/**
 * Los marchamos del camión que llega.
 *
 * En despacho el marchamo lo pone el chequeador y sin él el camión no sale. En ingreso el
 * marchamo **ya viene puesto**: lo puso quien cargó, y lo que la bodega hace es leerlo y
 * romperlo para descargar. Son el mismo plastiquito y dos actos distintos.
 *
 * Por eso aquí **no es obligatorio**: nadie sabe todavía cómo llegan los camiones ni si todos
 * traen. La caja está siempre en pantalla para anotarlos cuando los haya, y el camión se
 * cierra con ellos o sin ellos. Si mañana resulta que todos traen, se vuelve obligatorio con
 * un disparador igual al de despacho y nada más.
 *
 * **Los dos formatos que usa Dinant**, y los dos salen en ingreso y en despacho:
 *
 *   - la tira blanca «CD COMAYAGUA», seis dígitos impresos y **sin código de barras**: se
 *     teclea;
 *   - el perno verde «Dinant CD CMY», seis dígitos **con ceros delante** (000441) y con código
 *     de barras: se escanea.
 *
 * Por eso el número se guarda **tal como viene** y no se le quitan los ceros: 000441 y 441 son
 * dos marchamos distintos, y el que hay que poder leer contra el papel es el impreso.
 *
 * Tabla aparte y no una columna más en `despacho_marchamo`, a propósito: renombrar esa tabla
 * obliga a redeclarar las seis funciones que la nombran —el histórico de despachos entre
 * ellas, que son ciento cincuenta líneas— y eso la víspera de una prueba en vivo no se hace.
 * Si algún día estorba tener dos, se juntan con calma.
 */

create table if not exists ingreso_marchamo (
  id uuid primary key default gen_random_uuid(),
  doc_id uuid not null references inbound_doc on delete cascade,
  codigo text not null check (length(trim(codigo)) between 1 and 40),
  puesto_by uuid references profile on delete set null default auth.uid(),
  puesto_at timestamptz not null default clock_timestamp(),
  -- El orden de las puertas. Un contador y no la hora: dentro de una transacción el reloj
  -- puede dar lo mismo para las tres filas, y eso ya nos costó una prueba intermitente.
  orden bigint generated always as identity
);

comment on table ingreso_marchamo is
  'Los marchamos con que llegó un camión: 1, 2 o 3. Aquí no son obligatorios, al revés que en '
  'despacho: el marchamo del camión que entra lo puso quien cargó, no la bodega.';

create unique index if not exists un_marchamo_por_ingreso
  on ingreso_marchamo (doc_id, upper(trim(codigo)));
create index if not exists marchamo_de_ingreso_por_codigo
  on ingreso_marchamo (upper(trim(codigo)));
create index if not exists marchamo_por_ingreso on ingreso_marchamo (doc_id);

alter table ingreso_marchamo enable row level security;

create policy ingreso_marchamo_lectura on ingreso_marchamo
  for select to authenticated using (true);

-- Sin política de escritura: se entra y se quita por las funciones, como en despacho.
grant select on ingreso_marchamo to authenticated;

create or replace function poner_marchamo_de_ingreso(p_doc_id uuid, p_codigo text)
returns table (repetido boolean, en_el_camion text)
language plpgsql security definer set search_path = public as $f$
declare
  v_estado text;
  v_cuantos integer;
  v_codigo text := trim(p_codigo);
  v_otro text;
begin
  if not has_role('chequeador', 'supervisor', 'admin') then
    raise exception 'El marchamo lo anota el chequeador del andén';
  end if;

  if v_codigo = '' then
    raise exception 'Escribe o escanea el número del marchamo';
  end if;
  if length(v_codigo) > 40 then
    raise exception 'Ese número es demasiado largo para ser un marchamo';
  end if;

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

comment on function poner_marchamo_de_ingreso(uuid, text) is
  'Anota un marchamo en un camión que está descargando, hasta 3. Avisa si ese número ya salió '
  'o entró en otro camión, sin rechazarlo. Aquí no es obligatorio: el camión se cierra igual.';

revoke execute on function poner_marchamo_de_ingreso(uuid, text) from public;
grant execute on function poner_marchamo_de_ingreso to authenticated;

create or replace function quitar_marchamo_de_ingreso(p_doc_id uuid, p_codigo text)
returns void
language plpgsql security definer set search_path = public as $f$
declare
  v_estado text;
begin
  if not has_role('chequeador', 'supervisor', 'admin') then
    raise exception 'El marchamo lo anota el chequeador del andén';
  end if;

  select status into v_estado from inbound_doc where id = p_doc_id for update;
  if v_estado is null then raise exception 'Ese camión no existe'; end if;
  if v_estado = 'CLOSED' then
    raise exception 'Ese camión ya se cerró: sus marchamos no se cambian';
  end if;

  delete from ingreso_marchamo
  where doc_id = p_doc_id and upper(trim(codigo)) = upper(trim(p_codigo));
end;
$f$;

revoke execute on function quitar_marchamo_de_ingreso(uuid, text) from public;
grant execute on function quitar_marchamo_de_ingreso to authenticated;

create or replace function marchamos_del_ingreso(p_doc_id uuid)
returns table (codigo text, puso text, cuando text)
language sql stable security definer set search_path = public as $f$
  select
    m.codigo,
    coalesce(p.full_name, ''),
    to_char(m.puesto_at at time zone reloj_de_bodega(), 'DD/MM/YYYY HH24:MI')
  from ingreso_marchamo m
  left join profile p on p.id = m.puesto_by
  where m.doc_id = p_doc_id
  order by m.orden;
$f$;

revoke execute on function marchamos_del_ingreso(uuid) from public;
grant execute on function marchamos_del_ingreso to authenticated;
