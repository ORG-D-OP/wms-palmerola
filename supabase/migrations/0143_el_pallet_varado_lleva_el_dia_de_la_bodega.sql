-- El pallet varado decía que llevaba ahí desde mañana.
--
-- `guardado_sin_hacer.desde` daba el `completed_at` crudo y la pantalla lo pinta partiendo el
-- texto ISO, que viene en UTC: en Honduras, de las seis de la tarde en adelante, eso es el día
-- siguiente. Medido a clic a las 21:30 del 1 de diciembre: «desde 02/12/2026».
--
-- Se borra y se vuelve a crear porque la columna cambia de tipo, y una vista no deja cambiarlo
-- en sitio. Como decía la 0131, nada depende de ella: la lee una pantalla y ninguna otra vista.

drop view if exists guardado_sin_hacer;

create view guardado_sin_hacer as
  select
    t.id as task_id,
    lp.code as matricula,
    p.sku,
    p.name as producto,
    s.lot,
    s.expiry_date,
    l.code as donde,
    s.qty_base,
    t.closed_reason as razon,
    -- El día de la bodega, no el de Greenwich: la pantalla pinta esto tal cual y a partir de
    -- las seis de la tarde salía la fecha de mañana. Visto a clic: un pallet cerrado a las
    -- 21:30 del 1 de diciembre aparecía «desde 02/12/2026».
    (t.completed_at at time zone reloj_de_bodega())::date as desde
  from task t
  join lpn lp on lp.id = t.lpn_id
  -- El saldo manda: un pallet sin saldo ya se movió o se consumió, y entonces no está varado.
  -- Y es una sola fila: `un_lugar_por_pallet` (0022) no deja que un pallet con saldo esté en
  -- dos sitios a la vez.
  join stock s on s.lpn_id = t.lpn_id and s.qty_base > 0
  join location l on l.id = s.location_id
  join product p on p.id = s.product_id
  where t.type = 'PUTAWAY'
    and t.status = 'CANCELLED'
    and not es_de_almacenaje(s.location_id);

grant select on guardado_sin_hacer to authenticated;
