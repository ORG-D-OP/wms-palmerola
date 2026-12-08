/**
 * La devolución se puede partir.
 *
 * Una devolución era un destino, todo o nada. Y el caso normal de lo que vuelve de ruta es el
 * contrario: de las diez cajas que volvieron, tres venían golpeadas y se van al desguace, y
 * siete están buenas y vuelven a surtirse. Con la hoja de antes había que resolverla entera a
 * un sitio y arreglar el resto a mano por fuera del sistema, que es justo lo que el sistema
 * venía a quitar.
 *
 * **Lo que volvió no se parte; lo que se hace con ello, sí.** La devolución sigue siendo una
 * fila: un producto, un motivo, un lote, quién la recibió y cuándo. Lo que se añade es la
 * lista de lo que fue saliendo de la jaula, pedazo por pedazo, cada uno con su cantidad, su
 * destino, dónde se dejó, quién lo sacó y a qué hora. Es la misma forma que ya tiene el
 * chequeo por línea: una firma por acto, no una firma por camión.
 *
 * De ahí sale todo lo demás:
 *
 * - **Lo que queda en la jaula** es lo que volvió menos lo que ya salió, y la vista lo dice.
 * - **La devolución se cierra cuando no queda nada**, no al primer pedazo.
 * - Si los pedazos no fueron al mismo sitio, el destino de la devolución entera es «varios»,
 *   porque ya no hay uno: a dónde fue cada cosa está en las salidas.
 *
 * Sin decir cuánto va, va todo lo que queda, que es como funcionaba antes y es lo que pasa la
 * mayoría de las veces: así quien no tiene nada que partir no teclea nada.
 */

create table devolucion_salida (
  id uuid primary key default gen_random_uuid(),
  devolucion_id uuid not null references devolucion on delete restrict,
  qty_base numeric(14, 3) not null check (qty_base > 0),
  destino text not null check (destino in ('PICKING', 'ALMACEN', 'CALIDAD', 'DESGUACE')),
  -- Dónde se dejó. Vacío en el desguace, que no deja nada en ninguna parte.
  location_id uuid references location on delete restrict,
  nota text check (length(nota) <= 500),
  salio_por uuid references auth.users on delete set null,
  salio_at timestamptz not null default now(),
  check ((destino = 'DESGUACE') = (location_id is null))
);

create index on devolucion_salida (devolucion_id);

comment on table devolucion_salida is
  'Cada pedazo que sale de la jaula: cuánto, a dónde, dónde se dejó y quién lo sacó. Una '
  'devolución puede tener varios, porque de diez cajas tres se desguazan y siete se recuperan.';

alter table devolucion_salida enable row level security;

create policy devolucion_salida_lectura on devolucion_salida
  for select to authenticated using (true);

grant select on devolucion_salida to authenticated;

-- El destino de la devolución entera puede ser «varios» desde que se puede partir.
alter table devolucion drop constraint if exists devolucion_destino_final_check;
alter table devolucion add constraint devolucion_destino_final_check
  check (destino_final in ('PICKING', 'ALMACEN', 'CALIDAD', 'DESGUACE', 'VARIOS'));

comment on column devolucion.destino_final is
  'A dónde acabó, cuando acabó en un solo sitio. «VARIOS» cuando se partió: el detalle está '
  'en `devolucion_salida`.';

-- Y la jaula enseña lo que queda, no lo que volvió.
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
  coalesce(salidas.ya, 0) as ya_salio
from devolucion d
join product p on p.id = d.product_id
join motivo_de_devolucion m on m.code = d.motivo
join location l on l.id = d.location_id
left join packaging_level pl on pl.id = d.packaging_level_id
left join profile quien on quien.id = d.registrada_por
left join lateral (
  select sum(x.qty_base) as ya from devolucion_salida x where x.devolucion_id = d.id
) salidas on true
where d.resuelta_at is null;

comment on view en_la_jaula is
  'Lo que sigue en la jaula esperando que alguien lo mire: `queda` es lo que hay de verdad, '
  'que no es lo que volvió cuando la devolución ya se partió.';

-- La firma cambia y el tipo de retorno también, así que se tira la vieja.
drop function if exists resolver_devolucion(uuid, text, text, text);

create or replace function resolver_devolucion(
  p_id uuid,
  p_posicion text default null,
  p_cambiar_a text default null,
  p_nota text default null,
  p_cajas numeric default null,
  p_sueltas numeric default null
) returns table (sku text, nombre text, cantidad numeric, destino text, a text, queda numeric)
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
  v_por_caja numeric;
  v_queda numeric;
  v_cuanto numeric;
  v_destinos text[];
  -- Dónde quedó el pedazo. Se pone en cada rama porque `v_dest` y `v_hueco` sólo existen en
  -- la suya: mirar el que no se asignó revienta en plpgsql.
  v_donde uuid;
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

  -- Lo que sigue en la jaula es lo que volvió menos lo que ya se ha sacado a pedazos.
  v_queda := v_dev.qty_base - coalesce((
    select sum(x.qty_base) from devolucion_salida x where x.devolucion_id = v_dev.id
  ), 0);
  if v_queda <= 0 then
    raise exception 'De esa devolución ya no queda nada en la jaula';
  end if;

  select pl.qty_base_units into v_por_caja
  from packaging_level pl where pl.id = v_dev.packaging_level_id;
  v_por_caja := coalesce(v_por_caja, 1);

  -- Sin decir cuánto, va todo lo que queda: es el caso de siempre y no hay que teclear nada.
  if p_cajas is null and p_sueltas is null then
    v_cuanto := v_queda;
  else
    if coalesce(p_cajas, 0) < 0 or coalesce(p_sueltas, 0) < 0 then
      raise exception 'Las cajas y las sueltas no pueden ser negativas';
    end if;
    if coalesce(p_cajas, 0) <> trunc(coalesce(p_cajas, 0))
       or coalesce(p_sueltas, 0) <> trunc(coalesce(p_sueltas, 0)) then
      raise exception 'Las cajas y las sueltas van en números enteros';
    end if;
    v_cuanto := coalesce(p_cajas, 0) * v_por_caja + coalesce(p_sueltas, 0);
    if v_cuanto <= 0 then
      raise exception 'Di cuánto de esa devolución va a ese destino';
    end if;
    if v_cuanto > v_queda then
      raise exception 'De esa devolución quedan %, y eso son %',
        texto_cajas(v_queda, v_por_caja), texto_cajas(v_cuanto, v_por_caja);
    end if;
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

  if v_hay < v_cuanto then
    raise exception
      'En la jaula sólo quedan % de las % que se quieren sacar: alguien ya la movió',
      v_hay, v_cuanto;
  end if;

  if v_destino = 'DESGUACE' then
    perform post_movement(
      'ADJUST', v_dev.product_id, v_cuanto, v_dev.location_id, null, null,
      v_dev.lot, v_dev.expiry_date, v_razon, coalesce(v_nota, v_dev.nota),
      v_dev.packaging_level_id
    );
    v_donde := null;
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
      'MOVE', v_dev.product_id, v_cuanto, v_dev.location_id, v_hueco.id, null,
      v_dev.lot, v_dev.expiry_date, v_razon, coalesce(v_nota, v_dev.nota),
      v_dev.packaging_level_id
    );
    v_donde := v_hueco.id;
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
      'MOVE', v_dev.product_id, v_cuanto, v_dev.location_id, v_dest.id, null,
      v_dev.lot, v_dev.expiry_date, v_razon, coalesce(v_nota, v_dev.nota),
      v_dev.packaging_level_id
    );
    v_donde := v_dest.id;
    v_a := v_dest.code;
  end if;

  insert into devolucion_salida (
    devolucion_id, qty_base, destino, location_id, nota, salio_por
  ) values (
    v_dev.id, v_cuanto, v_destino, v_donde, v_nota, auth.uid()
  );

  v_queda := v_queda - v_cuanto;

  -- Se cierra cuando ya no queda nada en la jaula, no al primer pedazo. Y si los pedazos no
  -- fueron todos al mismo sitio, el destino de la devolución entera es «varios»: la verdad
  -- de a dónde fue cada cosa está en las salidas, una por una.
  if v_queda <= 0 then
    select array_agg(distinct x.destino) into v_destinos
    from devolucion_salida x where x.devolucion_id = v_dev.id;

    update devolucion
       set resuelta_at = now(),
           resuelta_por = auth.uid(),
           destino_final = case
             when array_length(v_destinos, 1) = 1 then v_destinos[1] else 'VARIOS' end,
           nota = coalesce(v_nota, nota)
     where id = v_dev.id;
  elsif v_nota is not null then
    update devolucion set nota = v_nota where id = v_dev.id;
  end if;

  return query select v_prod.sku, v_prod.name, v_cuanto, v_destino, v_a, v_queda;
end;
$f$;

revoke execute on function
  resolver_devolucion(uuid, text, text, text, numeric, numeric) from public;
grant execute on function resolver_devolucion to authenticated;
