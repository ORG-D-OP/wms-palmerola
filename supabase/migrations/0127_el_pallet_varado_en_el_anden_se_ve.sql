/**
 * El pallet varado en el andén se ve.
 *
 * La 0119 dejó dos cosas que se contradicen. Declaró que en un andén no se guarda —«es de paso
 * y lo que se queda ahí no lo cuenta nadie», ni el surtido ni la ocupación— y en el mismo
 * archivo dejó el camino para hacer justo eso: cuando no hay hueco para un producto,
 * `buscar_hueco_otra_vez` manda al jefe, y `cancelar_guardado` le deja cerrar la tarea «y dejar
 * el pallet donde está».
 *
 * Eso no es un agujero que haya que tapar: hace falta. Un pallet que no cabe en ninguna parte
 * tiene que poder quedarse en el suelo del andén hasta que haya sitio, y la alternativa —no
 * dejar cerrar la tarea— ancla a una persona a un trabajo que no puede hacer.
 *
 * Lo que falta es que se vea. Hoy el jefe escribe por qué lo deja ahí, en `closed_reason`, y
 * **ninguna pantalla lo lee**: lo comprobé en todo `app/`, `lib/` y `components/`. Así que ese
 * producto existe, tiene saldo, está en una posición real, y no sale en el surtido, ni en la
 * ocupación, ni en ninguna lista de pendientes. Se encuentra tropezando con él.
 *
 * Esta vista es esa lista, y se define por lo que de verdad pasó, no por dónde está el
 * producto:
 *
 *   - una tarea de guardar **cerrada sin hacerse** —no cualquier cosa que haya en un andén—,
 *   - cuyo pallet **sigue fuera del almacén**.
 *
 * Esas dos condiciones juntas son lo que hace falta. Contar todo lo que hay en un andén habría
 * sido más fácil y habría mentido: en el andén de carga hay producto surtido esperando su
 * camión, que está donde debe estar. Y la segunda condición es la que hace que la lista se
 * limpie sola: en cuanto alguien lleve el pallet a un hueco, desaparece de aquí sin que nadie
 * la toque.
 *
 * El `razon` y el `desde` son del jefe que la cerró, que es lo único que explica por qué ese
 * pallet está ahí y no en su sitio.
 */

create or replace view guardado_sin_hacer as
  select
    t.id as task_id,
    lp.code as matricula,
    p.sku,
    p.name as producto,
    s.lot,
    s.expiry_date,
    l.code as donde,
    sum(s.qty_base) as qty_base,
    t.closed_reason as razon,
    t.completed_at as desde
  from task t
  join lpn lp on lp.id = t.lpn_id
  -- El saldo manda: un pallet sin saldo ya se movió o se consumió, y entonces no está varado.
  -- Se suma porque el mismo pallet puede tener más de una fila de `stock` en una posición.
  join stock s on s.lpn_id = t.lpn_id and s.qty_base > 0
  join location l on l.id = s.location_id
  join product p on p.id = s.product_id
  where t.type = 'PUTAWAY'
    and t.status = 'CANCELLED'
    and not es_de_almacenaje(s.location_id)
  group by t.id, lp.code, p.sku, p.name, s.lot, s.expiry_date, l.code,
           t.closed_reason, t.completed_at;

comment on view guardado_sin_hacer is
  'Los pallets de un guardado que el jefe cerró sin hacerse y que siguen fuera del almacén, '
  'con el motivo que escribió. Lo que está ahí no lo cuenta el surtido ni la ocupación, así '
  'que sin esta lista no aparece en ninguna parte. Se limpia sola al guardar el pallet.';

grant select on guardado_sin_hacer to authenticated;
