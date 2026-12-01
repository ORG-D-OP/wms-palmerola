-- La devolución de ruta: entra a la jaula, espera, y el motivo dice a dónde va.
--
-- Pedido el 12/11 y precisado el 26/11: se escanea **cada producto** que vuelve y se dice por
-- qué, escogiendo de un catálogo; el producto **se queda días en la jaula** (el andén 15, que
-- es el único con oficio DEVOLUCIONES) y de ahí sale a picking, al almacén, a calidad o al
-- desguace. Hasta hoy no había ni tabla, ni función, ni pantalla: un camión que volvía con
-- producto no tenía por dónde entrar al sistema.
--
-- Son dos momentos distintos y por eso son dos funciones:
--
-- 1. **Registrar**, que es un `RECEIPT` a la posición de la jaula y nada más. **No nace tarea
--    de guardar**, que es lo que haría `receive_pallet`: el producto se queda ahí a propósito
--    hasta que alguien lo mire.
-- 2. **Resolver**, que es el movimiento de salida con el motivo puesto en el libro mayor.
--
-- Y lo que vuelve de una ruta viene suelto —cajas, no pallets—, así que aquí no hay matrícula:
-- la existencia en la jaula va sin `lpn_id`, como las cajas sueltas de cualquier posición.

create table motivo_de_devolucion (
  code text primary key check (code = upper(trim(code)) and length(code) between 3 and 24),
  name text not null check (length(trim(name)) between 3 and 60),
  destino text not null check (destino in ('PICKING', 'ALMACEN', 'CALIDAD', 'DESGUACE')),
  -- Con qué motivo queda el movimiento de salida en el libro mayor. El de entrada no lleva:
  -- un `RECEIPT` no lo exige y el porqué de la vuelta ya vive en la devolución.
  reason_code text not null references reason_code on delete restrict,
  is_active boolean not null default true,
  sort_order smallint not null default 100
);

comment on table motivo_de_devolucion is
  'El catálogo de por qué vuelve algo de la ruta, y a dónde lo manda cada motivo. Es una '
  'tabla y no un enum porque la bodega va a querer cambiarlo sin que nadie toque código.';

insert into motivo_de_devolucion (code, name, destino, reason_code, sort_order) values
  ('CLIENTE_CERRADO', 'Cliente cerrado o no recibió',   'PICKING',  'TRASLADO',        10),
  ('CLIENTE_RECHAZO', 'Cliente rechazó el pedido',      'PICKING',  'TRASLADO',        20),
  ('SOBRANTE_RUTA',   'Sobrante de ruta, no se vendió', 'PICKING',  'TRASLADO',        30),
  ('PALLET_INTACTO',  'Pallet completo sin abrir',      'ALMACEN',  'TRASLADO',        40),
  ('AVERIADO_RUTA',   'Averiado en el camión',          'CALIDAD',  'BLOQ_CAL',        50),
  ('FECHA_CORTA_RUT', 'Fecha corta',                    'CALIDAD',  'BLOQ_CAL',        60),
  ('VENCIDO_RUTA',    'Vencido',                        'DESGUACE', 'VENCIDO_BOD',     70),
  ('EMPAQUE_PERDIDO', 'Empaque roto o mojado',          'DESGUACE', 'MALAS_PRACTICAS', 80);

create table devolucion (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references product on delete restrict,
  packaging_level_id uuid references packaging_level on delete restrict,
  qty_base numeric(14, 3) not null check (qty_base > 0),
  lot text check (length(trim(lot)) between 1 and 40),
  expiry_date date,
  motivo text not null references motivo_de_devolucion on delete restrict,
  nota text check (length(nota) <= 500),
  location_id uuid not null references location on delete restrict,
  registrada_por uuid references auth.users on delete set null,
  registrada_at timestamptz not null default now(),
  resuelta_por uuid references auth.users on delete set null,
  resuelta_at timestamptz,
  -- Dónde acabó de verdad, que no tiene por qué ser lo que decía el motivo: el que la mira
  -- de cerca puede ver otra cosa, y lo que vale es lo que pasó.
  destino_final text check (destino_final in ('PICKING', 'ALMACEN', 'CALIDAD', 'DESGUACE')),
  constraint resuelta_entera check (
    (resuelta_at is null and destino_final is null)
    or (resuelta_at is not null and destino_final is not null)
  )
);

create index devolucion_pendiente on devolucion (registrada_at) where resuelta_at is null;

comment on table devolucion is
  'Lo que volvió de la ruta y sigue en la jaula, con su motivo. La existencia de verdad está '
  'en `stock`, como la de cualquier posición; esto es la hoja de evaluación.';

alter table motivo_de_devolucion enable row level security;
alter table devolucion enable row level security;

create policy motivo_de_devolucion_read on motivo_de_devolucion
for select to authenticated using (true);

create policy motivo_de_devolucion_write on motivo_de_devolucion
for all to authenticated
  using (has_role('supervisor', 'admin'))
  with check (has_role('supervisor', 'admin'));

create policy devolucion_read on devolucion for select to authenticated using (true);

grant select on motivo_de_devolucion to authenticated;
grant insert, update, delete on motivo_de_devolucion to authenticated;
grant select on devolucion to authenticated;

-- Escribir devoluciones es de las funciones, que son las que saben mover la existencia junto
-- con la hoja. A mano se descuadran las dos.
revoke insert, update, delete on devolucion from authenticated;

create trigger motivo_de_devolucion_audit
after insert or update or delete on motivo_de_devolucion
for each row execute function audit_changes('code');

/**
 * La jaula: la posición del andén cuyo oficio es DEVOLUCIONES.
 *
 * Se busca por el oficio y no por el número, igual que recibo e ingreso desde la 0074: el
 * andén 15 es el 15 hoy, y el día que la bodega cambie el oficio de sitio esto sigue bueno.
 */
create function jaula_de_devoluciones() returns location
language sql stable security definer set search_path = public as $f$
  select l.*
  from dock_door d
  join location l on l.code = 'STG-' || d.code and l.retired_at is null
  where d.purpose_code = 'DEVOLUCIONES' and d.is_active
  order by d.code
  limit 1;
$f$;

/**
 * Registrar lo que volvió: un producto, una cantidad, un motivo.
 *
 * Entra como `RECEIPT` a la jaula y **no levanta tarea de guardar**. El producto se queda ahí
 * los días que haga falta; lo que lo saca es la evaluación, no una tarea que le caiga a
 * alguien por pararse en el andén 15.
 */
create function registrar_devolucion(
  p_codigo text,
  p_cajas numeric,
  p_motivo text,
  p_lote text default null,
  p_vence date default null,
  p_nota text default null
) returns table (
  devolucion_id uuid, sku text, nombre text, cantidad numeric, motivo text, jaula text
)
language plpgsql security definer set search_path = public as $f$
declare
  v_motivo motivo_de_devolucion;
  v_jaula location;
  v_prod record;
  v_por_caja numeric;
  v_qty numeric;
  v_nota text := nullif(trim(coalesce(p_nota, '')), '');
  v_lote text := nullif(trim(coalesce(p_lote, '')), '');
  v_id uuid;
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

  if coalesce(p_cajas, 0) <= 0 then
    raise exception 'Di cuántas cajas volvieron';
  end if;

  select pl.qty_base_units into v_por_caja
  from packaging_level pl where pl.id = v_prod.case_id;
  if v_por_caja is null then
    raise exception 'El producto % no tiene caja declarada: no se puede contar', v_prod.sku;
  end if;
  v_qty := p_cajas * v_por_caja;

  if v_prod.requires_fefo and p_vence is null then
    raise exception 'Ese producto lleva vencimiento: léelo de la caja';
  end if;

  perform post_movement(
    'RECEIPT', v_prod.product_id, v_qty, null, v_jaula.id, null,
    v_lote, p_vence, null, v_nota, v_prod.case_id
  );

  insert into devolucion (
    product_id, packaging_level_id, qty_base, lot, expiry_date, motivo, nota, location_id,
    registrada_por
  ) values (
    v_prod.product_id, v_prod.case_id, v_qty, v_lote, p_vence, v_motivo.code, v_nota,
    v_jaula.id, auth.uid()
  ) returning devolucion.id into v_id;

  return query
  select v_id, v_prod.sku, v_prod.name, v_qty, v_motivo.name, v_jaula.code;
end;
$f$;

/** Lo que está en la jaula esperando que alguien lo mire. */
create view en_la_jaula as
select
  d.id,
  d.registrada_at,
  (now()::date - d.registrada_at::date) as dias,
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
  quien.full_name as registrada_por
from devolucion d
join product p on p.id = d.product_id
join motivo_de_devolucion m on m.code = d.motivo
join location l on l.id = d.location_id
left join packaging_level pl on pl.id = d.packaging_level_id
left join profile quien on quien.id = d.registrada_por
where d.resuelta_at is null;

comment on view en_la_jaula is
  'La hoja de evaluación: qué volvió, por qué, cuántos días lleva esperando y a dónde lo '
  'manda su motivo.';

/**
 * Sacarla de la jaula, que es lo que la evalúa.
 *
 * El motivo ya dice a dónde va, pero el que la mira de cerca puede ver otra cosa, así que
 * puede cambiarlo: lo que queda apuntado es lo que de verdad pasó.
 *
 * - **Calidad** y **desguace** no piden posición: la primera se la da `hueco_de_calidad` y el
 *   segundo no tiene, que para eso es el desguace —el movimiento se va sin destino, como el
 *   camión desde la 0076—.
 * - **Picking** y **almacén** sí: hay que escanear dónde se dejó, con las mismas guardas que
 *   Reordenar —el grupo, el carril de un solo producto y lote—. **No se mira la máquina**, a
 *   diferencia de Reordenar, porque aquí el escaneo es la prueba de que el producto ya llegó
 *   ahí: el que evalúa decide, y el que carga puede ser otro.
 * - Si picking está lleno no hay a dónde dejarlo y la devolución **se queda en la jaula**, que
 *   es justo lo que él pidió: esperando, a la vista, sin perderse.
 */
create function resolver_devolucion(
  p_id uuid,
  p_posicion text default null,
  p_cambiar_a text default null,
  p_nota text default null
) returns table (sku text, nombre text, cantidad numeric, destino text, a text)
language plpgsql security definer set search_path = public as $f$
declare
  v_dev devolucion;
  v_motivo motivo_de_devolucion;
  v_destino text;
  v_dest location;
  v_hueco location;
  v_nota text := nullif(trim(coalesce(p_nota, '')), '');
  v_prod product;
  v_hay numeric;
  v_a text;
begin
  if not has_role('supervisor', 'admin') then
    raise exception 'Evaluar la devolución es del supervisor o del jefe de bodega';
  end if;

  select * into v_dev from devolucion where id = p_id;
  if not found then
    raise exception 'Esa devolución no existe';
  end if;
  if v_dev.resuelta_at is not null then
    raise exception 'Esa devolución ya se resolvió';
  end if;

  select * into v_motivo from motivo_de_devolucion where code = v_dev.motivo;
  v_destino := coalesce(nullif(upper(trim(coalesce(p_cambiar_a, ''))), ''), v_motivo.destino);
  if v_destino not in ('PICKING', 'ALMACEN', 'CALIDAD', 'DESGUACE') then
    raise exception 'A dónde va sólo puede ser picking, almacén, calidad o desguace';
  end if;

  select * into v_prod from product where id = v_dev.product_id;

  -- Lo que hay de verdad en la jaula de ese producto y ese lote. Si alguien ya se lo llevó a
  -- mano, la hoja no puede mover lo que no está.
  select coalesce(sum(s.qty_base), 0) into v_hay
  from stock s
  where s.location_id = v_dev.location_id
    and s.product_id = v_dev.product_id
    and s.lot is not distinct from v_dev.lot
    and s.expiry_date is not distinct from v_dev.expiry_date;

  if v_hay < v_dev.qty_base then
    raise exception
      'En la jaula sólo quedan % de las % que dice esta devolución: alguien ya la movió',
      v_hay, v_dev.qty_base;
  end if;

  if v_destino = 'DESGUACE' then
    perform post_movement(
      'ADJUST', v_dev.product_id, v_dev.qty_base, v_dev.location_id, null, null,
      v_dev.lot, v_dev.expiry_date, v_motivo.reason_code, coalesce(v_nota, v_dev.nota),
      v_dev.packaging_level_id
    );
    v_a := 'fuera del inventario';

  elsif v_destino = 'CALIDAD' then
    if coalesce(v_nota, v_dev.nota) is null then
      raise exception 'Escribe qué tiene ese producto: eso es lo que va a leer calidad';
    end if;
    select * into v_hueco from location where id = hueco_de_calidad(v_dev.product_id);
    if not found then
      if calidad_tiene_posiciones() then
        raise exception
          'Los espacios de calidad están llenos. Hay que soltar o desguazar lo que ya está ahí';
      end if;
      raise exception
        'Calidad no tiene ni un espacio marcado. El jefe de bodega los marca desde Áreas';
    end if;
    perform post_movement(
      'MOVE', v_dev.product_id, v_dev.qty_base, v_dev.location_id, v_hueco.id, null,
      v_dev.lot, v_dev.expiry_date, v_motivo.reason_code, coalesce(v_nota, v_dev.nota),
      v_dev.packaging_level_id
    );
    v_a := v_hueco.code;

  else
    if coalesce(trim(p_posicion), '') = '' then
      raise exception 'Escanea dónde lo dejaste';
    end if;
    v_dest := destino_valido(p_posicion);

    if (area_de(v_dest.id)).code is distinct from v_destino then
      raise exception 'Eso va a %, y % es de %', lower(v_destino), v_dest.code,
        lower(coalesce((area_de(v_dest.id)).code, 'ningún área'));
    end if;

    if (select bool_or(segrega_no_alimento) from site)
       and v_dest.grupo is not null
       and v_dest.grupo <> grupo_del_producto(v_dev.product_id)
    then
      if v_dest.grupo = 'NO_ALIMENTO' then
        raise exception 'Ahí sólo va lo que no es alimento. Busca otro hueco';
      end if;
      raise exception 'Eso no es alimento y ahí sí. Llévalo a su zona';
    end if;

    if exists (
      select 1 from stock st
      join location l on l.id = st.location_id
      where l.carril = v_dest.carril and st.qty_base > 0
        and (st.product_id <> v_dev.product_id or st.lot is distinct from v_dev.lot)
    ) then
      raise exception 'En ese carril hay otro producto o lote. Busca otro hueco';
    end if;

    perform post_movement(
      'MOVE', v_dev.product_id, v_dev.qty_base, v_dev.location_id, v_dest.id, null,
      v_dev.lot, v_dev.expiry_date, v_motivo.reason_code, coalesce(v_nota, v_dev.nota),
      v_dev.packaging_level_id
    );
    v_a := v_dest.code;
  end if;

  update devolucion
     set resuelta_at = now(),
         resuelta_por = auth.uid(),
         destino_final = v_destino,
         nota = coalesce(v_nota, nota)
   where id = v_dev.id;

  return query select v_prod.sku, v_prod.name, v_dev.qty_base, v_destino, v_a;
end;
$f$;

grant execute on function jaula_de_devoluciones, registrar_devolucion, resolver_devolucion
  to authenticated;
