-- El maestro entra por pantalla
--
-- El maestro de materiales era lo único del sistema que sólo entraba por consola, y eso se
-- notó el 11/12/2026: la bodega del servidor nuevo quedó con sus 5,581 posiciones y **cero
-- productos**, sin forma de meterlos desde la aplicación. La pantalla de *Datos de SAP* sube
-- los pedidos, los despachos, las salidas, el inventario y el pronóstico; el catálogo no.
--
-- Guardar el maestro son seis tablas encadenadas —corrugados, categorías, productos,
-- empaques, códigos de barras y estiba— y antes eso vivía repartido en seis llamadas sueltas
-- desde el guion. Aquí va en **una**, que es lo que lo vuelve todo o nada: un maestro a medio
-- cargar deja productos sin empaque, y un producto sin empaque no se puede ni recibir.
--
-- La traducción de las columnas del Excel no está aquí: está en `lib/maestro.ts`, y la usan
-- la consola y la pantalla. Dos versiones de esa regla se habrían desviado a la primera.
--
-- **Es del administrador**, no del supervisor. El DUN-14 y las cajas por pallet de un
-- producto son los mismos en todas las bodegas, así que cambiarlos desde una se los cambia a
-- las demás; es la misma línea que ya separa al administrador del jefe de almacén (0164).

create or replace function cargar_maestro(p_datos jsonb) returns jsonb
language plpgsql security definer set search_path = public as $f$
declare
  v_productos integer := 0;
  v_empaques integer := 0;
  v_codigos integer := 0;
  v_estibas integer := 0;
  v_nuevos integer := 0;
begin
  -- Sin sesión es la consola con la llave de servicio, igual que las cargas de SAP (0091).
  -- Con sesión, sólo el administrador.
  if auth.uid() is not null and not has_role('admin') then
    raise exception 'El maestro de productos lo carga un administrador';
  end if;

  if p_datos->'productos' is null or jsonb_array_length(p_datos->'productos') = 0 then
    raise exception 'El archivo no trae ni un material';
  end if;

  -- Corrugados ---------------------------------------------------------------------------
  insert into box_type (code, name, is_returnable)
  select c.code, c.name, c.is_returnable
  from jsonb_to_recordset(coalesce(p_datos->'corrugados', '[]'::jsonb))
    as c(code text, name text, is_returnable boolean)
  on conflict (code) do update
    set name = excluded.name, is_returnable = excluded.is_returnable;

  -- Categorías: el sector es el padre y el grupo externo el hijo, así que van en dos pasos.
  insert into product_category (code, name)
  select c.code, c.name
  from jsonb_to_recordset(coalesce(p_datos->'categorias', '[]'::jsonb))
    as c(code text, name text, parent_code text)
  where c.parent_code is null
  on conflict (code) do update set name = excluded.name;

  insert into product_category (code, name, parent_id)
  select c.code, c.name, padre.id
  from jsonb_to_recordset(coalesce(p_datos->'categorias', '[]'::jsonb))
    as c(code text, name text, parent_code text)
  left join product_category padre on padre.code = c.parent_code
  where c.parent_code is not null
  on conflict (code) do update set name = excluded.name, parent_id = excluded.parent_id;

  -- Productos ----------------------------------------------------------------------------
  with filas as (
    select * from jsonb_to_recordset(p_datos->'productos') as p(
      sku text, base_code text, variant text, name text, sector text, units_label text,
      categoria_code text, contamination_class text, shelf_life_days integer, type_code text,
      packaging_form_code text, external_barcode_hint text, box_type_code text,
      unidades numeric, largo_mm integer, ancho_mm integer, alto_mm integer, peso_g integer,
      dun text, cajas_pallet integer, peso_total_kg numeric
    )
  ),
  guardados as (
    insert into product (
      sku, base_code, variant, name, sector, units_label, category_id, base_uom, status,
      contamination_class, requires_fefo, shelf_life_days, type_code, packaging_form_code,
      external_source, external_barcode_hint
    )
    select
      f.sku, f.base_code, f.variant, f.name, f.sector, f.units_label, cat.id, 'ST', 'active',
      f.contamination_class::contamination_class, true, f.shelf_life_days, f.type_code,
      f.packaging_form_code, 'Maestro de materiales WMS', f.external_barcode_hint
    from filas f
    left join product_category cat on cat.code = f.categoria_code
    on conflict (sku) do update set
      base_code = excluded.base_code,
      variant = excluded.variant,
      name = excluded.name,
      sector = excluded.sector,
      units_label = excluded.units_label,
      category_id = excluded.category_id,
      status = excluded.status,
      contamination_class = excluded.contamination_class,
      shelf_life_days = excluded.shelf_life_days,
      type_code = excluded.type_code,
      packaging_form_code = excluded.packaging_form_code,
      external_source = excluded.external_source,
      external_barcode_hint = excluded.external_barcode_hint
    returning 1
  )
  select count(*) into v_productos from guardados;

  -- Empaques: la unidad suelta y la caja, que es la que trae medidas y peso. --------------
  with filas as (
    select * from jsonb_to_recordset(p_datos->'productos') as p(
      sku text, box_type_code text, unidades numeric,
      largo_mm integer, ancho_mm integer, alto_mm integer, peso_g integer
    )
  ),
  guardados as (
    insert into packaging_level (
      product_id, code, qty_base_units, box_type_code, length_mm, width_mm, height_mm,
      gross_weight_g, is_pick_unit, is_receipt_unit, is_sellable
    )
    select p.id, n.code::packaging_code, n.qty, n.caja, n.largo, n.ancho, n.alto, n.peso,
           n.pick, n.recibo, true
    from filas f
    join product p on p.sku = f.sku
    cross join lateral (
      values
        ('UNIT', 1::numeric, null::text, null::integer, null::integer, null::integer,
         null::integer, true, false),
        ('CASE', f.unidades, f.box_type_code, f.largo_mm, f.ancho_mm, f.alto_mm, f.peso_g,
         false, true)
    ) as n(code, qty, caja, largo, ancho, alto, peso, pick, recibo)
    on conflict (product_id, code) do update set
      qty_base_units = excluded.qty_base_units,
      box_type_code = excluded.box_type_code,
      length_mm = excluded.length_mm,
      width_mm = excluded.width_mm,
      height_mm = excluded.height_mm,
      gross_weight_g = excluded.gross_weight_g,
      is_pick_unit = excluded.is_pick_unit,
      is_receipt_unit = excluded.is_receipt_unit
    returning 1
  )
  select count(*) into v_empaques from guardados;

  -- Códigos de barras: el DUN-14 es de la caja, no del producto. -------------------------
  with filas as (
    select * from jsonb_to_recordset(p_datos->'productos') as p(sku text, dun text)
  ),
  guardados as (
    insert into barcode (packaging_level_id, code, symbology, is_primary)
    select pl.id, f.dun, 'GTIN14', true
    from filas f
    join product p on p.sku = f.sku
    join packaging_level pl on pl.product_id = p.id and pl.code = 'CASE'
    where f.dun is not null
    on conflict (packaging_level_id, code) do update set
      symbology = excluded.symbology, is_primary = excluded.is_primary
    returning 1
  )
  select count(*) into v_codigos from guardados;

  -- Estiba -------------------------------------------------------------------------------
  with filas as (
    select * from jsonb_to_recordset(p_datos->'productos')
      as p(sku text, cajas_pallet integer, peso_total_kg numeric)
  ),
  guardados as (
    insert into pallet_config (
      product_id, pallet_type_code, cases_per_pallet, total_weight_kg, is_default
    )
    select p.id, 'STD', f.cajas_pallet, f.peso_total_kg, true
    from filas f
    join product p on p.sku = f.sku
    where f.cajas_pallet is not null
    on conflict (product_id, pallet_type_code) do update set
      cases_per_pallet = excluded.cases_per_pallet,
      total_weight_kg = excluded.total_weight_kg,
      is_default = excluded.is_default
    returning 1
  )
  select count(*) into v_estibas from guardados;

  -- Los que SAP todavía no tiene ----------------------------------------------------------
  -- La segunda hoja lista códigos que la empresa ya usa y el maestro no trae. Entran con el
  -- nombre y nada más, porque el día que llegue el camión el producto tiene que existir para
  -- poder recibirlo. Sin código y sin estiba: eso se completa en Productos, escaneando.
  if jsonb_array_length(coalesce(p_datos->'porVenir', '[]'::jsonb)) > 0 then
    with filas as (
      select * from jsonb_to_recordset(p_datos->'porVenir') as p(
        sku text, base_code text, variant text, name text, units_label text, unidades numeric
      )
    ),
    guardados as (
      insert into product (
        sku, base_code, variant, name, units_label, base_uom, status, requires_fefo,
        external_source
      )
      select
        f.sku, f.base_code, f.variant, f.name, f.units_label, 'ST', 'active', true,
        'Maestro de materiales WMS (Hoja2)'
      from filas f
      on conflict (sku) do update set
        base_code = excluded.base_code,
        variant = excluded.variant,
        name = excluded.name,
        units_label = excluded.units_label,
        external_source = excluded.external_source
      returning 1
    )
    select count(*) into v_nuevos from guardados;

    insert into packaging_level (
      product_id, code, qty_base_units, is_pick_unit, is_receipt_unit, is_sellable
    )
    select p.id, n.code::packaging_code, n.qty, n.pick, n.recibo, true
    from jsonb_to_recordset(p_datos->'porVenir') as f(sku text, unidades numeric)
    join product p on p.sku = f.sku
    cross join lateral (
      values ('UNIT', 1::numeric, true, false), ('CASE', f.unidades, false, true)
    ) as n(code, qty, pick, recibo)
    on conflict (product_id, code) do update set qty_base_units = excluded.qty_base_units;
  end if;

  return jsonb_build_object(
    'productos', v_productos,
    'empaques', v_empaques,
    'codigos', v_codigos,
    'estibas', v_estibas,
    'porVenir', v_nuevos
  );
end;
$f$;

comment on function cargar_maestro(jsonb) is
  'Guarda el maestro de materiales entero, en una sola transacción: corrugados, categorías, '
  'productos, empaques, códigos de barras y estiba. La traducción del Excel vive en '
  'lib/maestro.ts, que usan la consola y la pantalla. Sólo el administrador.';

grant execute on function cargar_maestro to authenticated;

-- El registro de cargas tiene que poder anotarlo, o la subida se guarda y el rastro no.
alter table carga_sap drop constraint if exists carga_sap_kind_check;
alter table carga_sap add constraint carga_sap_kind_check check (
  kind in ('INGRESO', 'DESPACHO', 'INVENTARIO', 'PRONOSTICO', 'SALIDAS', 'TRAZA', 'MAESTRO')
);
