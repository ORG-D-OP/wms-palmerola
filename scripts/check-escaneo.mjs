import { check } from "./lib/boot-db.mjs";
import {
  LARGO_MINIMO,
  MS_A_MANO,
  MS_DE_MAQUINA,
  MS_PARA_CERRAR,
  alSilencio,
  anotarCaracter,
  rafagaNueva,
} from "../lib/warehouse/rafaga.ts";

/**
 * Quien escribe en la caja de escaneo, y cuando se da por terminado lo que escribio.
 *
 * Esto se escribio porque un numero de transporte tecleado a mano llegaba al servidor a
 * medias: «No hay ningun camion con el codigo 392», siendo 3928017 un camion que existe. La
 * regla de antes daba por hecho que sin el foco en el campo solo escribe un lector, y en una
 * PC con teclado eso no es verdad.
 *
 * Aqui se simula cada aparato con sus tiempos y se comprueba que sale el codigo entero.
 */

/** Teclear un codigo y devolver que paso: lo que se mando, o nada si nadie lo cerro. */
function teclear(texto, { msEntreTeclas, conFoco, deGolpe = false }) {
  let rafaga = rafagaNueva();
  let campo = "";
  let ahora = 1000;
  let pendiente = null;

  const trozos = deGolpe ? [texto] : [...texto];

  for (const trozo of trozos) {
    campo += trozo;
    ahora += msEntreTeclas;

    // Si el silencio anterior ya alcanzaba para cerrar, se cerro antes de esta tecla.
    if (pendiente !== null && msEntreTeclas >= pendiente) {
      const que = alSilencio(rafaga, campo.length - trozo.length);
      if (que === "mandar") return { mando: campo.slice(0, -trozo.length) };
      if (que === "borrar") campo = trozo;
    }

    const paso = anotarCaracter(rafaga, {
      largo: campo.length,
      ahora,
      conFoco,
    });
    rafaga = paso.rafaga;
    pendiente = paso.esperar;
  }

  if (pendiente === null) return { mando: null, enElCampo: campo };

  const que = alSilencio(rafaga, campo.length);
  if (que === "mandar") return { mando: campo, espero: pendiente };
  if (que === "borrar") return { mando: null, enElCampo: "" };
  return { mando: null, enElCampo: campo };
}

// El caso que fallaba: un dedo en una PC, sin tocar el campo antes. Las teclas caen en la
// ventana y entre una y otra hay pausas de persona.
const aMano = teclear("3928017", { msEntreTeclas: 300, conFoco: false });
check(
  aMano.mando === "3928017",
  "tecleado a mano sin foco, manda el codigo entero",
);
check(
  aMano.espero === MS_A_MANO,
  "y lo manda tras el silencio largo, no tras los 250 ms",
);

const lento = teclear("3928017", { msEntreTeclas: 900, conFoco: false });
check(
  lento.mando === "3928017",
  "aunque busque las teclas despacio, sigue saliendo entero",
);

// El laser: teclea de corrido y muchos no mandan Enter, asi que el silencio tiene que cerrarlo.
const laser = teclear("7501234567893", { msEntreTeclas: 8, conFoco: false });
check(laser.mando === "7501234567893", "el laser cierra solo, sin Enter");
check(
  laser.espero === MS_PARA_CERRAR,
  "y cierra rapido: 250 ms, que es su ritmo",
);

// El Bluetooth que teclea despacio: no es tan rapido como el laser, pero igual sale entero.
const bluetooth = teclear("7501234567893", {
  msEntreTeclas: MS_DE_MAQUINA + 40,
  conFoco: false,
});
check(
  bluetooth.mando === "7501234567893",
  "el lector Bluetooth lento tambien sale entero",
);

// El de Android, que no manda teclas: escribe el codigo de un golpe en el campo, con el foco.
const android = teclear("7501234567893", {
  msEntreTeclas: 5,
  conFoco: true,
  deGolpe: true,
});
check(
  android.mando === "7501234567893",
  "el lector que escribe de golpe en el campo se cierra",
);

// Con el foco puesto y a velocidad de dedo no se cierra nada: el final lo dice Enter.
const pensando = teclear("3928017", { msEntreTeclas: 300, conFoco: true });
check(
  pensando.mando === null,
  "con el foco puesto y escribiendo a mano, nadie cierra por ti",
);
check(
  pensando.enElCampo === "3928017",
  "y no se borra: queda escrito, esperando el Enter",
);

// Lo corto: del lector es ruido y estorba al siguiente escaneo; del dedo es alguien a medias.
const ruido = teclear("ab", { msEntreTeclas: 5, conFoco: false });
check(ruido.mando === null, "dos letras no se mandan: no son un codigo");
check(
  ruido.enElCampo === "",
  "y si venian de un lector se borran, que es ruido",
);

const empezando = teclear("39", { msEntreTeclas: 300, conFoco: false });
check(empezando.mando === null, "dos digitos a mano tampoco se mandan");
check(
  empezando.enElCampo === "39",
  "pero no se le borran a quien los esta escribiendo",
);

check(LARGO_MINIMO === 3, "el largo minimo sigue siendo tres");

// Un dedo que pulsa dos teclas juntas y se detiene: eso parecia maquina y le borraba lo
// escrito, y despues seguia escribiendo y mandaba la segunda mitad como si fuera el codigo.
let rafaga = rafagaNueva();
let paso = anotarCaracter(rafaga, { largo: 1, ahora: 1000, conFoco: false });
paso = anotarCaracter(paso.rafaga, { largo: 2, ahora: 1010, conFoco: false });
check(
  alSilencio(paso.rafaga, 2) === "borrar",
  "dos teclas juntas y nada mas se dan por ruido del lector",
);
paso = anotarCaracter(paso.rafaga, { largo: 3, ahora: 1400, conFoco: false });
check(
  paso.esperar === MS_A_MANO,
  "y en cuanto aparece un hueco de dedo, vuelve a ser de dedo",
);
check(
  alSilencio(paso.rafaga, 7) === "mandar",
  "con el largo hecho, se manda lo que haya",
);
