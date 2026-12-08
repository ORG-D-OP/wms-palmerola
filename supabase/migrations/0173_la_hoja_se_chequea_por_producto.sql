/**
 * La hoja se chequea por producto, no por parada.
 *
 * El ZRDT trae una línea por parada del camión, así que el mismo producto sale varias veces:
 * en el despacho 3963698, Taco Barbacoa pedía 3 cajas, luego 2 y luego 1. El surtido ya se
 * junta —`apartar_linea` reutiliza la tarea, y al auxiliar le llega una sola de 6 cajas— y el
 * escaneo del chequeo también, porque `verificar_linea` marca todas las líneas del producto.
 * Lo único que seguía partido era lo que el chequeador tiene delante: tres renglones de 3, 2 y
 * 1. Le suben las 6 cajas de un viaje, mira el primer renglón y da por buenas 3.
 *
 * Agrupar la hoja es de pantalla. Lo que hace falta aquí es poder corregir la cantidad del
 * producto entero, porque la cantidad vive por línea y corregir «6» no es corregir ninguna de
 * las tres.
 *
 * **Cómo se reparte.** Las líneas se van llenando en orden y la última se queda corta: de 6 a
 * 5, la parada de 1 caja se queda en 0. Lo decidió José el 8/12/2026. La bodega no sabe de qué
 * cliente es cada caja —el reparto en paradas es del tabulado y nadie lo lee más abajo— así
 * que cualquier regla es una convención, y ésta es la que se puede explicar en una frase.
 *
 * Cada línea sigue topada por lo suyo: no se le puede dar a una más de lo que bajó al andén
 * para ella, que es la misma regla que ya tenía `corregir_chequeo_en_unidades`. Esa se queda
 * como está: la pantalla ya no la llama, pero está concedida y borrarla rompería a quien tenga
 * la hoja abierta en el navegador en este momento.
 */

create or replace function corregir_chequeo_de_producto(
  p_order_id uuid,
  p_sku text,
  p_unidades numeric
)
returns numeric
language plpgsql security definer set search_path = public as $f$
declare
  v_product uuid;
  v_nombre text;
  v_estado order_status;
  v_por_caja numeric;
  v_surtido numeric;
  v_resto numeric;
  v_toca numeric;
  l record;
begin
  if not has_role('chequeador', 'supervisor', 'admin') then
    raise exception 'La cantidad del chequeo la corrige el chequeador';
  end if;

  if p_unidades is null or p_unidades < 0 then
    raise exception 'Esa cantidad no se puede: escribe cuánto subió';
  end if;

  if p_unidades <> trunc(p_unidades) then
    raise exception 'Las unidades van enteras: no hay media unidad';
  end if;

  select id, name into v_product, v_nombre from product where sku = trim(p_sku);
  if v_product is null then
    raise exception 'No hay ningún producto con el código %', trim(p_sku);
  end if;

  select status into v_estado from sales_order where id = p_order_id;
  if v_estado is null then
    raise exception 'Ese camión no existe';
  end if;
  if v_estado = 'SHIPPED' then
    raise exception 'Ese camión ya salió: la cantidad ya no se puede cambiar';
  end if;

  select coalesce(pl.qty_base_units, 1) into v_por_caja
  from packaging_level pl
  where pl.product_id = v_product and pl.code = 'CASE';
  v_por_caja := coalesce(v_por_caja, 1);

  -- Lo que bajó al andén de este producto, sumando sus paradas.
  select coalesce(sum(surtido_de_linea(ol.id)), 0) into v_surtido
  from order_line ol
  where ol.order_id = p_order_id and ol.product_id = v_product;

  if v_surtido = 0 then
    raise exception 'De % no bajó nada al andén de este camión', v_nombre;
  end if;

  if p_unidades > v_surtido then
    raise exception 'De % sólo bajaron % al andén: no se puede cargar más de lo que hay',
      v_nombre, texto_cajas(v_surtido, v_por_caja);
  end if;

  v_resto := p_unidades;

  for l in
    select ol.id, surtido_de_linea(ol.id) as tope
    from order_line ol
    where ol.order_id = p_order_id and ol.product_id = v_product
    order by ol.line_no
    for update
  loop
    v_toca := least(v_resto, l.tope);
    v_resto := v_resto - v_toca;

    update order_line
    set checked_qty_base = v_toca,
        checked_at = coalesce(checked_at, now()),
        checked_by = coalesce(checked_by, auth.uid())
    where id = l.id;
  end loop;

  return p_unidades;
end;
$f$;

comment on function corregir_chequeo_de_producto(uuid, text, numeric) is
  'Lo que subió de un producto, repartido entre sus paradas: se llenan en orden y la última se '
  'queda corta. Ninguna pasa de lo que bajó al andén para ella.';

revoke execute on function corregir_chequeo_de_producto(uuid, text, numeric) from public;
grant execute on function corregir_chequeo_de_producto to authenticated;
