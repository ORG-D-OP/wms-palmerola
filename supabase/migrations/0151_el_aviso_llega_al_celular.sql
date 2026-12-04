-- ---------------------------------------------------------------------------------------
-- El aviso llega al celular, con la pantalla apagada
-- ---------------------------------------------------------------------------------------
--
-- Lo pidió él así: «las notificaciones deben funcionar viendo la pestaña o fuera de chrome o
-- con el celular apagado». Eso descarta el sonido dentro de la página: sólo suena con la
-- pestaña viva. Hace falta un aviso de verdad, de los que despierta el sistema.
--
-- Para mandarle uno a un celular hay que guardar tres cosas que da el navegador al dar el
-- permiso: la dirección a la que se manda y dos claves con las que se cifra. Sin ellas el
-- servidor no tiene a dónde ni cómo. No son secretos nuestros: son de ese aparato, y dejan
-- de servir en cuanto la persona revoca el permiso o el navegador rota la suscripción.
--
-- Una persona puede tener varios aparatos —el celular del turno y la computadora del
-- escritorio— así que la tabla es por aparato, no por persona.

create table push_celular (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references auth.users on delete cascade,
  -- La dirección que el navegador pide a su servicio de avisos. Es única por aparato, y el
  -- mismo aparato la cambia de vez en cuando: por eso se guarda por `endpoint` y no por
  -- persona, y volver a dar el permiso actualiza la fila en vez de duplicarla.
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  -- Para que se sepa qué aparato es cuando haya que quitar uno de la lista.
  aparato text,
  creada_at timestamptz not null default now(),
  -- La última vez que ese aparato dijo que seguía ahí. Sirve para limpiar los que ya no
  -- existen sin tener que esperar a que un envío falle.
  vista_at timestamptz not null default now()
);

create index push_celular_de on push_celular (profile_id);

comment on table push_celular is
  'A qué aparatos avisarle a cada persona. Lo escribe el propio navegador al dar el permiso; '
  'si la persona lo revoca o el navegador rota la suscripcion, la fila deja de servir y se '
  'borra al primer envio fallido.';

alter table push_celular enable row level security;

-- Cada quien manda sobre sus propios aparatos y no ve los de nadie más. Mandar el aviso es
-- otra cosa: eso lo hace el servidor con la llave secreta, que se salta RLS, porque avisarle
-- a alguien que hay trabajo no puede depender de que esa persona esté mirando.
create policy push_celular_propio on push_celular
for all to authenticated
  using (profile_id = auth.uid())
  with check (profile_id = auth.uid());

grant select, insert, update, delete on push_celular to authenticated;
