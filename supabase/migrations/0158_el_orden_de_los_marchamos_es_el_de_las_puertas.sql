/**
 * El orden de los marchamos es el de las puertas.
 *
 * `marchamos_del_camion` los ordena por `puesto_at` y la 0157 dice que salen «en el orden en
 * que se pusieron». Probando la 0157 contra la base, los tres volvieron al revés.
 *
 * El motivo: `now()` es la hora de **arranque de la transacción**, no la del momento. Desde la
 * pantalla cada marchamo es una llamada aparte y cada llamada es su propia transacción, así que
 * ahí las horas salen distintas y el orden sale bien. Metiendo los tres de un golpe —como los
 * metí yo al probar, y como los metería una pantalla que deje escribir los tres y guardar— las
 * tres filas quedan con la misma hora al microsegundo y entonces el orden no lo decide nadie:
 * Postgres devuelve lo que le queda más a mano.
 *
 * `clock_timestamp()` es la hora de verdad del momento en que se inserta la fila, que además es
 * lo que el dato dice que es: cuándo se puso ese plastiquito. Y el `id` detrás, para que el
 * orden sea definido incluso en el empate que ya no debería ocurrir.
 *
 * Los tres marchamos de prueba que había se quedan con la hora que tenían: la columna sólo
 * cambia de valor por defecto, no se reescribe nada.
 */

alter table despacho_marchamo alter column puesto_at set default clock_timestamp();

comment on column despacho_marchamo.puesto_at is
  'Cuándo se puso este marchamo. `clock_timestamp()` y no `now()`: dentro de una misma '
  'transacción `now()` da la misma hora a todas las filas y el orden de las puertas se pierde.';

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
  order by m.puesto_at, m.id;
$f$;

comment on function marchamos_del_camion(uuid) is
  'Los marchamos de un camión en el orden en que se pusieron. La hora viene armada con el '
  'reloj de la bodega; `puso` va en blanco si no quedó quién.';

revoke execute on function marchamos_del_camion(uuid) from public;
grant execute on function marchamos_del_camion to authenticated;

/*
  `historico_de_despachos` no se toca, aunque su `array_agg` ordene por la misma columna: con
  el nuevo valor por defecto ya no hay empates que desordenar, y redeclararla serían ciento
  cincuenta líneas copiadas por un desempate. Eso se paga más caro de lo que arregla.
*/
