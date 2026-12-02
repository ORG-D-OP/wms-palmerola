/**
 * «Andén 9», no «STG-AND-09».
 *
 * `STG-AND-09` es el nombre interno de la posición de piso del andén 9, y salía en crudo en
 * Guardar y en Surtir. A la persona hay que decirle lo que está pintado en la pared, que es lo
 * único que va a buscar. Las posiciones de rack sí se dicen como son —`F3-024-01` es lo que
 * lleva la etiqueta del bastidor—, así que esas pasan tal cual.
 */
const ANDEN = /^(?:STG-)?AND-0*(\d+)$/

export const nombrePosicion = (code: string | null | undefined) => {
  if (!code) return ''
  const anden = code.match(ANDEN)
  return anden ? `Andén ${anden[1]}` : code
}

/** Las cuatro cuentas que lleva dentro una posición de rack. Nulo si no es de rack. */
const RACK = /-L(\d+)-B(\d+)-N(\d+)-P(\d+)$/

export const detalleDeRack = (code: string | null | undefined) => {
  const partes = code?.match(RACK)
  if (!partes) return null
  return {
    carril: Number(partes[1]),
    bahia: Number(partes[2]),
    nivel: Number(partes[3]),
    fondo: Number(partes[4]),
  }
}

/**
 * «Bahía 16, nivel 2, al frente».
 *
 * El código va pintado en el bastidor y por eso se dice tal cual, pero dentro del código el
 * `P1` o el `P2` del final es lo único que dice si el hueco es el de delante o el de atrás, y
 * eso no se adivina: el rack es de doble profundidad, en una bahía caben dos pallets y desde
 * el pasillo sólo se ve uno. Sin esta línea, quien iba a guardar al fondo leía el código, veía
 * el hueco de enfrente libre y metía el pallet donde no era.
 */
export const posicionEnPalabras = (code: string | null | undefined) => {
  const rack = detalleDeRack(code)
  if (!rack) return ''
  const sitio = rack.fondo === 1 ? 'al frente' : 'al fondo'
  return `Bahía ${rack.bahia}, nivel ${rack.nivel}, ${sitio}`
}

/**
 * «al frente» o «al fondo», sin la bahía ni el nivel.
 *
 * La frase entera de `posicionEnPalabras` es para la pantalla que manda a una sola posición.
 * En una lista de quince tareas no cabe, y sin embargo es ahí donde más falta hace: quien va
 * a sacar un pallet del fondo tiene que saberlo antes de subir, porque primero hay que bajar
 * el de enfrente.
 */
export const frenteOFondo = (code: string | null | undefined) => {
  const rack = detalleDeRack(code)
  if (!rack) return ''
  return rack.fondo === 1 ? 'al frente' : 'al fondo'
}
