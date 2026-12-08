/**
 * La devolución se cuenta en cajas y sueltas, y el vencimiento no es opcional.
 *
 * Había un solo campo, «cuántas cajas», con decimales permitidos. Así que media caja se
 * metía como 2.5, que no es como se cuenta en una bodega y no es como cuenta el resto de este
 * sistema: al surtir se dicen cajas y sueltas por separado desde la 0083, y `texto_cajas` lo
 * imprime así en todas las pantallas. Devoluciones era la única que se había salido.
 *
 * Importa más de lo que parece: lo que vuelve de ruta vuelve roto por la mitad —seis cajas y
 * nueve bolsas sueltas— y el que lo recibe tenía que dividir de cabeza para teclear 6.375.
 *
 * **Y el vencimiento se exige siempre.** Antes sólo lo pedía si el producto estaba marcado
 * como FEFO. Hoy los 704 productos del maestro lo están, así que esto no cambia nada ahora
 * mismo; lo que hace es que un producto nuevo que entre sin la marca no deje pasar
 * devoluciones sin fecha. El lote sigue siendo opcional: no siempre se lee en el andén.
 *
 * El aviso de los días que lleva algo en la jaula sale de aquí: el umbral vive en `site`, al
 * lado de `expiry_warning_days`, para que el jefe de bodega lo cambie sin que nadie toque
 * código.
 */

alter table site add column if not exists dias_en_jaula_avisa smallint not null default 3;
alter table site drop constraint if exists site_dias_en_jaula_avisa_check;
alter table site add constraint site_dias_en_jaula_avisa_check
  check (dias_en_jaula_avisa between 1 and 60);

comment on column site.dias_en_jaula_avisa is
  'A los cuántos días se avisa de algo que sigue en la jaula. Lo que vuelve de ruta se '
  'degrada esperando, así que la pantalla lo canta en vez de dejarlo envejecer en la lista.';

-- La vista dice si ya lleva mucho, para que la pantalla no tenga que saber el umbral.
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
    >= (select min(dias_en_jaula_avisa) from site) as lleva_mucho
from devolucion d
join product p on p.id = d.product_id
join motivo_de_devolucion m on m.code = d.motivo
join location l on l.id = d.location_id
left join packaging_level pl on pl.id = d.packaging_level_id
left join profile quien on quien.id = d.registrada_por
where d.resuelta_at is null;

comment on view en_la_jaula is
  'Lo que está en la jaula esperando que alguien lo mire, con los días que lleva y si ya son '
  'demasiados según `site.dias_en_jaula_avisa`.';

-- La firma cambia, así que se tira la vieja: con las dos puestas, una llamada por nombre de
-- argumento se queda sin saber a cuál va.
drop function if exists registrar_devolucion(text, numeric, text, text, date, text);

create or replace function registrar_devolucion(
  p_codigo text,
  p_cajas numeric,
  p_sueltas numeric,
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
  v_cajas numeric := coalesce(p_cajas, 0);
  v_sueltas numeric := coalesce(p_sueltas, 0);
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

  -- Cajas y sueltas, las dos enteras: media caja son unidades sueltas, y media bolsa no
  -- existe. Cualquiera de las dos puede ir en cero, pero no las dos.
  if v_cajas < 0 or v_sueltas < 0 then
    raise exception 'Las cajas y las sueltas no pueden ser negativas';
  end if;
  if v_cajas <> trunc(v_cajas) or v_sueltas <> trunc(v_sueltas) then
    raise exception 'Las cajas y las sueltas van en números enteros: media caja son sueltas';
  end if;
  if v_cajas + v_sueltas <= 0 then
    raise exception 'Di cuántas cajas y cuántas sueltas volvieron';
  end if;

  select pl.qty_base_units into v_por_caja
  from packaging_level pl where pl.id = v_prod.case_id;
  if v_por_caja is null then
    raise exception 'El producto % no tiene caja declarada: no se puede contar', v_prod.sku;
  end if;
  v_qty := v_cajas * v_por_caja + v_sueltas;

  -- El vencimiento siempre: es lo que decide si eso se vuelve a vender, y leerlo es mirar la
  -- caja que ya se tiene en la mano. El lote no, que no siempre está legible.
  if p_vence is null then
    raise exception 'Léele el vencimiento a la caja: sin eso no entra a la jaula';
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

revoke execute on function registrar_devolucion(text, numeric, numeric, text, text, date, text)
  from public;
grant execute on function registrar_devolucion to authenticated;
