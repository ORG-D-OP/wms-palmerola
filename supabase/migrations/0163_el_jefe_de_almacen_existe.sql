/**
 * El rol de jefe de almacén.
 *
 * Va solo en esta migración y no junto con lo que lo usa, porque Postgres no deja usar un
 * valor de enum en la misma transacción en que se añade, y cada archivo de migración se
 * aplica en una. Lo que puede hacer está en la 0164.
 *
 * El reparto que viene: el **administrador** lleva todos los almacenes y los datos que son de
 * todos —el maestro de productos—; el **jefe de almacén** lleva el suyo entero. Hoy hay un
 * solo almacén, así que la separación por almacén todavía no existe en ninguna tabla: esto es
 * el rol, no el alcance.
 */

alter type user_role add value if not exists 'jefe_almacen';
