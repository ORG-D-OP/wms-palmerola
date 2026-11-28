/**
 * La cola de etiquetas guarda quién la mandó, y no se reescribe.
 *
 * Dos cosas que la 0125 dejó a medias, las dos de la misma pieza: la cola existe para que quede
 * escrito qué se mandó a imprimir y para que una reimpresión salga idéntica a la etiqueta que ya
 * está pegada en el pallet, y ninguna de las dos se cumplía.
 *
 * ---------------------------------------------------------------------------------------
 * 1. El registro que prometía y no escribía
 * ---------------------------------------------------------------------------------------
 *
 * La 0125 justificó la cola diciendo que así «queda escrito qué se mandó a imprimir, cuándo y a
 * quién le falló». La columna `created_by` está ahí desde entonces, sin valor por defecto, y el
 * servidor insertaba título, ZPL y pallet y nada más: **siempre quedó nula**. Se le pone
 * `default auth.uid()`, que es lo que la llena sin que ninguna pantalla tenga que acordarse —y
 * una pantalla que tenga que acordarse acaba sin acordarse, que es exactamente lo que pasó.
 *
 * ---------------------------------------------------------------------------------------
 * 2. Y la cola era editable por cualquiera
 * ---------------------------------------------------------------------------------------
 *
 * La política era `for all` y el permiso incluía `delete`, así que cualquiera de los cinco roles
 * podía borrar un trabajo ajeno o **reescribir su ZPL**. Eso vacía las dos razones por las que
 * la cola existe.
 *
 * Ahora: se inserta, y se dice cómo fue la entrega. Nada más. El permiso de escritura es por
 * columna —`status`, `error`, `printed_at`—, que es lo único que el teléfono sabe y el servidor
 * no; el ZPL y el pallet no se tocan después de escritos, y borrar no lo puede nadie por la API.
 * La política de `update` sola no bastaba: deja cambiar la fila entera.
 *
 * ---------------------------------------------------------------------------------------
 * Y dos correcciones a la prosa de la 0125, que no son detalles porque alguien las va a leer
 * ---------------------------------------------------------------------------------------
 *
 * **La dirección de la impresora no «se cambia sin desplegar».** `NEXT_PUBLIC_IMPRESORA_ORIGEN`
 * la cocina Next dentro del paquete del navegador en el build, y `next.config.ts` la lee para
 * armar el `connect-src`, que se hornea igual. Cambiar de impresora exige un despliegue nuevo.
 * Queda dicho en `lib/env.ts`, que es donde se mira.
 *
 * **Y `etiqueta_de_pallet` no se toca, aunque su comentario diga dos cosas que no pasan.** Dice
 * que suma el saldo «porque el mismo pallet puede tener saldo en más de una fila de `stock` si
 * pasó por varias posiciones», y que un pallet es de un producto, un lote y un vencimiento
 * «comprobado en 10,527 pallets de planta». Lo segundo no hace falta comprobarlo y lo primero no
 * puede pasar: desde la **0022** hay un índice único, `un_lugar_por_pallet`, que lo prohíbe —una
 * sola fila de existencia con saldo por pallet, «un solo lugar, un solo producto, un solo lote y
 * un solo vencimiento»—. Así que la vista no puede devolver dos filas por un pallet, el `sum()`
 * siempre suma una, y el `maybeSingle()` del servidor no se puede caer por ahí. El riesgo del
 * pallet mezclado no existe en este esquema: lo que existe es que no se puede ni representar, y
 * eso es asunto de quien recibe, no de quien imprime.
 */

-- ---------------------------------------------------------------------------
-- 1. Quien la mandó queda escrito, sin que nadie se acuerde
-- ---------------------------------------------------------------------------

alter table print_job alter column created_by set default auth.uid();

comment on column print_job.created_by is
  'Quien la mandó a imprimir. Lo pone el default: una pantalla que tenga que acordarse de '
  'llenarlo acaba sin llenarlo, que es lo que pasó entre la 0125 y esta.';

-- ---------------------------------------------------------------------------
-- 2. Se inserta y se dice cómo fue la entrega. Nada más
-- ---------------------------------------------------------------------------

-- El texto del fallo lo escribe el navegador y entra crudo: sin tope, alguien manda un mega
-- en el campo «error». El esquema lo topa además de la validación del servidor.
alter table print_job add constraint print_job_error_corto
  check (error is null or length(error) <= 300);

drop policy if exists print_job_write on print_job;

create policy print_job_encolar on print_job for insert to authenticated
  with check (has_role('auxiliar', 'chequeador', 'montacargista', 'supervisor', 'admin'));

create policy print_job_entrega on print_job for update to authenticated
  using (has_role('auxiliar', 'chequeador', 'montacargista', 'supervisor', 'admin'))
  with check (has_role('auxiliar', 'chequeador', 'montacargista', 'supervisor', 'admin'));

-- El permiso de columna es lo que de verdad protege el ZPL: una política de `update` deja
-- cambiar la fila entera, y lo que el teléfono reporta son tres campos.
revoke insert, update, delete on print_job from authenticated;
grant insert on print_job to authenticated;
grant update (status, error, printed_at) on print_job to authenticated;
