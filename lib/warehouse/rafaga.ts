/**
 * De quién es lo que se está escribiendo en la caja de escaneo, y cuándo darlo por terminado.
 *
 * La caja es un campo de texto normal porque es lo único que funciona con todos los lectores,
 * y el precio de eso es que por ahí entran tres cosas distintas: el láser que teclea de
 * corrido, el lector Bluetooth que teclea despacio, y un dedo. Al láser hay que cerrarle el
 * código solo, porque muchos salen de fábrica sin sufijo Enter. Al dedo no, porque sus pausas
 * no son el final de nada.
 *
 * **Esto estaba mal y se vio escribiendo a mano un número de transporte.** La regla de antes
 * era que sin el foco en el campo sólo escribe un lector, así que todo lo que llegaba por la
 * ventana se cerraba a los 250 ms de silencio. En una PC con teclado eso no es verdad: nadie
 * toca el campo antes de teclear, las teclas caen en la ventana igual, y la primera pausa de
 * dedo mandaba los primeros dígitos. El 3928017 salía como «No hay ningún camión con el código
 * 392», que es un camión que sí existe y una pantalla que parece mentir.
 *
 * Así que no se da por hecho de quién es la ráfaga: se mide. Un hueco de dedo en cualquier
 * punto la vuelve de dedo, y entonces el silencio que hace falta para cerrarla es mucho más
 * largo. Quien no quiera esperarlo tiene Enter, que cierra siempre, con foco y sin él.
 */

/** Por debajo de esto no se manda nada: una ráfaga de dos letras es ruido, no un código. */
export const LARGO_MINIMO = 3;

/**
 * Más rápido que esto entre un carácter y el siguiente no lo escribe un dedo.
 *
 * Es el único dato con el que se distingue al lector del dedo cuando las teclas entran por la
 * ventana, porque ahí un carácter es un carácter y no hay ningún otro indicio.
 */
export const MS_DE_MAQUINA = 60;

/** El silencio que cierra una ráfaga de máquina. Es el final de la ráfaga del lector. */
export const MS_PARA_CERRAR = 250;

/**
 * Y el que cierra lo que escribió un dedo, sin el foco puesto.
 *
 * Dos segundos es mucho para una pantalla y poco para una mano que busca las teclas, y ése es
 * el reparto a propósito: pasarse de corto manda un código a medias —el error que esto
 * arregla—, y pasarse de largo sólo hace esperar a quien no pulsó Enter.
 */
export const MS_A_MANO = 2000;

/** La ráfaga que se está escribiendo ahora: cuánto llevaba, cuándo llegó y de quién parece. */
export type Rafaga = { largo: number; cuando: number; deMaquina: boolean };

export const rafagaNueva = (): Rafaga => ({
  largo: 0,
  cuando: 0,
  deMaquina: false,
});

/**
 * Un carácter más en el campo: de quién es la ráfaga, y cuánto silencio la cierra.
 *
 * Se mide sobre el largo del campo y no sobre las teclas porque el teclado de Android no dice
 * qué tecla fue —manda `Unidentified`— y el lector que escribe como un teclado del sistema no
 * manda ninguna: mete el código entero de un golpe, y ese salto es la firma que lo delata.
 *
 * `esperar` en nulo es «no la cierres tú»: pasa con el foco puesto y a velocidad de dedo, que
 * es alguien escribiendo y pensando, y ahí el final lo dice Enter y nadie más.
 */
export function anotarCaracter(
  rafaga: Rafaga,
  { largo, ahora, conFoco }: { largo: number; ahora: number; conFoco: boolean },
): { rafaga: Rafaga; esperar: number | null } {
  const salto = largo - rafaga.largo;
  const hueco = ahora - rafaga.cuando;

  const deMaquina =
    rafaga.largo === 0
      ? // El primer carácter: con el foco, sólo delata a la máquina el golpe entero de un
        // teclado de sistema. Por la ventana una tecla es una tecla, y todavía no se sabe.
        conFoco && salto >= LARGO_MINIMO
      : hueco > MS_DE_MAQUINA
        ? // Un hueco de dedo la vuelve de dedo para siempre: el precio de equivocarse hacia
          // el lector es borrarle a alguien lo que estaba escribiendo.
          false
        : // Y a velocidad de máquina sube a máquina, pero sólo por la ventana. Con el foco
          // puesto no sube nunca, para que a nadie se le mande el campo mientras teclea.
          conFoco
          ? rafaga.deMaquina
          : true;

  return {
    rafaga: { largo, cuando: ahora, deMaquina },
    esperar: deMaquina ? MS_PARA_CERRAR : conFoco ? null : MS_A_MANO,
  };
}

/**
 * Llegó el silencio: qué hacer con lo que haya en el campo.
 *
 * Lo corto no se manda, y **borrarlo depende de quién lo escribió**: la ráfaga de máquina de
 * dos letras es ruido del lector y estorba al siguiente escaneo, así que se va; las dos
 * letras que escribió un dedo son alguien a medio escribir, y borrárselas es lo que convertía
 * un código tecleado en otro código.
 */
export function alSilencio(
  rafaga: Rafaga,
  largo: number,
): "mandar" | "borrar" | "esperar" {
  if (largo >= LARGO_MINIMO) return "mandar";
  return rafaga.deMaquina ? "borrar" : "esperar";
}
