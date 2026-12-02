-- Retener o desguazar sólo unas cajas, no el pallet entero
--
-- `mandar_a_calidad` y `mandar_al_desguace` movían `s.qty_base`: la fila de existencia
-- completa, con su matrícula. Era todo o nada, y lo que pasa de verdad es que de un pallet
-- vienen dos cajas golpeadas. El jefe tenía que escoger entre retener mil cajas buenas o no
-- retener ninguna.
--
-- La cantidad es opcional y por defecto es todo, así que el camino del pallet entero queda
-- exactamente como estaba.

-- Los parámetros nuevos no reemplazan: crean otra función con el mismo nombre, y entonces una
-- llamada de tres argumentos queda ambigua y revienta. Hay que quitar las viejas primero.
drop function if exists mandar_a_calidad(text, text, text);
drop function if exists mandar_al_desguace(text, text, text, text);

-- Para unas cajas sueltas no se quema un espacio de pallet entero: si en calidad ya hay un
-- montón suelto del mismo producto y lote, se suman ahí. Calidad tiene once posiciones, y
-- cuatro retenciones de dos cajas la dejaban casi llena de aire.
create or replace function hueco_de_calidad_suelto(p_product_id uuid, p_lot text)
returns uuid
language sql stable security definer set search_path to 'public'
as $$
  select l.id
  from location l
  join location_area lar on lar.location_id = l.id and lar.valid_to is null
  join area a on a.id = lar.area_id and a.code = 'CALIDAD' and a.is_active
  join stock s on s.location_id = l.id and s.qty_base > 0
  where l.retired_at is null
    and l.status = 'available'
    and l.reserved_by_task_id is null
    and s.product_id = p_product_id
    and s.lpn_id is null
    and s.lot is not distinct from p_lot
    -- Y que no haya nada más ahí: si el espacio tiene otra cosa, dejarlo con dos filas hace
    -- que soltarlo después pida una matrícula que lo suelto no tiene.
    and not exists (
      select 1 from stock o
      where o.location_id = l.id and o.qty_base > 0
        and (o.product_id <> p_product_id or o.lpn_id is not null
             or o.lot is distinct from p_lot)
    )
  order by l.code
  limit 1;
$$;

comment on function hueco_de_calidad_suelto(uuid, text) is
  'El espacio de calidad donde ya hay suelto de ese producto y lote, para no gastar uno vacío '
  'con dos cajas. Nulo si no hay: entonces se coge uno vacío.';

grant execute on function hueco_de_calidad_suelto(uuid, text) to authenticated;

-- Cuántas unidades son las cajas y sueltas que pidió la pantalla. Nulo quiere decir «todo».
create or replace function cuantas_unidades(
  p_product_id uuid, p_cajas numeric, p_sueltas numeric
) returns numeric
language sql stable security definer set search_path to 'public'
as $$
  select case
    when p_cajas is null and p_sueltas is null then null
    else coalesce(p_cajas, 0)
         * coalesce((select pl.qty_base_units from packaging_level pl
                     where pl.product_id = p_product_id and pl.code = 'CASE'), 1)
       + coalesce(p_sueltas, 0)
  end;
$$;

grant execute on function cuantas_unidades(uuid, numeric, numeric) to authenticated;

-- Quién lleva ese pallet en las uñas, o nada si no lo lleva nadie.
--
-- `soltar_el_guardado` ya lo comprobaba, pero sólo se le llama cuando se va el pallet entero.
-- Con un parcial no se le llama —la tarea de guardar sigue siendo buena— y por esa rendija se
-- podían retener dos cajas de un pallet que va subido en el montacargas camino al rack.
create or replace function quien_lo_anda_guardando(p_lpn_id uuid)
returns text
language sql stable security definer set search_path to 'public'
as $$
  select coalesce(pr.full_name, 'otra persona')
  from task t
  left join profile pr on pr.id = t.assigned_to
  where p_lpn_id is not null and t.lpn_id = p_lpn_id and t.type = 'PUTAWAY'
    and t.status in ('ASSIGNED', 'IN_PROGRESS')
  limit 1;
$$;

grant execute on function quien_lo_anda_guardando(uuid) to authenticated;

create or replace function mandar_a_calidad(
  p_codigo text, p_nota text, p_pallet text default null,
  p_cajas numeric default null, p_sueltas numeric default null
)
returns table(matricula text, sku text, nombre text, cantidad numeric, de text, a text)
language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_codigo text := upper(trim(coalesce(p_codigo, '')));
  v_pallet text := nullif(upper(trim(coalesce(p_pallet, ''))), '');
  v_nota text := nullif(trim(coalesce(p_nota, '')), '');
  v_hueco location;
  v_hueco_id uuid;
  v_cuantos integer;
  v_lista text;
  v_qty numeric;
  v_parcial boolean;
  v_desprende boolean;
  v_quien text;
  s record;
begin
  if not has_role('supervisor', 'admin') then
    raise exception 'Retener producto es del supervisor o del jefe de bodega';
  end if;
  if v_codigo = '' then
    raise exception 'Escanea la posición o la matrícula del pallet que vas a retener';
  end if;
  if v_nota is null then
    raise exception 'Escribe qué tiene ese producto: eso es lo que va a leer calidad';
  end if;

  select count(*), string_agg(coalesce(h.lpn_code, 'suelto') || ' (' || h.sku || ')', ', ')
    into v_cuantos, v_lista
  from hay_en(v_codigo) h
  where v_pallet is null or h.lpn_code = v_pallet;

  if v_cuantos = 0 then
    if v_pallet is not null then
      raise exception 'El pallet % no está en %', v_pallet, v_codigo;
    end if;
    raise exception 'En % no hay nada que retener', v_codigo;
  end if;
  if v_cuantos > 1 then
    raise exception
      'En % hay % cosas: %. Escanea la matrícula del pallet que vas a retener',
      v_codigo, v_cuantos, v_lista;
  end if;

  select * into s
  from hay_en(v_codigo) h
  where v_pallet is null or h.lpn_code = v_pallet;

  v_qty := coalesce(cuantas_unidades(s.product_id, p_cajas, p_sueltas), s.qty_base);

  if v_qty <= 0 then
    raise exception 'Di cuántas cajas vas a retener';
  end if;
  if v_qty > s.qty_base then
    raise exception 'En % hay %: no puedes retener %', s.location_code, s.qty_base, v_qty;
  end if;

  -- Lo apartado para un pedido no se toca. Con el pallet entero `v_qty` es todo lo que hay,
  -- así que basta con que haya un apartado para que esto salte, igual que antes.
  if s.qty_allocated > 0 and v_qty > s.qty_base - s.qty_allocated then
    raise exception
      'Eso está apartado para un pedido: termina el surtido o suéltalo antes de retenerlo';
  end if;

  v_parcial := v_qty < s.qty_base;
  v_desprende := v_parcial and s.lpn_id is not null;

  if v_parcial then
    v_quien := quien_lo_anda_guardando(s.lpn_id);
    if v_quien is not null then
      raise exception
        'Ese pallet lo anda guardando %: que termine o lo suelte, y entonces se retiene', v_quien;
    end if;
  end if;

  if v_parcial then
    v_hueco_id := hueco_de_calidad_suelto(s.product_id, s.lot);
  end if;
  v_hueco_id := coalesce(v_hueco_id, hueco_de_calidad(s.product_id));

  select * into v_hueco from location where id = v_hueco_id;
  if not found then
    if calidad_tiene_posiciones() then
      raise exception
        'Los espacios de calidad están llenos. Hay que soltar o desguazar lo que ya está ahí';
    end if;
    raise exception
      'Calidad no tiene ni un espacio marcado. El jefe de bodega los marca desde Áreas';
  end if;

  -- Sólo cuando se va el pallet: si se queda en su sitio con el resto, la tarea de guardarlo
  -- sigue siendo buena y cancelarla dejaría el pallet varado.
  if not v_parcial then
    perform soltar_el_guardado(s.lpn_id, 'Retenido en calidad: ' || v_nota);
  end if;

  perform post_movement(
    'MOVE', s.product_id, v_qty, s.location_id, v_hueco.id, s.lpn_id, s.lot,
    s.expiry_date, 'BLOQ_CAL', v_nota, null, null, null, null, v_desprende
  );

  return query
  select case when v_desprende then 'suelto' else coalesce(s.lpn_code, 'suelto') end,
         s.sku, s.nombre, v_qty, s.location_code, v_hueco.code;
end;
$function$;

grant execute on function mandar_a_calidad(text, text, text, numeric, numeric) to authenticated;

create or replace function mandar_al_desguace(
  p_codigo text, p_motivo text, p_nota text default null, p_pallet text default null,
  p_cajas numeric default null, p_sueltas numeric default null
)
returns table(matricula text, sku text, nombre text, cantidad numeric, de text, motivo text)
language plpgsql security definer set search_path to 'public'
as $function$
declare
  v_codigo text := upper(trim(coalesce(p_codigo, '')));
  v_pallet text := nullif(upper(trim(coalesce(p_pallet, ''))), '');
  v_motivo motivo_de_desguace;
  v_cuantos integer;
  v_lista text;
  v_qty numeric;
  v_desprende boolean;
  v_quien text;
  s record;
begin
  if not has_role('supervisor', 'admin') then
    raise exception 'Sacar producto del inventario es del supervisor o del jefe de bodega';
  end if;
  if v_codigo = '' then
    raise exception 'Escanea la posición o la matrícula del pallet que va al desguace';
  end if;

  select * into v_motivo from motivo_de_desguace
  where code = upper(trim(coalesce(p_motivo, '')));
  if not found then
    raise exception 'Escoge por qué sale ese producto del almacén';
  end if;

  select count(*), string_agg(coalesce(h.lpn_code, 'suelto') || ' (' || h.sku || ')', ', ')
    into v_cuantos, v_lista
  from hay_en(v_codigo) h
  where v_pallet is null or h.lpn_code = v_pallet;

  if v_cuantos = 0 then
    if v_pallet is not null then
      raise exception 'El pallet % no está en %', v_pallet, v_codigo;
    end if;
    raise exception 'En % no hay nada que sacar', v_codigo;
  end if;
  if v_cuantos > 1 then
    raise exception
      'En % hay % cosas: %. Escanea la matrícula del pallet que va al desguace',
      v_codigo, v_cuantos, v_lista;
  end if;

  select * into s
  from hay_en(v_codigo) h
  where v_pallet is null or h.lpn_code = v_pallet;

  v_qty := coalesce(cuantas_unidades(s.product_id, p_cajas, p_sueltas), s.qty_base);

  if v_qty <= 0 then
    raise exception 'Di cuántas cajas van al desguace';
  end if;
  if v_qty > s.qty_base then
    raise exception 'En % hay %: no puedes sacar %', s.location_code, s.qty_base, v_qty;
  end if;
  if s.qty_allocated > 0 and v_qty > s.qty_base - s.qty_allocated then
    raise exception
      'Eso está apartado para un pedido: termina el surtido o suéltalo antes de sacarlo';
  end if;

  v_desprende := v_qty < s.qty_base and s.lpn_id is not null;

  if v_qty < s.qty_base then
    v_quien := quien_lo_anda_guardando(s.lpn_id);
    if v_quien is not null then
      raise exception
        'Ese pallet lo anda guardando %: que termine o lo suelte, y entonces sale', v_quien;
    end if;
  end if;

  if v_qty >= s.qty_base then
    perform soltar_el_guardado(s.lpn_id, 'Al desguace: ' || v_motivo.name);
  end if;

  perform post_movement(
    'ADJUST', s.product_id, v_qty, s.location_id, null, s.lpn_id, s.lot,
    s.expiry_date, v_motivo.code, nullif(trim(coalesce(p_nota, '')), ''),
    null, null, null, null, v_desprende
  );

  return query
  select case when v_desprende then 'suelto' else coalesce(s.lpn_code, 'suelto') end,
         s.sku, s.nombre, v_qty, s.location_code, v_motivo.name;
end;
$function$;

grant execute on function mandar_al_desguace(text, text, text, text, numeric, numeric)
  to authenticated;
