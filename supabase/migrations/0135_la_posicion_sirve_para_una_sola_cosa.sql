/**
 * Una posición sirve para una sola cosa, y las áreas virtuales dicen lo que de verdad tienen.
 *
 * La pantalla de Áreas ofrecía dos cambios sobre el mismo rango —«mover a un área» y «escoger
 * un uso»— como si fueran independientes, y no lo son: **el uso manda sobre el área**. Poner
 * el uso en «pallets vacíos», «corrugado» o «ramplas» deja `location_usage.holds_product` en
 * falso, y eso saca la posición de las catorce consultas que lo exigen —el motor de huecos, el
 * reparto, los conteos y `hueco_de_calidad`—. O sea que una posición del área Calidad con uso
 * «pallets vacíos» **es invisible para Calidad**, y la pantalla dejaba hacer justo eso en dos
 * gestos seguidos sin una palabra.
 *
 * Y había un segundo cepo del mismo tipo: **el área `RETORNABLES` no la lee nadie**. Medido el
 * 01/12/2026 sobre las migraciones: el SQL nombra `ALMACEN` 34 veces, `PICKING` 29 y `CALIDAD`
 * 8, y las otras tres ninguna. Mover posiciones al área Retornables no las hacía retornables
 * —la pantalla de Retornables mira `not holds_product`, no el área—: sólo las sacaba de
 * almacén. Dos controles que suenan igual y hacen cosas distintas.
 *
 * Así que las dos preguntas se vuelven una sola, que es como se habla de una posición: **para
 * qué sirve**. Las respuestas son excluyentes y cada una escribe las dos columnas de golpe,
 * así que la combinación imposible deja de poder escribirse. No se inventa una tabla nueva con
 * la lista: sale de los dos catálogos que ya existen, cruzados por la regla que siempre estuvo
 * implícita —lo que guarda producto va en un área de producto, y lo que no, en la de
 * retornables—, así que un uso o un área que se añada mañana aparece solo.
 *
 * Medido antes de tocar nada: **las 5,605 posiciones tienen uso `PRODUCTO`**. El control de
 * uso no se usó nunca desde que existe (0032), y por eso la pantalla de Retornables está
 * vacía. Esta migración no mueve ninguna posición: sólo cambia por dónde se declaran.
 *
 * Lo tercero es la lista de «cómo está hoy». Decía «0 posiciones» de cuatro áreas y el cero
 * significaba dos cosas distintas: en Calidad y Retornables, que todavía no se ha marcado
 * ninguna —un pendiente—; en Desguace y Contenedores, que **no tienen posiciones y nunca van a
 * tenerlas**, porque son virtuales. De esas dos, la única que puede contar algo de verdad es el
 * desguace, que no guarda: por ahí **sale** producto del inventario. Eso sí se cuenta, y es lo
 * que `area_occupancy` pasa a decir.
 */

-- ---------------------------------------------------------------------------
-- 1. Lo que un área virtual sí puede contar
-- ---------------------------------------------------------------------------

/**
 * `area_occupancy` gana tres columnas **al final**, para no romper a los cinco que la leen hoy
 * por nombre: la pantalla de Áreas, la de Calidad, la de Conteos, el tablero y los scripts de
 * comprobación.
 *
 * `es_terminal` dice que el área no guarda nada: es la salida del inventario. Para ésa,
 * `sacado` y `unidades_fuera` cuentan lo que se ha ido por sus motivos —los seis `Z01` de
 * `motivo_de_desguace`, que son los que `mandar_al_desguace` exige—. Para las demás son nulos,
 * y nulo quiere decir «esta área no se mide así», que no es lo mismo que cero.
 */
create or replace view area_occupancy as
  select
    a.code,
    a.name,
    tp.is_virtual,
    count(l.id)::integer as total,
    count(l.id) filter (
      where exists (select 1 from stock s where s.location_id = l.id and s.qty_base > 0)
    )::integer as ocupadas,
    tp.is_terminal as es_terminal,
    case when tp.is_terminal then (
      select count(*)::integer from stock_movement m
      where m.reason_code in (select code from motivo_de_desguace)
    ) end as sacado,
    case when tp.is_terminal then (
      select coalesce(sum(m.qty_base), 0) from stock_movement m
      where m.reason_code in (select code from motivo_de_desguace)
    ) end as unidades_fuera
  from area a
  join area_type tp on tp.code = a.type_code
  left join location_area lar on lar.area_id = a.id and lar.valid_to is null
  left join location l on l.id = lar.location_id and l.retired_at is null
  where a.is_active
  group by a.code, a.name, tp.is_virtual, tp.is_terminal;

grant select on area_occupancy to authenticated;

comment on view area_occupancy is
  'Cómo está cada área activa. Para las reales, cuántas posiciones tiene y cuántas con '
  'producto. Para una virtual no hay posiciones que contar: el total es 0 y no significa '
  'vacío. Si además es terminal —el desguace— lo que se cuenta es lo que ha salido por ahí.';

-- ---------------------------------------------------------------------------
-- 2. Para qué puede servir una posición: una lista, no dos
-- ---------------------------------------------------------------------------

/**
 * Las respuestas posibles a «para qué sirve esta posición», sacadas de los catálogos que ya
 * existen en vez de escritas a mano.
 *
 * La regla que siempre estuvo implícita y aquí se dice en voz alta: una posición **guarda
 * producto** y entonces pertenece a un área de producto —almacén, picking, calidad—, **o no lo
 * guarda** y entonces es de retornables, y lo que la distingue es el uso. No hay una tercera
 * posibilidad, y las dos columnas nunca más se escriben por separado.
 *
 * Las áreas virtuales no salen: no tienen posiciones que declarar. El área de retornables
 * tampoco sale por sí misma, porque sin un uso que no guarde producto no significa nada; sale
 * una vez por cada uno de esos usos.
 */
create or replace view destino_de_posicion as
  select
    a.code as code,
    a.name as name,
    tp.name as detalle,
    a.code as area_code,
    'PRODUCTO'::text as usage_code,
    true as guarda_producto,
    tp.sort_order::integer as sort_order
  from area a
  join area_type tp on tp.code = a.type_code
  where a.is_active and not tp.is_virtual and tp.code <> 'RETORNABLES'
  union all
  select
    u.code,
    u.name,
    'No guarda producto: el motor de ubicación no la ve y se cuenta en Retornables',
    a.code,
    u.code,
    false,
    (100 + u.sort_order)::integer
  from location_usage u
  cross join area a
  join area_type tp on tp.code = a.type_code
  where not u.holds_product and u.is_active and a.is_active and tp.code = 'RETORNABLES';

grant select on destino_de_posicion to authenticated;

comment on view destino_de_posicion is
  'Para qué puede servir una posición, en una sola lista de respuestas excluyentes. Cada una '
  'dice el área y el uso que van juntos, porque por separado se contradicen.';

-- ---------------------------------------------------------------------------
-- 3. Por dónde se puede cortar la bodega
-- ---------------------------------------------------------------------------

/**
 * Las formas de escoger un rango que no son el código, con cuántas posiciones agarra cada una.
 *
 * La pantalla las tenía escritas a mano: las cinco clases de zona en un diccionario de
 * TypeScript y los siete niveles en una lista literal. Dos listas que la base ya sabe y que
 * envejecen calladas —el día que se añada una zona, el desplegable no se entera—. Y peor: de
 * las diecisiete opciones que ofrecía, **cuatro tenían cero posiciones** (las zonas `CUAR` y
 * `DEVOL` y sus dos clases), así que escogerlas siempre contestaba «Ninguna posición cumple
 * eso». Con el conteo aquí, la pantalla sólo ofrece cortes que agarran algo y puede decir
 * cuánto antes de que nadie toque nada.
 *
 * `valor` es lo que `posiciones_donde` entiende: la clase y el código de zona van los dos por
 * `p_zona`, que ya admitía las dos cosas desde la 0054, y el nivel por `p_nivel`.
 */
create or replace view criterio_de_rango as
  with posiciones as (
    select l.level, z.code as zone_code, z.name as zone_name, z.kind
    from location l
    join lane la on la.id = l.lane_id
    join zone z on z.id = la.zone_id
    where l.retired_at is null
  )
  select
    'clase'::text as tipo,
    p.kind::text as valor,
    case p.kind
      when 'floor' then 'Todo el piso'
      when 'rack' then 'Todos los racks'
      when 'staging' then 'Los andenes'
      when 'quarantine' then 'Toda la cuarentena'
      when 'returns' then 'Todas las devoluciones'
      else p.kind::text
    end as nombre,
    count(*)::integer as posiciones,
    10 as orden
  from posiciones p
  group by p.kind
  union all
  select 'zona', p.zone_code, p.zone_code || ' · ' || p.zone_name, count(*)::integer, 20
  from posiciones p
  group by p.zone_code, p.zone_name
  union all
  select
    'nivel',
    p.level::text,
    case when p.level = 0 then 'Piso' else 'Nivel ' || p.level end,
    count(*)::integer,
    30
  from posiciones p
  group by p.level;

grant select on criterio_de_rango to authenticated;

comment on view criterio_de_rango is
  'Por dónde se puede cortar la bodega aparte del código —la clase de zona, la zona y el '
  'nivel— y cuántas posiciones agarra cada corte. Un corte que no agarra nada no sale.';

-- ---------------------------------------------------------------------------
-- 4. Declarar un rango: un solo enunciado
-- ---------------------------------------------------------------------------

/** Para qué sirve hoy cada posición de un conjunto, en un renglón por posición. */
create or replace function estado_de(p_location_ids uuid[]) returns text[]
language sql stable security definer set search_path = public as $f$
  select coalesce(array_agg(l.id::text || ' ' || l.usage_code || ' ' || coalesce(a.code, '')), '{}')
  from location l
  left join location_area lar on lar.location_id = l.id and lar.valid_to is null
  left join area a on a.id = lar.area_id
  where l.id = any(p_location_ids);
$f$;

/**
 * Declara para qué sirve un rango de posiciones, escribiendo el área y el uso a la vez.
 *
 * No reescribe `reasignar_area` ni `reasignar_uso`: las llama. Las dos guardas que ya tenían
 * siguen donde estaban —calidad no se marca ni se desmarca con producto encima, y el uso no se
 * cambia sobre una posición ocupada o apartada—, y aquí sólo se añaden las dos que no podían
 * existir mientras los dos cambios fueran independientes:
 *
 * - **El andén no se declara.** Las 24 posiciones de andén son las únicas de la bodega sin
 *   área, y es a propósito (0119): si el andén entra en almacén, el motor de huecos empieza a
 *   mandar pallets a la puerta. El rango por zona dejaba escoger «los andenes» y moverlos de un
 *   clic.
 * - **Lo que tiene retornables contados no vuelve a producto** sin vaciarlo primero. Al revés
 *   ya lo impedía `reasignar_uso` mirando el `stock`; esto es el mismo cuidado por el otro
 *   lado, porque los retornables no se llevan en `stock` sino en `returnable_count`.
 *
 * Devuelve lo que cambió y lo que ya estaba así, que no es lo mismo: declarar un rango que ya
 * era picking no es un error, pero tampoco movió nada, y la pantalla tiene que poder decirlo.
 * Se mide comparando el antes con el después, no adivinando: declarar un carril como picking
 * deja de cara **una sola** posición y las demás en almacén, así que lo que se pidió y lo que
 * pasó no tienen por qué coincidir.
 */
create or replace function declarar_posiciones(
  p_destino text,
  p_patron text default null,
  p_zona text default null,
  p_nivel integer default null
) returns table(cambiadas integer, ya_estaban integer)
language plpgsql security definer set search_path = public as $f$
declare
  v_destino destino_de_posicion;
  v_ids uuid[];
  v_antes text[];
  v_andenes text;
  v_retornables text;
  v_cambiadas integer;
  v_total integer;
begin
  if not has_role('supervisor', 'admin') then
    raise exception 'Solo el jefe de bodega declara para qué sirven las posiciones';
  end if;

  select * into v_destino
  from destino_de_posicion
  where code = upper(trim(coalesce(p_destino, '')));

  if not found then
    raise exception 'Escoge para qué van a servir esas posiciones';
  end if;

  v_ids := posiciones_donde(p_patron, p_zona, p_nivel);
  v_total := coalesce(array_length(v_ids, 1), 0);

  select string_agg(distinct l.code, ', ' order by l.code) into v_andenes
  from location l
  join lane la on la.id = l.lane_id
  join zone z on z.id = la.zone_id
  where l.id = any(v_ids) and z.kind = 'staging';

  if v_andenes is not null then
    raise exception
      'El andén es de paso y no se declara: %. Quita los andenes del rango y vuelve a intentarlo',
      v_andenes;
  end if;

  if v_destino.guarda_producto then
    select string_agg(distinct l.code, ', ' order by l.code) into v_retornables
    from location l
    join returnable_count c on c.location_id = l.id and c.qty > 0
    where l.id = any(v_ids);

    if v_retornables is not null then
      raise exception
        'Ahí hay retornables contados y se perderían de la cuenta: %. Sácalos primero desde Retornables',
        v_retornables;
    end if;
  end if;

  v_antes := estado_de(v_ids);
  perform reasignar_uso(v_ids, v_destino.usage_code);
  perform reasignar_area(v_ids, v_destino.area_code);

  -- Cada renglón lleva dentro su propia posición, así que una que cambió está en el antes y
  -- no en el después, y la resta de los dos conjuntos son exactamente las que se movieron.
  select count(*)::integer into v_cambiadas
  from (select unnest(v_antes) except all select unnest(estado_de(v_ids))) d;

  return query select v_cambiadas, v_total - v_cambiadas;
end;
$f$;

grant execute on function declarar_posiciones(text, text, text, integer) to authenticated;

comment on function declarar_posiciones(text, text, text, integer) is
  'Declara para qué sirve un rango de posiciones: escribe el área y el uso juntos, que es la '
  'única forma en que no se contradicen. Sustituye a llamar reasignar_area_donde y '
  'reasignar_uso_donde por separado desde la pantalla.';
