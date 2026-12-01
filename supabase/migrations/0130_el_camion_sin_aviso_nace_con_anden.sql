/**
 * El camión sin aviso nace con su andén puesto.
 *
 * Al quitar la lista de «Camiones anunciados» (PR 114) se cerró la única puerta que tenía el
 * ingreso sin aviso recién abierto. `abrir_ingreso_sin_aviso` crea el documento en `ARRIVED`
 * y sin andén; la lista nueva sale de `ingresos_abiertos`, que sólo trae `RECEIVING`, e
 * `ingreso_en_curso` lo busca por el andén del documento —en nulo— o por un pallet, del que
 * todavía no hay ninguno. O sea: se abría el camión y desaparecía de la pantalla. La única
 * forma de volver a él era teclear su código `SA-…`, que no está escrito en ningún papel.
 *
 * En la base hay cinco así, cuatro de las pruebas del 9 y el 10 de noviembre y uno del 28.
 * Ninguno tiene un solo pallet ni una sola línea: nunca llegaron a empezar, y ni cerrarlos se
 * podía.
 *
 * Dos cambios lo cierran:
 *
 * 1. El andén entra al abrir. El camión es del andén, no de quien lo abrió —eso ya estaba
 *    decidido—, así que el documento sabe dónde está desde el primer segundo y no desde el
 *    primer pallet. Es obligatorio: sin andén el documento vuelve a quedar huérfano, y esa
 *    regla tiene que valer siempre, no sólo mientras la pantalla se acuerde de mandarlo.
 *
 * 2. La vista deja de mirar sólo `RECEIVING`. Un sin aviso está en `ARRIVED` hasta que baja
 *    el primer pallet, así que sin esto el camión nuevo tampoco aparecería. Y de paso entran
 *    los que se quedaron sin andén, que así se pueden abrir y cerrar desde la pantalla como
 *    cualquier otro. Son los cinco de arriba y no habrá más: los que vengan nacen con andén.
 */

-- 1. El andén entra al abrir -------------------------------------------------------------

-- La de antes no se queda al lado: dejaba abrir un camión sin decir dónde está, que es
-- justamente lo que había que dejar de poder hacer.
drop function if exists abrir_ingreso_sin_aviso(text, text);

/**
 * Abrir el ingreso de un camión que nadie anunció, en el andén donde está parado.
 *
 * Entra la posición de andén —la misma `location_id` que ya manda la pantalla para recibir—
 * y no el `dock_door` directo: es lo que el cliente tiene en la mano, y resolverlo aquí deja
 * la correspondencia `STG-<andén>` en un solo sitio, igual que hace el disparador que anota
 * el andén al recibir.
 */
create or replace function abrir_ingreso_sin_aviso(
  p_origen text default null,
  p_nota text default null,
  p_dock_location_id uuid default null
) returns inbound_doc
language plpgsql security definer set search_path = public as $f$
declare
  v_doc inbound_doc;
  v_anden uuid;
begin
  if not has_role('chequeador', 'supervisor', 'admin') then
    raise exception 'No tienes permiso para abrir un ingreso';
  end if;

  select dd.id into v_anden
  from dock_door dd
  join location l on l.code = 'STG-' || dd.code
  where l.id = p_dock_location_id;

  if v_anden is null then
    raise exception 'Dinos en qué andén está el camión antes de abrirlo';
  end if;

  insert into inbound_doc (pedido, origin_plant, nota, sin_aviso, status, planned_at, dock_door_id)
  values (
    'SA-' || to_char(now(), 'YYMMDD') || '-' ||
      lpad((nextval('ingreso_sin_aviso_seq') % 100)::text, 2, '0'),
    nullif(trim(p_origen), ''),
    nullif(trim(p_nota), ''),
    true,
    'ARRIVED',
    current_date,
    v_anden
  )
  returning * into v_doc;

  return v_doc;
end;
$f$;

grant execute on function abrir_ingreso_sin_aviso to authenticated;

-- El índice que busca el camión del andén se quedaba en `RECEIVING`, y ahora hay camiones
-- con andén que todavía están en `ARRIVED`.
drop index if exists inbound_doc_dock_door_idx;

create index if not exists inbound_doc_dock_door_idx
  on inbound_doc (dock_door_id) where status in ('ARRIVED', 'RECEIVING');

-- 2. La vista trae lo que está abierto de verdad -------------------------------------------

/**
 * Los camiones que están abiertos ahora mismo.
 *
 * Qué entra:
 *
 * - Todo lo que está en `RECEIVING`, como antes: hay pallets bajados y falta terminar.
 * - Lo que está en `ARRIVED` con andén declarado, que es un camión con la gente alrededor y
 *   cero pallets todavía.
 * - Lo que abrió la bodega a ciegas y se quedó sin andén: `sin_aviso` y sin una sola línea.
 *   Ésos salen en la lista de cualquier andén, porque no están en ninguno. Son los cinco que
 *   dejó colgados el PR 114 y no va a haber más.
 *
 * Qué no entra, y es a propósito: los cientos de `ARRIVED` y `EXPECTED` que cargan los Excel
 * de SAP. Esos son el índice de lo que puede llegar, no una cola de trabajo, y por eso se
 * quitó «Camiones anunciados». Ojo con el nombre: `sin_aviso` quiere decir «sin lista de
 * pallets contra la que recibir», no «lo abrió la bodega», y el MB51 marca así noventa
 * documentos que sí traen líneas de SAP. Lo que los separa es la lista vacía.
 *
 * `de_mi_anden` se va. Servía para ordenar la lista cuando era de toda la bodega; desde que
 * la lista es la del andén no la lee nadie. Quitar una columna obliga a tirar la vista
 * entera: `create or replace` no sabe hacerlo.
 */
drop view if exists ingresos_abiertos;

create view ingresos_abiertos as
  select
    d.pedido,
    d.sin_aviso,
    dd.code as anden,
    count(p.id)::integer as pallets,
    count(p.received_at)::integer as recibidos,
    greatest(d.updated_at, max(p.received_at)) as ultimo
  from inbound_doc d
  left join dock_door dd on dd.id = d.dock_door_id
  left join inbound_pallet p on p.doc_id = d.id
  where d.status = 'RECEIVING'
     or (
       d.status = 'ARRIVED'
       and (
         d.dock_door_id is not null
         or (d.sin_aviso and not exists (select 1 from inbound_line il where il.doc_id = d.id))
       )
     )
  group by d.id, d.pedido, d.sin_aviso, dd.code, d.updated_at;

grant select on ingresos_abiertos to authenticated;
