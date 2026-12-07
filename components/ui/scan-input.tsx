"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "./icon";
import { CAMPO, ETIQUETA } from "./campos";
import { useHayCamara } from "./hay-camara";
import type { FormatoDeCampo } from "@/lib/warehouse/codigo";
import {
  alSilencio,
  anotarCaracter,
  rafagaNueva,
  type Rafaga,
} from "@/lib/warehouse/rafaga";

const Camara = dynamic(() => import("./camara").then((m) => m.Camara), {
  ssr: false,
});

/** Teclas con las que un lector cierra el código, cuando viene configurado para mandar algo. */
const CIERRES = ["Enter", "Tab"];

/**
 * Qué campo se queda con el escaneo cuando hay dos en pantalla.
 *
 * El último que apareció es el que está preguntando, así que es el que escucha; si se cierra,
 * el de abajo vuelve a quedar listo.
 */
const armados: symbol[] = [];

/**
 * Campo de escaneo. Va fuera de cualquier render: si se declara dentro, React lo
 * recrea en cada actualizacion y el campo pierde el foco.
 *
 * **Es un campo de texto normal y corriente, y eso es a propósito.** Un campo normal es lo
 * único que funciona con todos los lectores: el de láser que teclea, el Bluetooth que teclea
 * despacio y el de los aparatos Android, que no manda teclas sino que escribe en el campo
 * como si fuera un teclado del sistema. Por eso no se le dice `inputMode="none"` al navegador
 * —eso deja fuera al tercero— y por eso el valor no lo maneja React: a un campo controlado el
 * lector le mete el texto y React se lo quita en el mismo parpadeo, y el operario ve el campo
 * vacío. Lo escaneado vive en el DOM y se lee de ahí cuando hay que mandarlo.
 *
 * **El campo no pide el foco nunca.** Al entrar a la pantalla no hay cursor en ninguna parte,
 * así que en un teléfono el teclado no sube ni tapa media pantalla: sube cuando el operario
 * toca el campo, porque quiere escribir. El lector no necesita el foco para nada —sus teclas
 * se oyen en `window` y se escriben aquí igual—, y el único que sí lo necesita es el lector
 * que escribe como un teclado del sistema: en ese aparato se toca el campo una vez.
 *
 * Y el cierre del código no se adivina ni se da por hecho: se mide la velocidad de la ráfaga,
 * y eso vive aparte en `lib/warehouse/rafaga.ts`, con sus propias pruebas. Lo de aquí es
 * dónde caen las teclas y qué se hace con el campo; de quién son, lo dice ese módulo.
 *
 * Enter cierra siempre, con foco y sin él. Es la salida de quien no quiere esperar el silencio.
 *
 * `formato` solo limita a la camara: ahi el operario apunta a una hoja con varios codigos
 * y no elige cual lee. El laser y el teclado quedan libres, que es lo que hace falta
 * mientras los codigos impresos se esten corrigiendo.
 */
export function ScanInput({
  label,
  disabled,
  onScan,
  formato,
}: {
  label: string;
  disabled: boolean;
  onScan: (code: string) => void;
  formato?: FormatoDeCampo;
}) {
  const campo = useRef<HTMLInputElement>(null);
  const espera = useRef(0);
  /** La ráfaga que se está escribiendo. Quién la escribe y cómo se cierra lo dice `rafaga.ts`. */
  const rafaga = useRef<Rafaga>(rafagaNueva());
  const hayCamara = useHayCamara();
  const [camara, setCamara] = useState(false);

  const alEscanear = useRef(onScan);
  useEffect(() => {
    alEscanear.current = onScan;
  });

  const limpiar = useCallback(() => {
    window.clearTimeout(espera.current);
    rafaga.current = rafagaNueva();
    if (campo.current) campo.current.value = "";
  }, []);

  /** Mandar lo que haya: esto es lo que hace un Enter, venga del lector o del dedo. */
  const mandar = useCallback(() => {
    const codigo = campo.current?.value.trim() ?? "";
    limpiar();
    if (codigo) alEscanear.current(codigo);
  }, [limpiar]);

  /** Y esto es el cierre solo, cuando el texto deja de llegar. */
  const cerrarSolo = useCallback(() => {
    const largo = campo.current?.value.trim().length ?? 0;
    const que = alSilencio(rafaga.current, largo);
    if (que === "mandar") return mandar();
    if (que === "borrar") return limpiar();
    // Y «esperar» es no hacer nada: hay alguien escribiendo y todavía va corto.
  }, [limpiar, mandar]);

  /** Un carácter más en el campo: rearma el cierre, o lo desarma si ahora manda el dedo. */
  const anotar = useCallback(() => {
    const { rafaga: siguiente, esperar } = anotarCaracter(rafaga.current, {
      largo: campo.current?.value.length ?? 0,
      ahora: performance.now(),
      conFoco: document.activeElement === campo.current,
    });
    rafaga.current = siguiente;

    window.clearTimeout(espera.current);
    if (esperar !== null)
      espera.current = window.setTimeout(cerrarSolo, esperar);
  }, [cerrarSolo]);

  // Las teclas del lector se oyen en la ventana, que es donde caen cuando el campo no tiene
  // el foco: así el lector funciona sin que nadie toque nada y sin subir el teclado.
  useEffect(() => {
    if (camara || disabled) return;

    const turno = Symbol("escaneo");
    armados.push(turno);

    const alTeclear = (e: KeyboardEvent) => {
      if (armados[armados.length - 1] !== turno) return;
      // Con el foco puesto las teclas ya llegan al campo; recogerlas aquí las duplicaría.
      if (document.activeElement === campo.current) return;
      if (
        (e.target as HTMLElement | null)?.closest(
          "input, textarea, select, [contenteditable]",
        )
      )
        return;

      if (CIERRES.includes(e.key)) {
        e.preventDefault();
        mandar();
        return;
      }
      if (e.key.length !== 1 || e.ctrlKey || e.altKey || e.metaKey) return;

      const caja = campo.current;
      if (!caja) return;
      caja.value += e.key;
      anotar();
    };

    window.addEventListener("keydown", alTeclear);
    return () => {
      window.removeEventListener("keydown", alTeclear);
      armados.splice(armados.indexOf(turno), 1);
    };
  }, [camara, disabled, anotar, mandar]);

  useEffect(() => () => window.clearTimeout(espera.current), []);

  function recibirDeCamara(codigo: string) {
    setCamara(false);
    limpiar();
    onScan(codigo);
  }

  return (
    <label className="flex flex-col gap-1.5">
      <span className={ETIQUETA}>{label}</span>
      <span className="relative flex items-center">
        <Icon
          name="barcode_scanner"
          className="pointer-events-none absolute left-3 text-azul/40"
        />
        <input
          ref={campo}
          disabled={disabled}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="characters"
          spellCheck={false}
          enterKeyHint="search"
          placeholder="Escanea o escribe"
          className={`${CAMPO} pl-12 tabular-nums ${hayCamara ? "pr-14" : ""}`}
          onInput={anotar}
          onKeyDown={(e) => {
            if (!CIERRES.includes(e.key)) return;
            e.preventDefault();
            mandar();
          }}
        />
        {hayCamara && (
          <button
            type="button"
            onClick={() => setCamara(true)}
            disabled={disabled}
            aria-label="Escanear con la cámara"
            className="absolute right-2 flex h-10 w-10 items-center justify-center rounded-lg bg-azul-08 text-azul hover:bg-azul-15 disabled:opacity-50"
          >
            <Icon name="photo_camera" />
          </button>
        )}
      </span>
      {camara && (
        <Camara
          onLeer={recibirDeCamara}
          onCerrar={() => setCamara(false)}
          formato={formato}
        />
      )}
    </label>
  );
}
