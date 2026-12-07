/**
 * El orden de los marchamos no puede depender del reloj.
 *
 * La 0158 cambió `puesto_at` a `clock_timestamp()` para que tres marchamos metidos en una
 * misma transacción no quedaran con la misma hora. No alcanza: la resolución del reloj no
 * garantiza nada, y en el CI la prueba falló —tres puestos seguidos, el mismo microsegundo, y
 * el desempate por `id`, que es un uuid al azar, los devolvió en cualquier orden—.
 *
 * Una hora no es un orden. Lo que hace falta es el orden de inserción, y eso es un contador.
 *
 * `historico_de_despachos` sigue armando su lista por hora y no se redeclara: por la pantalla
 * cada marchamo es su propia llamada y su propia transacción, así que ahí las horas son
 * distintas. Si algún día hay una pantalla que deje escribir los tres y guardar de un golpe,
 * esa función hay que tocarla también.
 */

alter table despacho_marchamo add column if not exists orden bigint generated always as identity;

comment on column despacho_marchamo.orden is
  'El orden en que se pusieron, que es el de las puertas. Un contador y no la hora: dentro de '
  'una transacción el reloj puede dar lo mismo para las tres filas.';

create or replace function marchamos_del_camion(p_order_id uuid)
returns table (codigo text, puso text, cuando text)
language sql stable security definer set search_path = public as $f$
  select
    m.codigo,
    coalesce(p.full_name, ''),
    to_char(m.puesto_at at time zone reloj_de_bodega(), 'DD/MM/YYYY HH24:MI')
  from despacho_marchamo m
  left join profile p on p.id = m.puesto_by
  where m.order_id = p_order_id
  order by m.orden;
$f$;

comment on function marchamos_del_camion(uuid) is
  'Los marchamos de un camión en el orden en que se pusieron. La hora viene armada con el '
  'reloj de la bodega; `puso` va en blanco si no quedó quién.';

revoke execute on function marchamos_del_camion(uuid) from public;
grant execute on function marchamos_del_camion to authenticated;
