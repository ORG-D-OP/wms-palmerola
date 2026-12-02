-- El jefe no veía las tareas tomadas y sin empezar.
--
-- `devolver_tarea` las acepta desde la 0133 —`('ASSIGNED', 'IN_PROGRESS')`—, pero
-- `trabajo_empezado`, que es por donde el jefe llega a ellas, se quedó en la 0121 mirando
-- sólo `IN_PROGRESS`. Así que la tarea que alguien tomó y no empezó no salía en ninguna
-- pantalla: ni en la del jefe, que no la veía, ni en la cola, porque ya tiene dueño.
--
-- Y es justo el caso que más pasa: el pallet no está en el andén. El operario no puede
-- escanearlo, así que la tarea nunca llega a empezada; y si en ese momento no hay nadie más
-- a quien dársela, la cola se la devuelve a él. La suelta y le vuelve, la suelta y le vuelve.
--
-- Cuál es cuál lo dice `started_at`, que ya está en la vista: sin empezar no tiene hora. No
-- hace falta columna nueva, y así la pantalla sigue funcionando si el despliegue llega antes
-- que esta migración.

create or replace view trabajo_empezado as
  select
    t.id as task_id,
    t.type,
    t.assigned_to as profile_id,
    p.full_name,
    pr.sku,
    pr.name as producto,
    lp.code as matricula,
    coalesce(d.code, o.code) as lugar,
    t.started_at,
    (select count(*)::integer from tarea_devuelta td where td.task_id = t.id) as vueltas
  from task t
  join profile p on p.id = t.assigned_to
  left join product pr on pr.id = t.product_id
  left join lpn lp on lp.id = t.lpn_id
  left join location d on d.id = t.to_location_id
  left join location o on o.id = t.from_location_id
  where t.status in ('ASSIGNED', 'IN_PROGRESS');

comment on view trabajo_empezado is
  'Lo que cada quien lleva en la mano: lo empezado y lo tomado sin empezar, que también '
  'ocupa a la persona y tampoco vuelve solo a la cola. Sin empezar va sin `started_at`.';
