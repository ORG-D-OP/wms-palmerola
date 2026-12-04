# WMS Palmerola

Sistema de gestion de almacen (WMS) para la nueva bodega: recepcion guiada, asignacion de
ubicacion, surtido por tabulado e indicadores de operacion.

Stack: **Next.js 16 (App Router) · TypeScript strict · Tailwind 4 · Supabase · Vercel**

## Requisitos

- Node 22 o superior

## Puesta en marcha

```bash
cp .env.example .env.local
git config core.hooksPath .githooks
npm ci
npm run dev
```

Los valores de `.env.local` se sacan del panel de Supabase, en *Project Settings → API*.
**`.env.local` no se commitea nunca.**

## Comandos

| Comando | Para que |
|---|---|
| `npm run dev` | Servidor de desarrollo |
| `npm run build` | Build de produccion |
| `npm run typecheck` | Comprobacion de tipos |
| `npm run lint` | ESLint |
| `npm run db:check` | Corre las migraciones contra un Postgres en memoria y valida el seed |
| `npm run db:apply` | Aplica las migraciones al proyecto por HTTPS |
| `npm run db:push` | Igual, con el CLI (necesita el puerto de Postgres abierto) |

## Base de datos

Las migraciones viven en `supabase/migrations/` y se aplican en orden. Antes de subir
cualquier cambio de esquema, `npm run db:check` las corre contra un Postgres real en memoria
(PGlite) y comprueba que el seed deje las posiciones que dice el plano. El CI lo repite.

Para aplicarlas al proyecto:

```bash
npm run db:apply
```

Solo necesita `SUPABASE_PROJECT_REF` y `SUPABASE_ACCESS_TOKEN` en `.env.local`. Es idempotente:
lleva el registro en `supabase_migrations.schema_migrations` y salta lo ya aplicado.

> **Por que no `supabase db push`:** desde la red de la empresa el puerto de Postgres no deja
> pasar el protocolo (el TCP abre, pero la conexion se agota). `db:apply` hace lo mismo por
> HTTPS 443 contra la API de gestion. Si trabajas desde una red sin esa restriccion, el
> `npm run db:push` tambien sirve, previo `npx supabase login` y `npx supabase link`.

El `ref`, el token y la contrasena de la base van en `.env.local`, nunca en el repositorio. El
token se crea en *Account → Access Tokens* y se puede revocar cuando quieras.

## Usuarios

Cualquiera no se registra: en **Personal** un administrador autoriza el correo, la persona
se registra sola en `/registro` y el administrador la acepta dandole su rol.

El script es solo para el primer administrador, cuando todavia no hay ninguna sesion con
permiso para usar esa pantalla. Se corre desde la carpeta del proyecto, que es donde esta
`.env.local`:

```bash
node scripts/create-user.mjs correo@dinant.com "Nombre Apellido" admin
```

Devuelve un enlace de un solo uso para que la persona ponga su propia contrasena. El script
nunca elige ni muestra una contrasena.

Roles validos: `admin`, `supervisor`, `chequeador`, `montacargista`, `auxiliar` y
`solo_lectura`. Cualquier otra palabra la rechaza la base, y la cuenta queda creada pero sin
rol: entra y no ve nada.

Donde no haya `.env.local` —dentro de un contenedor, por ejemplo— basta con que las
variables esten en el entorno, o apuntar `ENV_FILE` al archivo que sea.

## Estructura

```
app/            rutas (App Router) y handlers de API
components/     ui/ piezas reutilizables · <dominio>/ componentes con logica
lib/
  supabase/     clientes de servidor y de navegador
  env.ts        validacion de variables de entorno
  errors.ts     errores tipados y respuesta segura
middleware.ts   refresco de sesion y validacion de origen
supabase/       migraciones del esquema
```

## Comprobacion rapida

`GET /api/health` responde si la aplicacion alcanza Supabase.

## Antes de abrir un Pull Request

```bash
npm run typecheck && npm run lint && npm run build
```

Las reglas del equipo estan en `ORG-D-OP/estandares`; las particularidades de este proyecto,
en `CLAUDE.md`.
