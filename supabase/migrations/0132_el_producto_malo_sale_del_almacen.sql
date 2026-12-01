/**
 * El producto que no está bueno tiene a dónde ir.
 *
 * `CALIDAD`, `DESGUACE` y `CONTENEDOR` están en el catálogo de áreas desde la 0021 y **ninguna
 * función las nombraba**: las tres nacieron virtuales, así que ni tienen posiciones ni se les
 * puede mandar nada. Medido en producción el 01/12/2026: almacén 5,077 posiciones (3,842 con
 * producto), picking 504 (349), y las otras tres en **cero**. O sea que un pallet mojado se
 * queda donde está, apartable y surtible, hasta que alguien lo baje a mano en SAP.
 *
 * Cómo las quiere José, dicho el 01/12/2026:
 *
 * - **«En calidad sí hay posición.»** Deja de ser virtual: el producto retenido se mueve de
 *   verdad a un espacio de pallet, se ve en Buscar como cualquier otra existencia, y vuelve.
 * - **«Desguace es virtual y está fuera; ahí sólo se manda el producto y de ahí no vuelve.»**
 *   No es una posición: es la salida del inventario. `area_type.is_terminal` ya lo decía desde
 *   la 0021 y sigue sin leerlo nadie, porque el desguace no necesita área: necesita un
 *   movimiento **sin destino**, que es como el libro mayor dice «esto ya no está».
 * - **«Contenedores también es virtual y vive fuera del almacén: se guarda la cantidad de
 *   producto pero no tienen posición.»** Eso es un saldo sin posición, y `stock.location_id`
 *   es `not null`. No se toca aquí: queda dicho en el PR y se hace aparte.
 *
 * Las posiciones de calidad **no se inventan en esta migración**: las marca el jefe de bodega
 * desde Áreas, como las de retornables, porque es él quien sabe qué esquina de la bodega es.
 * Dejar de ser virtual es justo lo que la pantalla de Áreas necesita para ofrecerla —filtra
 * las virtuales de la lista de destinos—, y hasta que marque la primera, mandar a calidad se
 * niega diciendo exactamente eso.
 *
 * Lo que se revisó antes de quitarle lo virtual, porque `not tp.is_virtual` sale en catorce
 * sitios: de esos, los vivos son dos funciones. `suggest_putaway_location` (0097) exige además
 * `a.code = 'ALMACEN'`, así que el motor no va a ofrecer un hueco de calidad para guardar; y
 * `release_order` (0052) ya no reparte él, delega en `apartar_linea` (0118), que exige
 * `ALMACEN` para el pallet entero y `PICKING` para lo suelto. Así que lo retenido no se aparta
 * ni se surte, que es el objeto de retenerlo. Donde sí aparece desde hoy es en la ocupación
 * del tablero y de Áreas, y ahí tiene que aparecer: es producto que está en la bodega.
 */

update area_type
set is_virtual = false
where code = 'CALIDAD';

comment on column area_type.is_virtual is
  'El área no tiene posiciones y la existencia no vive ahí. Calidad dejó de serlo en la 0132: '
  'el producto retenido se mueve a un espacio de pallet de verdad. Siguen virtuales el '
  'desguace, que es la salida del inventario, y los contenedores de patio.';

/**
 * Los motivos con los que se saca producto del almacén, en una lista con nombre.
 *
 * Son los seis de la hoja «Motivos» que trajo la 0073 —clase **Z01** de SAP, agrupados allá
 * bajo un solo título, «Producto averiado en Almacén»—, y son exactamente los que cuadran con
 * la papelería cuando alguien pregunte por qué falta ese pallet. No se inventa una columna
 * nueva para marcarlos: la clase de SAP ya los distingue, y así el día que llegue un séptimo
 * código Z01 se ofrece solo.
 *
 * Fuera quedan los otros MERMA: `PERDIDA` es del conteo —la pérdida que aparece al recontar,
 * no una decisión de nadie— y por eso no sale en esta lista.
 */
create or replace view motivo_de_desguace as
select code, name, description, requires_note, sort_order
from reason_code
where is_active and category = 'MERMA' and sap_class = 'Z01'
order by sort_order, name;

comment on view motivo_de_desguace is
  'Los motivos por los que un pallet sale del inventario, los de la hoja de SAP. Los ofrece '
  'la pantalla de Calidad y los exige mandar_al_desguace.';

/**
 * El espacio de calidad donde va este pallet. Lo escoge el sistema, no la persona.
 *
 * **Uno por espacio, aunque el producto se apile.** En el almacén el tope lo dice el maestro
 * —`pallets_que_caben`—, pero ese tope cuenta matrículas, y lo retenido puede ser media tarima
 * sin matrícula: dos renglones sueltos en el mismo sitio dejan a `hay_en` devolviendo «aquí
 * hay 2 cosas: suelto, suelto» y pidiendo una matrícula que no existe, que es un callejón sin
 * salida. Un espacio vacío por cosa retenida, y el que tiene algo no se ofrece: son veinte o
 * treinta espacios en una esquina, no media bodega.
 *
 * El parámetro del producto no se usa hoy, y se queda porque el día que esto escoja por
 * tamaño o por grupo —el jabón no duerme con la comida, migración 0097— es lo que va a mirar.
 */
create or replace function hueco_de_calidad(p_product_id uuid) returns uuid
language sql stable security definer set search_path = public as $f$
  select l.id
  from location l
  join location_usage u on u.code = l.usage_code and u.holds_product and u.is_active
  join location_area lar on lar.location_id = l.id and lar.valid_to is null
  join area a on a.id = lar.area_id and a.code = 'CALIDAD' and a.is_active
  where l.retired_at is null
    and l.status = 'available'
    and l.reserved_by_task_id is null
    and not exists (select 1 from stock s where s.location_id = l.id and s.qty_base > 0)
  order by l.code
  limit 1;
$f$;

/** Si hay alguna marcada, para poder decir «está llena» aparte de «no hay ninguna». */
create or replace function calidad_tiene_posiciones() returns boolean
language sql stable security definer set search_path = public as $f$
  select exists (
    select 1
    from location l
    join location_usage u on u.code = l.usage_code and u.holds_product and u.is_active
    join location_area lar on lar.location_id = l.id and lar.valid_to is null
    join area a on a.id = lar.area_id and a.code = 'CALIDAD' and a.is_active
    where l.retired_at is null
  );
$f$;

/** Lo que hay retenido, con el motivo por el que entró, desde cuándo y de quién es la firma. */
create or replace view en_calidad as
select
  l.code as posicion,
  lp.code as matricula,
  p.sku,
  p.name as producto,
  s.lot,
  s.expiry_date,
  s.qty_base,
  m.note as nota,
  m.occurred_at as desde,
  pr.full_name as quien
from stock s
join location l on l.id = s.location_id
join location_area lar on lar.location_id = l.id and lar.valid_to is null
join area a on a.id = lar.area_id and a.code = 'CALIDAD' and a.is_active
join product p on p.id = s.product_id
left join lpn lp on lp.id = s.lpn_id
left join lateral (
  select mv.note, mv.occurred_at, mv.actor_id
  from stock_movement mv
  where mv.to_location_id = s.location_id
    and mv.product_id = s.product_id
    and mv.lpn_id is not distinct from s.lpn_id
    and mv.reason_code = 'BLOQ_CAL'
  order by mv.occurred_at desc
  limit 1
) m on true
left join profile pr on pr.id = m.actor_id
where s.qty_base > 0;

/**
 * El guardado que ese pallet tenía pendiente.
 *
 * El caso normal no es un pallet dormido en su rack: es el que acaba de bajar del camión y
 * viene mojado. Ése está en el andén con una tarea de **guardar** abierta y un hueco apartado
 * para él, así que moverlo a calidad sin tocar la tarea deja al montacarguista buscando en el
 * andén un pallet que ya no está, y el hueco apartado para nadie —el mismo agujero que la 0119
 * tapó con `cancelar_guardado`—.
 *
 * Si nadie la ha tomado, se cierra aquí con su razón y se suelta el hueco, que es lo que hace
 * `cancelar_guardado`. Si alguien ya la empezó, no: la tarea empezada es suya hasta que la
 * cierre, así que se niega y se dice quién la tiene.
 */
create or replace function soltar_el_guardado(p_lpn_id uuid, p_razon text) returns integer
language plpgsql security definer set search_path = public as $f$
declare
  v_quien text;
  v_n integer;
begin
  if p_lpn_id is null then
    return 0;
  end if;

  select coalesce(pr.full_name, 'otra persona') into v_quien
  from task t
  left join profile pr on pr.id = t.assigned_to
  where t.lpn_id = p_lpn_id and t.type = 'PUTAWAY'
    and t.status in ('ASSIGNED', 'IN_PROGRESS')
  limit 1;

  if v_quien is not null then
    raise exception
      'Ese pallet lo anda guardando %: que termine o lo suelte, y entonces se retiene', v_quien;
  end if;

  update task
  set status = 'CANCELLED', completed_at = now(), closed_reason = p_razon
  where lpn_id = p_lpn_id and type = 'PUTAWAY' and status in ('READY', 'BLOCKED');

  get diagnostics v_n = row_count;

  update location set reserved_by_task_id = null, reserved_until = null
  where reserved_by_task_id in (
    select id from task where lpn_id = p_lpn_id and type = 'PUTAWAY' and status = 'CANCELLED'
  );

  return v_n;
end;
$f$;

/**
 * Retener un pallet: sale de su posición y se va a calidad.
 *
 * Se escanea lo que uno tiene delante —la posición o la matrícula—, y la matrícula aparte por
 * si en el sitio hay varios pallets: es el mismo trato que `reordenar`, y por la misma razón.
 *
 * El motivo no se pregunta porque hay uno solo para esto: `BLOQ_CAL`, «bloqueado por
 * calidad», que es el que la 0073 dejó encendido justo porque **retiene y no saca**. Los de
 * la hoja de SAP son salidas, y ponerle un código de salida a un movimiento que no saca nada
 * deja la papelería diciendo una mentira. La nota sí, y la exige el motivo: el pallet se
 * retiene por algo que hay que poder leer mañana.
 *
 * Y no se retiene lo que está apartado para un camión, igual que no se reordena: primero se
 * suelta el pedido.
 */
create or replace function mandar_a_calidad(
  p_codigo text,
  p_nota text,
  p_pallet text default null
) returns table(matricula text, sku text, nombre text, cantidad numeric, de text, a text)
language plpgsql security definer set search_path = public as $f$
declare
  v_codigo text := upper(trim(coalesce(p_codigo, '')));
  v_pallet text := nullif(upper(trim(coalesce(p_pallet, ''))), '');
  v_nota text := nullif(trim(coalesce(p_nota, '')), '');
  v_hueco location;
  v_cuantos integer;
  v_lista text;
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

  if s.qty_allocated > 0 then
    raise exception
      'Eso está apartado para un pedido: termina el surtido o suéltalo antes de retenerlo';
  end if;

  select * into v_hueco from location where id = hueco_de_calidad(s.product_id);
  if not found then
    if calidad_tiene_posiciones() then
      raise exception
        'Los espacios de calidad están llenos. Hay que soltar o desguazar lo que ya está ahí';
    end if;
    raise exception
      'Calidad no tiene ni un espacio marcado. El jefe de bodega los marca desde Áreas';
  end if;

  perform soltar_el_guardado(s.lpn_id, 'Retenido en calidad: ' || v_nota);

  perform post_movement(
    'MOVE', s.product_id, s.qty_base, s.location_id, v_hueco.id, s.lpn_id, s.lot,
    s.expiry_date, 'BLOQ_CAL', v_nota
  );

  return query
  select coalesce(s.lpn_code, 'suelto'), s.sku, s.nombre, s.qty_base, s.location_code,
         v_hueco.code;
end;
$f$;

/**
 * Sacarlo del inventario: al desguace, y de ahí no vuelve.
 *
 * El movimiento se va **sin destino** —`to_location_id` en nulo, que `post_movement` aplica
 * sólo del lado que viene desde la 0022, y es como sale el camión desde la 0076—, y eso es el
 * desguace entero: el saldo deja de
 * estar y el asiento queda con su motivo, su nota y su firma. No hace falta posición porque
 * no la hay: está fuera.
 *
 * Es la puerta que faltaba. Lo vencido, desde la 0077, no se aparta ni se surte, pero seguía
 * contando como existencia en su hueco de rack sin forma de sacarlo del WMS.
 *
 * Se saca el renglón completo del pallet, no cajas sueltas: contar cajas rotas de un pallet
 * que sigue bueno es otro trabajo y no está hecho.
 */
create or replace function mandar_al_desguace(
  p_codigo text,
  p_motivo text,
  p_nota text default null,
  p_pallet text default null
) returns table(matricula text, sku text, nombre text, cantidad numeric, de text, motivo text)
language plpgsql security definer set search_path = public as $f$
declare
  v_codigo text := upper(trim(coalesce(p_codigo, '')));
  v_pallet text := nullif(upper(trim(coalesce(p_pallet, ''))), '');
  v_motivo motivo_de_desguace;
  v_cuantos integer;
  v_lista text;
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

  if s.qty_allocated > 0 then
    raise exception
      'Eso está apartado para un pedido: termina el surtido o suéltalo antes de sacarlo';
  end if;

  perform soltar_el_guardado(s.lpn_id, 'Al desguace: ' || v_motivo.name);

  perform post_movement(
    'ADJUST', s.product_id, s.qty_base, s.location_id, null, s.lpn_id, s.lot,
    s.expiry_date, v_motivo.code, nullif(trim(coalesce(p_nota, '')), '')
  );

  return query
  select coalesce(s.lpn_code, 'suelto'), s.sku, s.nombre, s.qty_base, s.location_code,
         v_motivo.name;
end;
$f$;

/**
 * La vuelta: lo que resultó bueno se va al almacén, y lo que quedó a medias, a picking.
 *
 * Es la regla del 11 de noviembre, tal cual: «si es un pallet entero y está bueno, vuelve al
 * área almacén entero; si es medio pallet y está bueno, va a picking». Entero se mide contra
 * el maestro —las cajas que lleva una tarima de ese producto por las unidades de la caja, lo
 * mismo que mira el aviso de reabastecimiento—, no contra lo que uno crea.
 *
 * La posición la ofrece el sistema en los dos casos: el motor de huecos para el almacén, y la
 * cara de picking del producto —la posición de picking donde ya está ese producto— cuando lo
 * que vuelve es medio pallet. El motivo es `TRASLADO`, el mismo de reordenar: esto es un
 * movimiento interno, no una devolución de cliente ni un ajuste.
 */
create or replace function devolver_de_calidad(
  p_codigo text,
  p_pallet text default null
) returns table(matricula text, sku text, nombre text, cantidad numeric, de text, a text)
language plpgsql security definer set search_path = public as $f$
declare
  v_codigo text := upper(trim(coalesce(p_codigo, '')));
  v_pallet text := nullif(upper(trim(coalesce(p_pallet, ''))), '');
  v_dest location;
  v_entero boolean;
  v_tope numeric;
  v_cuantos integer;
  v_lista text;
  s record;
begin
  if not has_role('supervisor', 'admin') then
    raise exception 'Soltar lo retenido es del supervisor o del jefe de bodega';
  end if;
  if v_codigo = '' then
    raise exception 'Escanea el espacio de calidad o la matrícula del pallet que vas a soltar';
  end if;

  select count(*), string_agg(coalesce(h.lpn_code, 'suelto') || ' (' || h.sku || ')', ', ')
    into v_cuantos, v_lista
  from hay_en(v_codigo) h
  where v_pallet is null or h.lpn_code = v_pallet;

  if v_cuantos = 0 then
    if v_pallet is not null then
      raise exception 'El pallet % no está en %', v_pallet, v_codigo;
    end if;
    raise exception 'En % no hay nada retenido', v_codigo;
  end if;
  if v_cuantos > 1 then
    raise exception
      'En % hay % cosas: %. Escanea la matrícula del pallet que vas a soltar',
      v_codigo, v_cuantos, v_lista;
  end if;

  select * into s
  from hay_en(v_codigo) h
  where v_pallet is null or h.lpn_code = v_pallet;

  if not exists (
    select 1
    from location_area lar
    join area a on a.id = lar.area_id
    where lar.location_id = s.location_id and lar.valid_to is null and a.code = 'CALIDAD'
  ) then
    raise exception 'Eso no está en calidad: está en %', s.location_code;
  end if;

  select coalesce(pc.cases_per_pallet, 0) * coalesce(pl.qty_base_units, 1) into v_tope
  from product p
  left join pallet_config pc on pc.product_id = p.id and pc.is_default
  left join packaging_level pl on pl.product_id = p.id and pl.code = 'CASE'
  where p.id = s.product_id;

  v_entero := s.lpn_id is not null and (coalesce(v_tope, 0) = 0 or s.qty_base >= v_tope);

  if v_entero then
    select * into v_dest from location
    where id = suggest_putaway_location(s.product_id, s.lot, s.expiry_date);
    if not found then
      raise exception
        'No hay hueco en el almacén para ese pallet. Hay que hacer sitio antes de soltarlo';
    end if;
  else
    select l.* into v_dest
    from stock st
    join location l on l.id = st.location_id
    join location_area lar on lar.location_id = l.id and lar.valid_to is null
    join area a on a.id = lar.area_id and a.type_code = 'PICKING' and a.is_active
    where st.product_id = s.product_id and st.qty_base > 0 and l.retired_at is null
    order by l.pick_sequence nulls last, l.code
    limit 1;
    if not found then
      raise exception
        'Ese producto no tiene cara de picking, y lo que vuelve es menos de un pallet. El jefe de bodega la marca desde Áreas';
    end if;
    -- Las mismas comprobaciones que hace reordenar al dejar algo en un sitio: la cara puede
    -- haberse llenado, haberse apartado o tener otro lote mientras esto estaba retenido.
    if v_dest.status <> 'available' or v_dest.reserved_by_task_id is not null then
      raise exception
        'La cara de picking de ese producto, %, está apartada o fuera de servicio', v_dest.code;
    end if;
    if exists (
      select 1 from stock st
      join location l on l.id = st.location_id
      where l.carril = v_dest.carril and st.qty_base > 0
        and (st.product_id <> s.product_id or st.lot is distinct from s.lot)
    ) then
      raise exception
        'En la cara de picking hay otro lote de ese producto. Hay que vaciarla antes de soltar esto';
    end if;
    if s.lpn_id is not null and pallets_que_caben(v_dest.id, s.product_id) <= 0 then
      raise exception 'En la cara de picking, %, no cabe otro pallet', v_dest.code;
    end if;
  end if;

  perform post_movement(
    'MOVE', s.product_id, s.qty_base, s.location_id, v_dest.id, s.lpn_id, s.lot,
    s.expiry_date, 'TRASLADO'
  );

  return query
  select coalesce(s.lpn_code, 'suelto'), s.sku, s.nombre, s.qty_base, s.location_code,
         v_dest.code;
end;
$f$;

/**
 * Y a calidad no se reordena ni se guarda por la puerta de atrás.
 *
 * `destino_valido` es lo que mira `reordenar`, y con calidad dejando de ser virtual sus
 * posiciones pasarían todas sus comprobaciones: un montacarguista podría dejar ahí un pallet
 * bueno, o sacar de ahí uno retenido, sin motivo y sin nota. El rastro de por qué se retuvo es
 * lo único que hace que retener signifique algo, así que esa puerta se cierra: a calidad se
 * entra y se sale por su pantalla.
 *
 * `complete_putaway` no hace falta tocarlo por el motor —`suggest_putaway_location` sólo
 * ofrece almacén—, pero sí por la mano: el que guarda puede escanear la posición que quiera.
 */
create or replace function es_de_calidad(p_location_id uuid) returns boolean
language sql stable security definer set search_path = public as $f$
  select exists (
    select 1
    from location_area la
    join area a on a.id = la.area_id
    where la.location_id = p_location_id and la.valid_to is null and a.code = 'CALIDAD'
  );
$f$;

create or replace function destino_valido(p_codigo text)
returns location
language plpgsql stable security definer set search_path = public as $f$
declare
  v_dest location;
begin
  select * into v_dest from location where code = upper(trim(coalesce(p_codigo, '')));
  if not found then
    raise exception 'No existe la posición %', p_codigo;
  end if;
  if v_dest.retired_at is not null or v_dest.status <> 'available' then
    raise exception 'La posición % no está disponible', v_dest.code;
  end if;
  if not es_de_almacenaje(v_dest.id) then
    raise exception
      'En % no se guarda: es de paso y lo que se queda ahí no lo cuenta nadie', v_dest.code;
  end if;
  if es_de_calidad(v_dest.id) then
    raise exception
      'A calidad se manda desde su pantalla, con el motivo y la nota. Ahí no se deja un pallet a mano';
  end if;
  if not exists (
    select 1 from location_usage u
    where u.code = v_dest.usage_code and u.holds_product and u.is_active
  ) then
    raise exception 'En % no va producto', v_dest.code;
  end if;
  if v_dest.reserved_by_task_id is not null then
    raise exception 'La posición % está apartada para otra tarea', v_dest.code;
  end if;
  return v_dest;
end;
$f$;

create or replace function reordenar(p_origen text, p_destino text, p_pallet text default null)
returns table(pallet text, sku text, nombre text, cantidad numeric, de text, a text)
language plpgsql security definer set search_path = public as $f$
declare
  v_origen text := upper(trim(coalesce(p_origen, '')));
  v_pallet text := nullif(upper(trim(coalesce(p_pallet, ''))), '');
  v_dest location;
  v_cuantos integer;
  v_min smallint;
  v_max smallint;
  v_nivel smallint;
  v_lista text;
  s record;
begin
  if v_origen = '' or coalesce(trim(p_destino), '') = '' then
    raise exception 'Escanea el lugar de donde sale y el lugar a donde va';
  end if;

  v_dest := destino_valido(p_destino);

  select count(*), string_agg(coalesce(h.lpn_code, 'suelto') || ' (' || h.sku || ')', ', ')
    into v_cuantos, v_lista
  from hay_en(v_origen) h
  where v_pallet is null or h.lpn_code = v_pallet;

  if v_cuantos = 0 then
    if v_pallet is not null then
      raise exception 'El pallet % no está en %', v_pallet, v_origen;
    end if;
    raise exception 'En % no hay nada que mover', v_origen;
  end if;

  if v_cuantos > 1 then
    raise exception
      'En % hay % cosas: %. Escanea la matrícula del pallet que vas a mover',
      v_origen, v_cuantos, v_lista;
  end if;

  select * into s
  from hay_en(v_origen) h
  where v_pallet is null or h.lpn_code = v_pallet;

  if s.location_id = v_dest.id then
    raise exception 'Ya está en %', v_dest.code;
  end if;
  if s.qty_allocated > 0 then
    raise exception
      'Eso está apartado para un pedido: termina el surtido o suéltalo antes de moverlo';
  end if;

  -- Lo retenido sale por su pantalla, con el motivo de la vuelta y el destino que manda la
  -- regla —pallet entero al almacén, medio pallet a picking—, no a donde apunte un escaneo.
  if es_de_calidad(s.location_id) then
    raise exception
      'Eso está retenido en calidad: se suelta desde su pantalla, que lo manda a donde va';
  end if;

  v_min := nivel_minimo_de(auth.uid());
  v_max := alcance_de(auth.uid());

  select greatest(coalesce(l.level, 0), coalesce(v_dest.level, 0)) into v_nivel
  from location l where l.id = s.location_id;

  if v_nivel > v_max then
    raise exception
      'Ese movimiento toca el nivel % y tu equipo no llega. Entra a trabajo con el montacargas de rack',
      v_nivel;
  end if;
  if v_nivel < v_min then
    raise exception
      'Ese movimiento es todo de piso y andas con el montacargas de rack: el piso lo mueve uno de piso';
  end if;

  if (select bool_or(segrega_no_alimento) from site)
     and v_dest.grupo is not null
     and v_dest.grupo <> grupo_del_producto(s.product_id)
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
      and (st.product_id <> s.product_id or st.lot is distinct from s.lot)
  ) then
    if v_dest.kind in ('rack_single', 'rack_double_deep') then
      raise exception
        'El frente y el fondo de esa bahía van juntos, y ahí hay otro producto o lote. Busca otro hueco';
    end if;
    raise exception 'En ese carril hay otro producto o lote. Busca otro hueco';
  end if;

  if s.lpn_id is not null and pallets_que_caben(v_dest.id, s.product_id) <= 0 then
    raise exception 'En % no cabe otro pallet de ese producto', v_dest.code;
  end if;

  perform post_movement(
    'MOVE', s.product_id, s.qty_base, s.location_id, v_dest.id, s.lpn_id, s.lot,
    s.expiry_date, 'TRASLADO'
  );

  return query
  select coalesce(s.lpn_code, 'suelto'), s.sku, s.nombre, s.qty_base, s.location_code,
         v_dest.code;
end;
$f$;

create or replace function complete_putaway(p_task_id uuid, p_location_code text)
returns table(location_code text, era_la_sugerida boolean)
language plpgsql security definer set search_path = public as $f$
declare
  v_task task;
  v_dest location;
begin
  select * into v_task from task where id = p_task_id;

  if not found then
    raise exception 'La tarea no existe';
  end if;
  if v_task.assigned_to is distinct from auth.uid() then
    raise exception 'Esa tarea no es tuya';
  end if;
  if v_task.status <> 'IN_PROGRESS' then
    raise exception 'Primero escanea el pallet';
  end if;

  select * into v_dest from location where code = upper(trim(p_location_code));

  if not found then
    raise exception 'No existe la posición %', p_location_code;
  end if;
  if v_dest.retired_at is not null or v_dest.status <> 'available' then
    raise exception 'La posición % no está disponible', v_dest.code;
  end if;

  if not es_de_almacenaje(v_dest.id) then
    raise exception
      'En % no se guarda: es de paso y lo que se queda ahí no lo cuenta nadie. Llévalo a un hueco del almacén',
      v_dest.code;
  end if;
  if es_de_calidad(v_dest.id) then
    raise exception
      'Ahí va el producto retenido, y eso lo manda el jefe de bodega. Llévalo a un hueco del almacén';
  end if;
  if not exists (
    select 1 from location_usage u
    where u.code = v_dest.usage_code and u.holds_product and u.is_active
  ) then
    raise exception 'En % no va producto', v_dest.code;
  end if;

  if v_dest.reserved_by_task_id is not null and v_dest.reserved_by_task_id <> p_task_id then
    raise exception 'La posición % está apartada para otra tarea', v_dest.code;
  end if;

  if (select bool_or(segrega_no_alimento) from site)
     and v_dest.grupo is not null
     and v_dest.grupo <> grupo_del_producto(v_task.product_id)
  then
    if v_dest.grupo = 'NO_ALIMENTO' then
      raise exception 'Ahí sólo va lo que no es alimento. Busca otro hueco';
    end if;
    raise exception 'Eso no es alimento y ahí sí. Llévalo a su zona';
  end if;

  if exists (
    select 1 from stock s join location l on l.id = s.location_id
    where l.carril = v_dest.carril and s.qty_base > 0
      and (s.product_id <> v_task.product_id or s.lot is distinct from v_task.lot)
  ) then
    if v_dest.kind in ('rack_single', 'rack_double_deep') then
      raise exception
        'El frente y el fondo de esa bahía van juntos, y ahí hay otro producto o lote. Busca otro hueco';
    end if;
    raise exception 'En ese carril hay otro producto o lote. Busca otro hueco';
  end if;

  perform post_movement(
    'PUTAWAY', v_task.product_id, v_task.qty_base, v_task.from_location_id, v_dest.id,
    v_task.lpn_id, v_task.lot, v_task.expiry_date, null, null, v_task.packaging_level_id,
    p_task_id, null, 'putaway-' || p_task_id::text
  );

  update task
  set status = 'DONE', completed_at = now(), to_location_id = v_dest.id
  where id = p_task_id;

  update location set reserved_by_task_id = null, reserved_until = null
  where reserved_by_task_id = p_task_id;

  return query select v_dest.code, v_dest.id = v_task.to_location_id;
end;
$f$;

/**
 * Y marcar un rango como calidad no retiene producto por la espalda.
 *
 * `reasignar_area` nunca mira si la posición tiene algo encima, y hasta hoy no importaba:
 * mover una posición de almacén a picking no cambia lo que hay ahí. Con calidad sí importa, y
 * mucho: de las 5,077 posiciones de almacén, 3,842 tienen producto. Marcar un rango ocupado
 * dejaría ese producto retenido sin que nadie lo decidiera y sin una línea de por qué —fuera
 * del reparto, fuera del surtido—, y desmarcarlo lo soltaría igual de callado.
 *
 * Así que las posiciones con producto no entran ni salen de calidad: primero se vacían, o se
 * usa la pantalla de Calidad, que es la que lleva el motivo y la nota.
 */
create or replace function reasignar_area(p_location_ids uuid[], p_area_code text)
returns integer language plpgsql security definer set search_path = public as $f$
declare
  v_area area;
  v_almacen area;
  v_caras uuid[];
  v_reservas uuid[];
  v_ocupadas text;
  v_n integer;
begin
  if not has_role('supervisor', 'admin') then
    raise exception 'Solo el jefe de bodega cambia las áreas';
  end if;

  select * into v_area from area where code = p_area_code and is_active;
  if not found then
    raise exception 'El área % no existe', p_area_code;
  end if;

  if p_area_code = 'CALIDAD' or exists (
    select 1
    from location_area la
    join area a on a.id = la.area_id
    where la.location_id = any(p_location_ids) and la.valid_to is null and a.code = 'CALIDAD'
  ) then
    select string_agg(distinct l.code, ', ' order by l.code) into v_ocupadas
    from location l
    join stock st on st.location_id = l.id and st.qty_base > 0
    where l.id = any(p_location_ids);

    if v_ocupadas is not null then
      raise exception
        'Estas posiciones tienen producto encima y no se pueden marcar ni desmarcar como calidad: %. Retener y soltar producto se hace desde la pantalla de Calidad',
        v_ocupadas;
    end if;
  end if;

  v_caras := p_location_ids;
  v_reservas := '{}';

  if p_area_code = 'PICKING' then
    select coalesce(array_agg(l.id) filter (where l.cara), '{}'),
           coalesce(array_agg(l.id) filter (where not l.cara), '{}')
      into v_caras, v_reservas
    from (
      select
        l.id,
        case
          when l.kind in ('rack_single', 'rack_double_deep')
            then coalesce(l.depth_index, 1) = 1
          when z.kind = 'floor'
            then l.dist_despacho_m is null
              or l.dist_despacho_m = (
                select min(o.dist_despacho_m)
                from location o
                where o.carril = l.carril and o.retired_at is null
              )
          else true
        end as cara
      from location l
      join lane la on la.id = l.lane_id
      join zone z on z.id = la.zone_id
      where l.id = any(p_location_ids)
    ) l;

    if array_length(v_reservas, 1) > 0 then
      select * into v_almacen from area where code = 'ALMACEN' and is_active;
      if not found then
        raise exception 'No hay área de almacén activa donde dejar la reserva del carril';
      end if;
    end if;
  end if;

  update location_area set valid_to = clock_timestamp()
  where location_id = any(v_caras) and valid_to is null and area_id <> v_area.id;

  insert into location_area (location_id, area_id, valid_from)
  select l.id, v_area.id, clock_timestamp()
  from location l
  where l.id = any(v_caras)
    and not exists (
      select 1 from location_area x where x.location_id = l.id and x.valid_to is null
    );

  get diagnostics v_n = row_count;

  if array_length(v_reservas, 1) > 0 then
    update location_area set valid_to = clock_timestamp()
    where location_id = any(v_reservas) and valid_to is null and area_id <> v_almacen.id;

    insert into location_area (location_id, area_id, valid_from)
    select l.id, v_almacen.id, clock_timestamp()
    from location l
    where l.id = any(v_reservas)
      and not exists (
        select 1 from location_area x where x.location_id = l.id and x.valid_to is null
      );
  end if;

  return v_n;
end;
$f$;

grant select on motivo_de_desguace, en_calidad to authenticated;
grant execute on function hueco_de_calidad, calidad_tiene_posiciones, es_de_calidad,
  mandar_a_calidad, mandar_al_desguace, devolver_de_calidad to authenticated;
grant execute on function destino_valido(text), reordenar(text, text, text),
  complete_putaway(uuid, text), reasignar_area(uuid[], text) to authenticated;
