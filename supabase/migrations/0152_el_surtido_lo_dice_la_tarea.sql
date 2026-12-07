/**
 * Lo surtido lo dice la tarea, y la hoja se lee por índice.
 *
 * Un escaneo en Despacho tardaba 5.2 s en el camión 3946128, de 259 líneas. No era la lógica:
 * eran dos recorridos de tabla entera que nadie veía porque la base estaba casi vacía.
 *
 * **Uno.** `allocation` no tenía índice por `order_line_id`, y después de cada escaneo la
 * pantalla relee la hoja completa con los apartados de cada línea. El plan lo cantaba:
 * `Seq Scan on allocation ... loops=418`. La tabla entera, una vez por línea de la hoja.
 *
 * **Dos.** `surtido_de_linea` preguntaba al libro mayor si la tarea de ese apartado ya había
 * movido producto. Cuando la respuesta es *no* —que es lo normal mientras el camión se
 * carga— Postgres recorre `stock_movement` de principio a fin para demostrar la ausencia.
 *
 * Medido sobre un Postgres con las migraciones aplicadas y el bulto de una bodega en marcha
 * (157,000 movimientos, 42,418 líneas y sus apartados, el camión de 418 líneas):
 *
 * | | antes | ahora |
 * |---|---|---|
 * | releer la hoja de 418 líneas | 2,548 ms | **8 ms** |
 * | `surtido_de_linea`, 5 líneas del producto | 137 ms | **3 ms** |
 *
 * Y la pregunta se cambia de sitio a propósito. El libro mayor es el registro de todo lo que
 * se movió en la bodega: crece sin tope y no se borra nunca, así que preguntarle «¿ya pasó
 * esto?» se encarece solo con el tiempo. La respuesta ya vive al lado, en la tarea: una tarea
 * de surtido llega a `DONE` **sólo** por `complete_pick`, que en la misma transacción apunta
 * el movimiento y la cierra; ninguna función borra tareas, y la llave de `allocation` no deja
 * borrar una tarea que algún apartado señale. Así que «tiene movimiento de PICK» y «está
 * cerrada» son la misma cosa, y la segunda se contesta con la llave primaria.
 *
 * De paso deja de haber dos definiciones de lo surtido en la misma pantalla: `despacho_progreso`
 * ya contaba por `task.status = 'DONE'` y esta función contaba por el movimiento. Ahora las dos
 * dicen lo mismo por el mismo camino.
 *
 * `check-despacho.mjs` vigila las dos cosas de las que esto vive: que el índice siga ahí, y que
 * cerrar un surtido deje el movimiento y el `DONE` juntos.
 */

create index allocation_por_linea on allocation (order_line_id);

create or replace function surtido_de_linea(p_order_line_id uuid) returns numeric
language sql stable security definer set search_path = public as $f$
  select coalesce((
    select sum(a.qty_base)
    from allocation a
    join task t on t.id = a.task_id
    where a.order_line_id = p_order_line_id and t.status = 'DONE'
  ), 0);
$f$;

comment on function surtido_de_linea(uuid) is
  'Lo que de esta línea salió de la bodega: la suma de sus apartados con la tarea cerrada. Una '
  'tarea puede servir a varias líneas, y cada una se queda con lo suyo. No pregunta al libro '
  'mayor: la tarea se cierra en la misma transacción en que se apunta el movimiento.';
