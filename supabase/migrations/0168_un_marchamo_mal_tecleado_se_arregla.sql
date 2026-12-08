/**
 * Un marchamo mal tecleado se arregla.
 *
 * Con la regla de los seis dígitos ya no entra un escaneo del campo de al lado ni un dedo que
 * resbala, pero sigue cabiendo el error que ninguna regla ve: 105908 en vez de 105907. Son
 * seis dígitos, son números, y está mal.
 *
 * Hasta ahora eso se arreglaba quitándolo y volviéndolo a poner, y eso tiene dos costes: el
 * marchamo cambia de sitio en la lista —y el orden de la lista es el de las puertas— y se
 * pierde la hora en que la bodega lo leyó. Así que se cambia en su renglón, sin moverlo.
 *
 * **Y queda quién lo corrigió**, aparte de quién lo puso, por lo mismo que en la 0160 con las
 * cantidades: una cosa es haber anotado ese plastiquito y otra haber puesto el número que
 * ahora consta. Si mañana el marchamo no cuadra con el papel del transportista, el que lo
 * explica es quien puso el número, no quien abrió el renglón.
 *
 * Se arregla mientras el camión no se haya ido —y el de entrada mientras no se cierre—, que es
 * la misma puerta que ya tenía el quitar: en cuanto sale, lo que consta consta.
 *
 * Y corrigiendo se avisa lo mismo que poniendo: «ese número ya salió en otro camión». Es
 * justo donde más hace falta, porque quien acaba de arreglar un dígito y cae en el marchamo
 * de otro camión probablemente lo arregló mal. Por eso devuelven lo que devuelve el poner.
 */

alter table despacho_marchamo add column if not exists corregido_by uuid references profile(id);
alter table despacho_marchamo add column if not exists corregido_at timestamptz;
alter table ingreso_marchamo add column if not exists corregido_by uuid references profile(id);
alter table ingreso_marchamo add column if not exists corregido_at timestamptz;

comment on column despacho_marchamo.corregido_by is
  'Quién cambió el número de este marchamo, si alguien lo cambió. Distinto de `puesto_by`: '
  'uno anotó el plastiquito y otro puso el número que consta.';
comment on column ingreso_marchamo.corregido_by is
  'Quién cambió el número de este marchamo, si alguien lo cambió. Distinto de `puesto_by`: '
  'uno anotó el plastiquito y otro puso el número que consta.';

/**
 * Cambiar el número de un marchamo del camión que se está cargando.
 *
 * Se queda en su renglón, así que no cambia de puerta ni pierde la hora en que se leyó.
 */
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

  select coalesce(o.transporte, o.code) into v_otro
  from despacho_marchamo m
  join sales_order o on o.id = m.order_id
  where m.order_id <> p_order_id and m.codigo = v_nuevo
  order by o.shipped_at desc nulls last
  limit 1;

  return query select v_otro is not null, coalesce(v_otro, '');
end;
$f$;

revoke execute on function cambiar_marchamo(uuid, text, text) from public;
grant execute on function cambiar_marchamo to authenticated;

/** Lo mismo en el camión que llega, mientras no se cierre. */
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

  -- Los dos lados, porque los plastiquitos son los mismos.
  select nombre into v_otro from (
    select coalesce(d.transporte, d.pedido) as nombre, m.puesto_at
    from ingreso_marchamo m join inbound_doc d on d.id = m.doc_id
    where m.doc_id <> p_doc_id and m.codigo = v_nuevo
    union all
    select coalesce(o.transporte, o.code), m.puesto_at
    from despacho_marchamo m join sales_order o on o.id = m.order_id
    where m.codigo = v_nuevo
  ) t order by t.puesto_at desc limit 1;

  return query select v_otro is not null, coalesce(v_otro, '');
end;
$f$;

revoke execute on function cambiar_marchamo_de_ingreso(uuid, text, text) from public;
grant execute on function cambiar_marchamo_de_ingreso to authenticated;

-- Y las dos listas dicen quién corrigió, cuando no es el mismo que lo puso: «puso Ana ·
-- corrigió Ana» no le dice nada a nadie. Vacío cuando no hay nada que contar, no nulo, que
-- el generador de tipos no sabe de columnas nulas de función.
drop function if exists marchamos_del_camion(uuid);

create or replace function marchamos_del_camion(p_order_id uuid)
returns table (codigo text, puso text, cuando text, corrigio text)
language sql stable security definer set search_path = public as $f$
  select
    m.codigo,
    coalesce(p.full_name, ''),
    to_char(m.puesto_at at time zone reloj_de_bodega(), 'DD/MM/YYYY HH24:MI'),
    case
      when m.corregido_by is not null and m.corregido_by is distinct from m.puesto_by
      then coalesce(c.full_name, '')
      else ''
    end
  from despacho_marchamo m
  left join profile p on p.id = m.puesto_by
  left join profile c on c.id = m.corregido_by
  where m.order_id = p_order_id
  order by m.orden;
$f$;

comment on function marchamos_del_camion(uuid) is
  'Los marchamos del camión en el orden de las puertas, con quién puso cada uno, a qué hora, '
  'y quién corrigió el número si lo corrigió otro.';

revoke execute on function marchamos_del_camion(uuid) from public;
grant execute on function marchamos_del_camion to authenticated;

drop function if exists marchamos_del_ingreso(uuid);

create or replace function marchamos_del_ingreso(p_doc_id uuid)
returns table (codigo text, puso text, cuando text, corrigio text)
language sql stable security definer set search_path = public as $f$
  select
    m.codigo,
    coalesce(p.full_name, ''),
    to_char(m.puesto_at at time zone reloj_de_bodega(), 'DD/MM/YYYY HH24:MI'),
    case
      when m.corregido_by is not null and m.corregido_by is distinct from m.puesto_by
      then coalesce(c.full_name, '')
      else ''
    end
  from ingreso_marchamo m
  left join profile p on p.id = m.puesto_by
  left join profile c on c.id = m.corregido_by
  where m.doc_id = p_doc_id
  order by m.orden;
$f$;

comment on function marchamos_del_ingreso(uuid) is
  'Los marchamos con que llegó el camión, en el orden en que se leyeron, con quién anotó cada '
  'uno, a qué hora, y quién corrigió el número si lo corrigió otro.';

revoke execute on function marchamos_del_ingreso(uuid) from public;
grant execute on function marchamos_del_ingreso to authenticated;
