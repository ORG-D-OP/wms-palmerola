-- La devolución que cambia de destino llegaba a calidad sin decir por qué.
--
-- `resolver_devolucion` apuntaba el movimiento con la razón del **motivo** y no con la del
-- **destino**. Mientras no se cambie el destino da igual —cada motivo nace con la razón que
-- le toca—, pero el jefe puede cambiarlo, y para eso está la pantalla: una devolución de
-- «cliente cerrado» mandada a calidad quedaba apuntada como `TRASLADO`.
--
-- Y `en_calidad` busca el `BLOQ_CAL` para saber la nota, desde cuándo está y quién lo retuvo.
-- Como no lo encontraba, el pallet salía en la lista de retenidos **sin nota, sin fecha y sin
-- firma**: justo la nota que la pantalla había pedido diciendo «eso es lo que va a leer
-- calidad». Visto a clic contra producción.
--
-- La razón de cada destino no hace falta escribirla: ya está en el catálogo de motivos, que
-- es el que dice qué razón lleva cada destino. Lo demás de la función queda igual, declarado
-- desde su versión vigente (0139).

create or replace function resolver_devolucion(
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
  v_area area;
  v_razon text;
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

  -- La razón del movimiento es la del destino y no la del motivo: si el que la mira de cerca
  -- manda a calidad una devolución de «cliente cerrado», eso es un bloqueo de calidad y no un
  -- traslado. Cuál es la de cada destino ya está en el catálogo: la del motivo que nace con
  -- ese destino.
  if v_destino = v_motivo.destino then
    v_razon := v_motivo.reason_code;
  else
    select m.reason_code into v_razon
    from motivo_de_devolucion m
    where m.destino = v_destino and m.is_active
    order by m.sort_order
    limit 1;
    if v_razon is null then
      raise exception 'No hay ningún motivo que mande a %: avisa al jefe', lower(v_destino);
    end if;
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
      v_dev.lot, v_dev.expiry_date, v_razon, coalesce(v_nota, v_dev.nota),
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
      v_dev.lot, v_dev.expiry_date, v_razon, coalesce(v_nota, v_dev.nota),
      v_dev.packaging_level_id
    );
    v_a := v_hueco.code;

  else
    if coalesce(trim(p_posicion), '') = '' then
      raise exception 'Escanea dónde lo dejaste';
    end if;
    v_dest := destino_valido(p_posicion);
    v_area := area_de(v_dest.id);

    if v_area.code is distinct from v_destino then
      raise exception 'Eso va a %, y % es de %',
        coalesce((select short_name from area where code = v_destino), lower(v_destino)),
        v_dest.code,
        coalesce(v_area.short_name, lower(v_area.code), 'ningún área');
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
      v_dev.lot, v_dev.expiry_date, v_razon, coalesce(v_nota, v_dev.nota),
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
