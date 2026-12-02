-- Cuántas bahías van entre poste y poste
--
-- La cara del rack se dibujaba como una fila de cuadros sueltos, y eso no es lo que ve quien
-- llega al pasillo: lo que ve son parejas de pallets entre poste y poste. Sin saber cada
-- cuántas bahías hay un poste no se puede dibujar, y el número no estaba en ninguna parte:
-- ni en `location`, ni en `zone_spec`, ni en el plano metido en la base.
--
-- Va en `zone_spec` porque es una medida de la estantería de esa zona, igual que `bays`,
-- `levels` y `lane_depth`, y porque mañana una zona puede traer bastidores de tres. Dos es
-- lo que enseña el plano de secciones del consultor, y es también lo normal en un bastidor
-- de 2.70 m con pallets de 1.19 m.

alter table zone_spec
  add column if not exists bays_per_frame smallint not null default 2;

alter table zone_spec drop constraint if exists zone_spec_bays_per_frame_ck;
alter table zone_spec add constraint zone_spec_bays_per_frame_ck
  check (bays_per_frame between 1 and 10);

comment on column zone_spec.bays_per_frame is
  'Bahías entre poste y poste. Es lo que agrupa los huecos cuando se dibuja la cara del '
  'rack: quien está en el pasillo ve parejas, no una fila de cuadros iguales.';

-- La cara del rack lo necesita en la misma consulta con la que ya se trae todo lo demás.
-- Es una columna más, al final, y por eso vale `create or replace`.
create or replace view rack_elevacion as
  select
    z.code as zone_code,
    la.code as lane_code,
    (regexp_match(l.code, '-B(\d+)-'))[1]::integer as bahia,
    coalesce(l.level, 0) as nivel,
    l.depth_index as fondo,
    l.code,
    l.status,
    l.usage_code,
    l.reserved_by_task_id is not null as apartada,
    s.product_id,
    p.sku,
    p.name,
    s.lot,
    s.expiry_date,
    s.qty_base,
    lp.code as lpn_code,
    coalesce(zs.bays_per_frame, 2) as bastidor
  from location l
  join lane la on la.id = l.lane_id
  join zone z on z.id = la.zone_id
  left join zone_spec zs on zs.zone_id = z.id
  left join stock s on s.location_id = l.id and s.qty_base > 0
  left join product p on p.id = s.product_id
  left join lpn lp on lp.id = s.lpn_id
  where z.kind = 'rack' and l.retired_at is null;
