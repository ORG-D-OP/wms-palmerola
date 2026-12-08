'use client'

import dynamic from 'next/dynamic'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Icon } from './icon'
import { CAMPO, ETIQUETA } from './campos'
import { useHayCamara } from './hay-camara'
import type { FormatoDeCampo } from '@/lib/warehouse/codigo'

const Camara = dynamic(() => import('./camara').then((m) => m.Camara), { ssr: false })

/**
 * Cuánto se espera, después del último carácter, para dar el código por completo.
 *
 * Un lector teclea todo el código de corrido; este silencio es el final de la ráfaga. Hace
 * falta porque muchos lectores salen de fábrica sin sufijo Enter y nadie va a configurar
 * treinta aparatos uno por uno.
 */
const MS_PARA_CERRAR = 250

/** Por debajo de esto no se cierra solo: una ráfaga de dos letras es ruido, no un código. */
const LARGO_MINIMO = 3

/**
 * Más rápido que esto entre un carácter y el siguiente no lo escribe un dedo.
 *
 * Sólo se mide cuando el campo tiene el foco, que es el único caso en que puede haber alguien
 * escribiendo a mano. Sin foco no se mide nada: ahí todo lo que llega es del lector, venga
 * rápido o venga lento, que hay lectores Bluetooth que teclean despacio.
 */
const MS_DE_MAQUINA = 60

/** Teclas con las que un lector cierra el código, cuando viene configurado para mandar algo. */
const CIERRES = ['Enter', 'Tab']

/**
 * Qué campo se queda con el escaneo cuando hay dos en pantalla.
 *
 * El último que apareció es el que está preguntando, así que es el que escucha; si se cierra,
 * el de abajo vuelve a quedar listo.
 */
const armados: symbol[] = []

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
 * Y el cierre del código no se adivina, se reparte según quién esté escribiendo:
 *
 * - **Sin foco sólo escribe el lector**, así que cierra con Enter o con el silencio.
 * - **Con el foco puesto** cierra con Enter, y con el silencio **sólo si la ráfaga entera vino
 *   a velocidad de máquina**. Tecleando a mano no se cierra ni se borra nada: antes el
 *   silencio corría igual y cada pausa dejaba el campo en blanco.
 *
 * `formato` solo limita a la camara: ahi el operario apunta a una hoja con varios codigos
 * y no elige cual lee. El laser y el teclado quedan libres, que es lo que hace falta
 * mientras los codigos impresos se esten corrigiendo.
 *
 * `digitos` es para el campo que sabe de antemano cuántos números lleva lo que entra —hoy el
 * marchamo, que son seis—. Sube el teclado numérico y **al dedo** no le deja teclear ni una
 * letra ni un dígito de más. Al lector no se le recorta nada a propósito: si lo que entró
 * trae trece números o trae letras, se manda entero y el servidor dice qué trae. Recortarlo
 * aquí sería guardar un número que nadie escaneó, que es peor que un error en pantalla.
 */
export function ScanInput({
  label,
  disabled,
  onScan,
  formato,
  digitos,
}: {
  label: string
  disabled: boolean
  onScan: (code: string) => void
  formato?: FormatoDeCampo
  /** Cuántos números lleva, cuando se sabe: limita lo que se teclea a mano, no lo escaneado. */
  digitos?: number
}) {
  const campo = useRef<HTMLInputElement>(null)
  const espera = useRef(0)
  /** De la ráfaga que se está escribiendo: cuánto llevaba, cuándo llegó y si es de máquina. */
  const largo = useRef(0)
  const ultimo = useRef(0)
  const deMaquina = useRef(false)
  const hayCamara = useHayCamara()
  const [camara, setCamara] = useState(false)

  const alEscanear = useRef(onScan)
  useEffect(() => {
    alEscanear.current = onScan
  })

  const limpiar = useCallback(() => {
    window.clearTimeout(espera.current)
    largo.current = 0
    deMaquina.current = false
    if (campo.current) campo.current.value = ''
  }, [])

  /** Mandar lo que haya: esto es lo que hace un Enter, venga del lector o del dedo. */
  const mandar = useCallback(() => {
    const codigo = campo.current?.value.trim() ?? ''
    limpiar()
    if (codigo) alEscanear.current(codigo)
  }, [limpiar])

  /** Y esto es el cierre solo, cuando el texto deja de llegar. Pide código de verdad. */
  const cerrarSolo = useCallback(() => {
    if ((campo.current?.value.trim().length ?? 0) < LARGO_MINIMO) return limpiar()
    mandar()
  }, [limpiar, mandar])

  /**
   * Un carácter más en el campo: decide de quién es la ráfaga y arma o desarma el cierre.
   *
   * Se mide sobre el valor del campo y no sobre las teclas porque el teclado de Android no
   * dice qué tecla fue —manda `Unidentified`— y el lector que escribe como un teclado del
   * sistema no manda ninguna: mete el código entero de un golpe, y ese salto es la firma que
   * lo delata.
   */
  const anotar = useCallback(() => {
    const valor = campo.current?.value ?? ''
    const ahora = performance.now()
    const salto = valor.length - largo.current

    if (document.activeElement !== campo.current) {
      deMaquina.current = true
    } else if (largo.current === 0) {
      deMaquina.current = salto >= LARGO_MINIMO
    } else if (ahora - ultimo.current > MS_DE_MAQUINA) {
      // Un hueco de dedo en cualquier punto de la ráfaga la vuelve de dedo para siempre: el
      // precio de equivocarse hacia el lector es borrarle lo que estaba escribiendo.
      deMaquina.current = false
    }

    largo.current = valor.length
    ultimo.current = ahora

    window.clearTimeout(espera.current)
    if (deMaquina.current) espera.current = window.setTimeout(cerrarSolo, MS_PARA_CERRAR)
  }, [cerrarSolo])

  // Las teclas del lector se oyen en la ventana, que es donde caen cuando el campo no tiene
  // el foco: así el lector funciona sin que nadie toque nada y sin subir el teclado.
  useEffect(() => {
    if (camara || disabled) return

    const turno = Symbol('escaneo')
    armados.push(turno)

    const alTeclear = (e: KeyboardEvent) => {
      if (armados[armados.length - 1] !== turno) return
      // Con el foco puesto las teclas ya llegan al campo; recogerlas aquí las duplicaría.
      if (document.activeElement === campo.current) return
      if ((e.target as HTMLElement | null)?.closest('input, textarea, select, [contenteditable]'))
        return

      if (CIERRES.includes(e.key)) {
        e.preventDefault()
        mandar()
        return
      }
      if (e.key.length !== 1 || e.ctrlKey || e.altKey || e.metaKey) return

      const caja = campo.current
      if (!caja) return
      caja.value += e.key
      anotar()
    }

    window.addEventListener('keydown', alTeclear)
    return () => {
      window.removeEventListener('keydown', alTeclear)
      armados.splice(armados.indexOf(turno), 1)
    }
  }, [camara, disabled, anotar, mandar])

  useEffect(() => () => window.clearTimeout(espera.current), [])

  function recibirDeCamara(codigo: string) {
    setCamara(false)
    limpiar()
    onScan(codigo)
  }

  return (
    <label className="flex flex-col gap-1.5">
      <span className={ETIQUETA}>{label}</span>
      <span className="relative flex items-center">
        <Icon name="barcode_scanner" className="pointer-events-none absolute left-3 text-azul/40" />
        <input
          ref={campo}
          disabled={disabled}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="characters"
          spellCheck={false}
          enterKeyHint="search"
          inputMode={digitos ? 'numeric' : undefined}
          maxLength={digitos}
          placeholder="Escanea o escribe"
          className={`${CAMPO} pl-12 tabular-nums ${hayCamara ? 'pr-14' : ''}`}
          onInput={anotar}
          onKeyDown={(e) => {
            if (CIERRES.includes(e.key)) {
              e.preventDefault()
              mandar()
              return
            }
            // Una letra en un campo de números es un dedo equivocado, no un código: no entra.
            // Esto sólo vale para el dedo; el lector escribe por `window` y ahí no se filtra.
            if (digitos && e.key.length === 1 && !/[0-9]/.test(e.key) && !e.ctrlKey && !e.metaKey)
              e.preventDefault()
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
        <Camara onLeer={recibirDeCamara} onCerrar={() => setCamara(false)} formato={formato} />
      )}
    </label>
  )
}
