/**
 * El campo sin ancho, para los pocos sitios que lo quieren estrecho.
 *
 * Hace falta porque el `w-full` de `CAMPO` le gana a cualquier `w-24` que se le ponga al
 * lado: las dos son clases de ancho y el orden lo decide la hoja de estilo, no el atributo.
 * El campo se comía la fila entera y tapaba lo que tenía detrás.
 */
export const CAMPO_SIN_ANCHO =
  'h-14 rounded-xl border border-borde bg-white px-3 text-lg text-texto outline-none focus:border-celeste focus:ring-2 focus:ring-celeste/30'

/** Clases compartidas: alto de 56 px para dedo con guante, sin color fuera de paleta. */
export const CAMPO = `w-full ${CAMPO_SIN_ANCHO}`

export const BOTON =
  'flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-azul text-lg text-white transition-opacity hover:opacity-90 disabled:opacity-50'

export const BOTON_SUAVE =
  'flex h-14 w-full items-center justify-center gap-2 rounded-xl border border-borde text-lg text-azul transition-colors hover:bg-azul-08'

export const ETIQUETA = 'text-sm text-azul/70'
