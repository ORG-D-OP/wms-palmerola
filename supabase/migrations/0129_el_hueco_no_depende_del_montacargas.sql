/**
 * El hueco no depende del montacargas de quien aprieta el botón.
 *
 * `buscar_hueco_otra_vez` (0119) le pasaba al motor el alcance de quien pregunta:
 *
 *     suggest_putaway_location(product_id, lot, expiry, alcance_de(auth.uid()))
 *
 * `receive_pallet` lo llama sin tope, y esa diferencia tuerce las dos puntas:
 *
 * - A quien no anda con el montacargas de rack, `alcance_de` le da 0, así que el motor sólo
 *   puede ofrecerle piso. Si para ese producto sólo quedan huecos de rack, el botón contesta
 *   «sigue sin haber hueco, avisa al jefe de bodega» **con la bodega teniendo hueco**, y el
 *   pallet se queda varado en el andén.
 * - Al de rack el tope sí le pasa, pero el motor ordena por nivel ascendente, así que le
 *   devuelve piso igual. El tope nunca sube a nadie al rack: sólo puede quitar candidatos.
 *   Medido contra producción el 30/11/2026, producto por producto: para los **704** activos,
 *   el motor con tope 0 y el motor sin tope devuelven **la misma posición**, y en los 704
 *   casos es de piso. Hoy el tope no cambia ni una respuesta; lo que hace es poder negarlas.
 *
 * La regla de la bodega —el de piso sólo a piso y el de rack sólo a rack— se cumple igual,
 * porque no es el motor quien la aplica: **el motor decide dónde va el pallet** por criterio
 * de bodega, y **quién lo lleva lo decide la cola**, `claim_next_task`, que sí sabe de
 * máquinas y mira la franja entera (`nivel_minimo_de` y `alcance_de`). Meter la máquina en la
 * elección del hueco fue lo que lo torció.
 *
 * Dos cosas quedaban descuadradas al quitarlo, y van aquí:
 *
 * **1. El `min_level` que la función le reescribe a la tarea.** Ponía el nivel del destino. Da
 * lo mismo mientras el guardado salga de un andén —los 24 andenes están en nivel 0, y de las
 * 66 tareas de guardar que hay en la base **ninguna** sale de un rack—, pero lo que `task.
 * min_level` significa desde la 0107 es **el extremo de rack del movimiento**, no el destino.
 * Se escribe como lo que es: el mayor de los dos lados.
 *
 * **2. La tarea podía quedarse en la mano de quien no puede hacerla.** Sin tope, al de piso
 * que aprieta el botón el motor puede contestarle un hueco de rack; la tarea era suya y seguía
 * siéndolo, y `complete_putaway` no mira la máquina. Cambiaba un callejón sin salida por otro.
 * Así que si el hueco nuevo cae fuera de la franja de quien la trae, la tarea **vuelve a la
 * cola** con su destino puesto y su hueco apartado, para que la tome quien sí puede. Es lo
 * mismo que ya pasa al cambiar de andén, de rol o de equipo: lo que no se puede hacer no se
 * queda en la mano de nadie. El pallet no se mueve ni se toca: sigue en el andén, con su
 * saldo, como estaba.
 */

drop function if exists buscar_hueco_otra_vez(uuid);

/**
 * Vuelve a preguntarle al motor dónde va este pallet, y aparta el hueco.
 *
 * Es la salida de la tarea que nació sin destino: cuando al recibir no había hueco, nadie
 * volvía a mirar. Sirve igual para la que lo tiene y ya no vale —porque el hueco se llenó por
 * otro lado— y no le quita el trabajo a nadie: el pallet, el lote y el vencimiento son los de
 * la tarea.
 *
 * `sigue_siendo_tuya` dice si quien preguntó se la queda. En false, el hueco que salió es de
 * otra máquina y la tarea ya está de vuelta en la cola: la pantalla tiene que decirlo y
 * mandar a la persona por otro trabajo, no dejarla delante de un destino que no alcanza.
 *
 * Si sigue sin haber hueco, se levanta excepción y la tarea se queda como estaba. Devolver
 * null dejaría a la pantalla diciendo «listo» sin haber cambiado nada.
 */
create function buscar_hueco_otra_vez(p_task_id uuid)
returns table (code text, era_la_misma boolean, sigue_siendo_tuya boolean)
language plpgsql security definer set search_path = public as $f$
declare
  v_task task;
  v_antes uuid;
  v_destino uuid;
  v_nivel smallint;
  v_suya boolean;
begin
  if not has_role('auxiliar', 'chequeador', 'montacargista', 'supervisor', 'admin') then
    raise exception 'No tienes permiso para mover inventario';
  end if;

  select * into v_task from task where id = p_task_id for update;
  if not found then
    raise exception 'La tarea no existe';
  end if;
  if v_task.type <> 'PUTAWAY' then
    raise exception 'Eso no es una tarea de guardar';
  end if;
  if v_task.status in ('DONE', 'CANCELLED') then
    raise exception 'Esa tarea ya está %', v_task.status;
  end if;

  v_antes := v_task.to_location_id;

  -- Sin tope: el hueco se escoge igual que al recibir.
  v_destino := suggest_putaway_location(v_task.product_id, v_task.lot, v_task.expiry_date);

  if v_destino is null then
    raise exception
      'Sigue sin haber hueco libre para ese producto. Avisa al jefe de bodega: él puede cerrar la tarea y dejar el pallet donde está';
  end if;

  -- El extremo de rack del movimiento, que es lo que `min_level` significa: si uno de los dos
  -- lados está en alto, la tarea es de rack. Hoy el origen es siempre un andén, en nivel 0.
  select greatest(coalesce(d.level, 0), coalesce(o.level, 0))::smallint
  into v_nivel
  from location d
  left join location o on o.id = v_task.from_location_id
  where d.id = v_destino;

  update location set reserved_by_task_id = null, reserved_until = null
  where reserved_by_task_id = p_task_id;

  update location
  set reserved_by_task_id = p_task_id, reserved_until = now() + interval '2 hours'
  where id = v_destino;

  -- La zona va con el destino, igual que al crear la tarea: es por donde se filtra el trabajo.
  update task t
  set to_location_id = v_destino,
      min_level = v_nivel,
      zone_id = la.zone_id
  from location l join lane la on la.id = l.lane_id
  where t.id = p_task_id and l.id = v_destino;

  -- Y quién lo lleva lo decide la cola. Si el hueco que salió no es de la máquina de quien
  -- la trae, la tarea vuelve libre con todo puesto. El hueco sigue apartado para ella.
  if v_task.assigned_to is not null
     and (v_nivel > alcance_de(v_task.assigned_to)
          or v_nivel < nivel_minimo_de(v_task.assigned_to))
  then
    update task
    set status = 'READY', assigned_to = null, assigned_at = null, started_at = null
    where id = p_task_id;
  end if;

  select t.assigned_to is not distinct from auth.uid() into v_suya
  from task t where t.id = p_task_id;

  -- `is not distinct from` y no `=`: cuando la tarea nació sin destino, `v_antes` es null y
  -- la comparación daría null, que en la pantalla se lee como «no sé».
  return query
  select l.code, v_destino is not distinct from v_antes, v_suya
  from location l where l.id = v_destino;
end;
$f$;

grant execute on function buscar_hueco_otra_vez to authenticated;
