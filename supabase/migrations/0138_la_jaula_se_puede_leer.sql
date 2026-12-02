-- La jaula no se veía: a `en_la_jaula` le faltaba el `grant`.
--
-- La 0137 le dio `select` a las dos tablas y se olvidó de la vista, así que la pantalla de
-- devoluciones enseñaba «la jaula está vacía» con producto dentro: el cliente de Supabase
-- devuelve el error en `error` y la pantalla lee `data ?? []`, de modo que un permiso que
-- falta se ve igual que una jaula vacía. Lo peor que puede hacer un WMS: decir que no hay
-- nada cuando hay.
--
-- La suite de pruebas no podía verlo: las comprobaciones ponen el `sub` del JWT pero corren
-- con el rol de siempre, así que prueban las políticas de RLS y nunca los `grant`. El guardia
-- que sí lo ve está en `check-migrations.mjs`, y mira la tabla entera de permisos.

grant select on en_la_jaula to authenticated;
