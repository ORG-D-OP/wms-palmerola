-- El chequeador no podia corregir una linea que bajo en sueltas.
--
-- Visto a clic en el camion 3946128: surti 20 sueltas de DeLaGranja TetraTop (la caja trae 24),
-- las cheque, y al corregir la cantidad la pantalla preguntaba «¿Cuántas cajas subieron?» con
-- un campo de enteros. Las dos respuestas posibles eran mentira: 1 dice que subieron 24 y 0
-- dice que no subio nada. Si el chequeador conto 18, no tenia como decirlo.
--
-- `corregir_chequeo` recibe cajas y multiplica por las unidades de la caja, asi que en sueltas
-- no se puede expresar sin decimales que no cuadran: 5/24 por 24 no es 5. La cuenta tiene que
-- llegar ya hecha, en unidades, que es como vive el saldo.
--
-- La de cajas se queda como esta y pasa por la nueva: no se le cambia la firma a nadie.

create or replace function corregir_chequeo_en_unidades(
  p_order_line_id uuid,
  p_unidades numeric
)
returns numeric
language plpgsql security definer set search_path = public as $f$
declare
  v_linea order_line;
  v_estado order_status;
  v_por_caja numeric;
  v_surtido numeric;
begin
  if not has_role('chequeador', 'supervisor', 'admin') then
    raise exception 'La cantidad del chequeo la corrige el chequeador';
  end if;

  if p_unidades is null or p_unidades < 0 then
    raise exception 'Esa cantidad no se puede: escribe cuánto subió';
  end if;

  -- En unidades enteras, que media bolsa no existe. Es la misma regla que el resto del sistema.
  if p_unidades <> trunc(p_unidades) then
    raise exception 'Las unidades van enteras: no hay media unidad';
  end if;

  select * into v_linea from order_line where id = p_order_line_id for update;
  if not found then
    raise exception 'Esa línea del camión no existe';
  end if;

  select status into v_estado from sales_order where id = v_linea.order_id;
  if v_estado = 'SHIPPED' then
    raise exception 'Ese camión ya salió: la cantidad ya no se puede cambiar';
  end if;

  select coalesce(pl.qty_base_units, 1) into v_por_caja
  from packaging_level pl
  where pl.product_id = v_linea.product_id and pl.code = 'CASE';

  v_por_caja := coalesce(v_por_caja, 1);
  v_surtido := surtido_de_linea(p_order_line_id);

  if p_unidades > v_surtido then
    raise exception 'De % sólo bajaron % al andén: no se puede cargar más de lo que hay',
      (select p.name from product p where p.id = v_linea.product_id),
      texto_cajas(v_surtido, v_por_caja);
  end if;

  update order_line
  set checked_qty_base = p_unidades,
      checked_at = coalesce(checked_at, now()),
      checked_by = coalesce(checked_by, auth.uid())
  where id = p_order_line_id;

  return p_unidades;
end;
$f$;

grant execute on function corregir_chequeo_en_unidades to authenticated;

/**
 * La de cajas sigue valiendo, y ahora es una sola cuenta en un solo sitio.
 *
 * Nada la llama desde la pantalla, pero estaba concedida a `authenticated` y borrarla sin
 * avisar rompe a quien la tenga abierta en el navegador en ese momento.
 */
create or replace function corregir_chequeo(p_order_line_id uuid, p_cajas numeric)
returns numeric
language plpgsql security definer set search_path = public as $f$
declare
  v_por_caja numeric;
begin
  if p_cajas is null or p_cajas < 0 then
    raise exception 'Esa cantidad no se puede: escribe cuántas cajas subieron';
  end if;

  select coalesce(pl.qty_base_units, 1) into v_por_caja
  from packaging_level pl
  join order_line ol on ol.id = p_order_line_id
  where pl.product_id = ol.product_id and pl.code = 'CASE';

  return corregir_chequeo_en_unidades(p_order_line_id, p_cajas * coalesce(v_por_caja, 1));
end;
$f$;

grant execute on function corregir_chequeo to authenticated;
