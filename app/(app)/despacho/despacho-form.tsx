'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { ScanInput } from '@/components/ui/scan-input'
import { Aviso, Logro } from '@/components/ui/feedback'
import { Icon } from '@/components/ui/icon'
import { BOTON, BOTON_SUAVE, CAMPO, ETIQUETA } from '@/components/ui/campos'
import { ESTADO } from './estado'
import {
  abrirDeLaLista,
  abrirEnAnden,
  buscarDespacho,
  cambiarMarchamo,
  camionesEnDespacho,
  chequear,
  corregirCantidad,
  despachar,
  ponerMarchamo,
  quitarMarchamo,
  recargarDespacho,
  volverARepartir,
  type Camion,
  type EnDespacho,
  type Producto,
} from './actions'
import { Marchamos } from '@/components/marchamos'
import { CamionesDelAnden } from './camiones-del-anden'
import { cambiarAnden } from '../turno/actions'
import { plural } from '@/lib/plural'
import { desglose, textoCajas } from '@/lib/cajas'
import { nombrePosicion } from '@/lib/posiciones'

/**
 * Despachar un camión: la hoja, convertida en lista de chequeo.
 *
 * El escaneo del tabulado abre el camión y reparte el surtido. A partir de ahí la pantalla
 * es la hoja: todas las líneas con su cantidad, y el chequeador va escaneando lo que sube.
 * Lo escaneado queda en verde; lo que no alcanzó la bodega queda señalado como faltante
 * desde el primer momento, sin esperar a que alguien lo descubra en el andén.
 *
 * El escaneo da por buena toda la cantidad que bajó, porque ése es el caso normal, y la deja
 * corregible mientras el camión no haya salido: chequear es comprobar la cantidad, y nadie
 * cuenta bien a la primera con un camión esperando. Lo que el chequeador deje escrito es lo
 * que sale; lo que no subió se queda en el andén.
 *
 * El camión se puede cerrar incompleto, porque un camión que tiene que salir sale, pero eso
 * pide una razón: un faltante que nadie escribió es un descuadre que aparece la semana que
 * viene sin dueño.
 *
 * Y el chequeo es de uno: el que sube el producto no es el que lo comprueba. Quien no chequea
 * ve la hoja entera —la necesita para saber qué cargar— pero sin la caja de escaneo.
 */
export function DespachoForm({
  deAnden,
  enCurso,
  abiertos,
  falloLista,
  anden: andenInicial,
  andenes,
}: {
  /** Si esta persona es la que chequea el andén: marca líneas, corrige cantidades y cierra. */
  deAnden: boolean
  /** El camión que esta persona dejó a medias, para marcarlo en la lista de su andén. */
  enCurso: string | null
  /** Los camiones abiertos en todos los andenes, que es de donde sale la lista. */
  abiertos: EnDespacho[]
  /** Si la lista no se pudo traer. Se dice: un andén vacío y una consulta rota no son lo mismo. */
  falloLista: string | null
  /** El andén del turno. Es el que viene primero cuando hay que elegir. */
  anden: string | null
  /** Los andenes de carga, para preguntar en cuál está el camión que se acaba de escanear. */
  andenes: string[]
}) {
  const [camion, setCamion] = useState<Camion | null>(null)
  /**
   * El andén y su lista viven aquí porque se cambian sin salir de la pantalla: pasarse de
   * andén es un botón, y lo que hay en cada uno cambia mientras uno mira.
   */
  const [anden, setAnden] = useState(andenInicial)
  const [camiones, setCamiones] = useState(abiertos)
  const [fallo, setFallo] = useState(falloLista)
  const [aviso, setAviso] = useState('')
  /**
   * La respuesta al escaneo va pegada al escaneo, y no al final de la pantalla.
   *
   * Visto a clic: escaneé un producto que todavía no estaba surtido y la negativa salió
   * veinticinco mil caracteres más abajo, debajo de la hoja entera y de los botones. Desde el
   * andén parecía que el escaneo no había hecho nada.
   */
  const [errorEscaneo, setErrorEscaneo] = useState('')
  const [error, setError] = useState('')
  const [verLista, setVerLista] = useState(false)
  /** El andén al que ya se pasó en esta pantalla, para no volver a ofrecérselo. */
  const [movido, setMovido] = useState<{ anden: string; liberadas: number } | null>(null)
  const [cerrandoCorto, setCerrandoCorto] = useState(false)
  const [cerrando, setCerrando] = useState(false)
  const [pending, empezar] = useTransition()
  const router = useRouter()

  function resolver(respuesta: Awaited<ReturnType<typeof buscarDespacho>>) {
    if (respuesta.ok) {
      setCamion(respuesta.camion)
      setError('')
    } else {
      setError(respuesta.error)
    }
  }

  /** Volver a la lista del andén: lo que se ve al entrar y después de cerrar un camión. */
  const volverALaLista = () =>
    empezar(async () => {
      setCamion(null)
      setError('')
      setErrorEscaneo('')
      setAviso('')
      const lista = await camionesEnDespacho()
      setCamiones(lista.camiones)
      setFallo(lista.error)
    })

  /**
   * Pasarse de andén, de verdad y no sólo en la vista.
   *
   * Cambia el andén del turno, que es lo que decide qué cola de trabajo le toca y dónde lo
   * busca el jefe. Y suelta a la cola del andén que deja las tareas que había tomado y no
   * empezó: si se va, eso no puede quedar reservado para alguien que ya no está ahí.
   */
  const pasarseA = (donde: string) =>
    empezar(async () => {
      const res = await cambiarAnden(donde)
      if (!res.ok) return setError(res.error)
      setAnden(donde)
      setMovido({ anden: donde, liberadas: res.liberadas })
      setError('')
      const lista = await camionesEnDespacho()
      setCamiones(lista.camiones)
      setFallo(lista.error)
    })

  if (!camion) {
    return (
      <div className="flex flex-col gap-6">
        {/*
          Que la lista no se haya podido traer se dice, y se dice arriba. Con la 0159 sin
          aplicar esto devolvia una lista vacia y el anden con su camion abierto decia «no hay
          ninguno»: una pantalla que miente es peor que una que se queja.
        */}
        {fallo ? <Aviso>No pude traer los camiones del andén: {fallo}</Aviso> : null}
        <CamionesDelAnden
          andenes={andenes}
          anden={anden}
          camiones={camiones}
          abierto={enCurso}
          pending={pending}
          onAnden={pasarseA}
          onAbrir={(id) => empezar(async () => resolver(await abrirDeLaLista(id)))}
        />

        {movido ? (
          <p className="text-sm text-azul/60">
            Estás en {nombrePosicion(movido.anden)}.
            {movido.liberadas > 0
              ? ` ${plural(movido.liberadas, 'tarea', 'tareas')} sin empezar ${
                  movido.liberadas === 1 ? 'volvió' : 'volvieron'
                } a la cola del andén que dejaste.`
              : ''}
          </p>
        ) : null}

        <div className="flex flex-col gap-2 border-t border-borde pt-5">
          <ScanInput
            label="O escanea el código de la hoja de despacho"
            disabled={pending}
            onScan={(codigo) => empezar(async () => resolver(await buscarDespacho(codigo)))}
            formato="transporte"
          />
          <p className="text-sm text-azul/60">
            El código de barras de la hoja es el número de transporte, y también sirve el
            número de entrega de cualquiera de las paradas. Si el mismo camión trae varias
            hojas, se abren todas juntas: no importa cuál tengas en la mano. Al escanearla se
            reparte el surtido entre los que estén en el andén.
          </p>
        </div>

        {error ? <Aviso>{error}</Aviso> : null}
      </div>
    )
  }

  /**
   * El camión que vino de un Excel de SAP no trae andén, y sin andén no se reparte nada. Se
   * pregunta aquí, que es donde la persona lo está viendo: el camión está delante de ella.
   */
  if (camion.estado === 'DRAFT') {
    return (
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-1 rounded-2xl border border-borde p-4">
          <span className="text-lg tabular-nums">{camion.transporte ?? camion.code}</span>
          <p className="text-sm text-azul/60">
            {camion.cliente ?? 'sin cliente'} · {plural(camion.lineas, 'línea', 'líneas')}
          </p>
        </div>

        <p className="text-sm text-azul/60">
          ¿En qué andén está este camión? SAP no lo dice. Al elegirlo se reparte el surtido
          entre los que estén ahí.
        </p>

        {/*
          El del turno primero y marcado: casi siempre es ése, y en una fila de botones
          iguales el de uno no se encuentra de un vistazo. Son los andenes de carga, que hoy
          son ocho de los diecisiete activos.
        */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[...andenes]
            .sort((a, b) => Number(b === anden) - Number(a === anden))
            .map((donde) => (
              <button
                key={donde}
                type="button"
                disabled={pending}
                onClick={() => empezar(async () => resolver(await abrirEnAnden(camion.id, donde)))}
                className={donde === anden ? BOTON : BOTON_SUAVE}
              >
                {nombrePosicion(donde)}
              </button>
            ))}
        </div>

        {error ? <Aviso>{error}</Aviso> : null}

        <button type="button" onClick={() => setCamion(null)} className={BOTON_SUAVE}>
          Otro camión
        </button>
      </div>
    )
  }

  const despachado = camion.estado === 'SHIPPED'
  const chequeadas = camion.detalle.filter((p) => p.chequeada).length
  const faltantes = camion.detalle.filter((p) => p.apartado < p.pedido)
  const completo = chequeadas === camion.detalle.length && camion.pendientes === 0
  /**
   * Y si alguna línea sale por debajo de lo que pedía, el camión va corto aunque esté todo
   * chequeado: es justo lo que pasa cuando el chequeador baja una cantidad. Eso pide razón.
   */
  const corto = camion.detalle.some((p) => (p.arriba ?? p.surtido) < p.pedido)
  /**
   * Y sin marchamos no sale, ni completo ni corto ni forzado.
   *
   * La base lo rechaza igual —es un disparador, no una regla de pantalla—, pero el botón se
   * apaga y lo dice: estrellar al chequeador contra un error cuando la pantalla ya sabía que
   * faltaba es lo mismo que no avisarle.
   */
  const sinMarchamos = camion.marchamos.length === 0

  /**
   * Volver a intentar el reparto de lo que la bodega no tenía al abrir el camión.
   *
   * No se hace solo: reparte sobre lo que haya **ahora**, y hacerlo a espaldas de nadie cada
   * vez que se repinta la hoja iría apartando pallets que otro camión puede estar esperando.
   * Lo pide quien está en el andén y sabe que el producto ya llegó.
   */
  const repartirDeNuevo = () =>
    empezar(async () => {
      setAviso('')
      const res = await volverARepartir(camion.id)
      if (!res.ok) return setError(res.error)
      setCamion(res.camion)
      setError('')
      setAviso(res.aviso)
    })

  const marcar = (codigo: string) =>
    empezar(async () => {
      const res = await chequear(camion.id, codigo)
      if (!res.ok) {
        setAviso('')
        return setErrorEscaneo(res.error)
      }
      setCamion(res.camion)
      setAviso(res.aviso)
      setErrorEscaneo('')
      setError('')
    })

  const anotarMarchamo = (codigo: string) =>
    empezar(async () => {
      const res = await ponerMarchamo(camion.id, codigo)
      if (!res.ok) {
        setAviso('')
        return setErrorEscaneo(res.error)
      }
      setCamion(res.camion)
      setAviso(res.aviso)
      setErrorEscaneo('')
      setError('')
    })

  const corregirMarchamo = (viejo: string, nuevo: string) =>
    empezar(async () => {
      const res = await cambiarMarchamo(camion.id, viejo, nuevo)
      if (!res.ok) return setError(res.error)
      setCamion(res.camion)
      setAviso(res.aviso)
      setError('')
    })

  const sacarMarchamo = (codigo: string) =>
    empezar(async () => {
      const res = await quitarMarchamo(camion.id, codigo)
      if (!res.ok) return setError(res.error)
      setCamion(res.camion)
      setAviso('')
      setError('')
    })

  /**
   * Y el botón dice lo que está pasando de verdad. La transición es una sola para toda la
   * pantalla, así que mientras el chequeador escaneaba una caja el botón de cerrar ponía
   * «Despachando...»: visto a clic, y es de las cosas que asustan en un andén.
   */
  const cerrar = (nota?: string) =>
    empezar(async () => {
      setCerrando(true)
      const res = await despachar(camion.id, nota)
      setCerrando(false)
      if (!res.ok) return setError(res.error)
      setCamion(res.camion)
      setCerrandoCorto(false)
      setAviso('')
      setErrorEscaneo('')
      setError('')
    })

  /**
   * Igual que en Ingreso: abrir la hoja del camión no es estar en su andén, y hasta que la
   * persona diga que sí se pasa no se marca nada. El camión sin andén no tiene qué confirmar.
   */
  const enElAnden =
    !camion.anden || anden === camion.anden || movido?.anden === camion.anden

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-1 rounded-2xl border border-borde p-4">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-lg tabular-nums">{camion.transporte ?? camion.code}</span>
          <span className="shrink-0 rounded-md bg-azul-08 px-2 py-1 text-xs">
            {ESTADO[camion.estado as keyof typeof ESTADO] ?? camion.estado}
          </span>
        </div>
        <p className="text-sm text-azul/60">
          {camion.cliente ?? 'sin cliente'} ·{' '}
          {camion.anden ? nombrePosicion(camion.anden) : 'sin andén'} ·{' '}
          {plural(camion.lineas, 'línea', 'líneas')}
        </p>
        {camion.entregas.length > 0 ? (
          <p className="text-sm text-azul/60">Documentos: {camion.entregas.join(', ')}</p>
        ) : null}
      </div>

      {/*
        El andén del camión y el andén del turno son dos cosas, y se veían como una.

        Escoger el andén aquí le pone andén **al camión**; dónde está parada la persona lo
        dice su turno, y eso es lo que la barra de arriba enseña. Así que el que metió el
        camión en el andén 1 seguía leyendo «Andén 13» en su pantalla, que es donde descargó
        esta mañana, y la contradicción no la explicaba nadie.

        Se le dice y se le ofrece pasarse, como en Ingreso: el andén del turno decide qué cola
        le da trabajo, y moverlo callando le mete un filtro que no pidió.
      */}
      {!enElAnden ? (
        <div className="flex flex-col gap-2 rounded-xl bg-celeste/15 p-3 text-sm">
          <p>
            Este camión carga en {nombrePosicion(camion.anden)}
            {anden
              ? `, y tu turno está en ${nombrePosicion(anden)}.`
              : ', y tú trabajas en toda la bodega.'}{' '}
            ¿Te paso a {nombrePosicion(camion.anden)}?
          </p>
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              empezar(async () => {
                const res = await cambiarAnden(camion.anden!)
                if (!res.ok) return setError(res.error)
                setMovido({ anden: camion.anden!, liberadas: res.liberadas })
                setError('')
                // La pastilla del andén vive en el armazón y no se repinta sola: ver Ingreso.
                router.refresh()
              })
            }
            className={`${BOTON_SUAVE} self-start`}
          >
            {pending ? 'Pasando...' : `Sí, pásame a ${nombrePosicion(camion.anden)}`}
          </button>
        </div>
      ) : null}

      {movido ? (
        <p className="text-sm text-azul/60">
          Estás en {nombrePosicion(movido.anden)}.
          {movido.liberadas > 0
            ? ` ${plural(movido.liberadas, 'tarea', 'tareas')} sin empezar ${
                movido.liberadas === 1 ? 'volvió' : 'volvieron'
              } a la cola del andén que dejaste.`
            : ''}
        </p>
      ) : null}

      {despachado ? (
        <Logro>El camión salió. No queda nada por hacer con esta hoja.</Logro>
      ) : deAnden ? (
        <>
          <ScanInput
            label="Escanea lo que va subiendo al camión"
            disabled={pending || !enElAnden}
            onScan={marcar}
          />
          {aviso ? <Logro>{aviso}</Logro> : null}
          {errorEscaneo ? <Aviso>{errorEscaneo}</Aviso> : null}
        </>
      ) : (
        <p className="text-sm text-azul/60">
          Ésta es la hoja del camión: carga lo que dice. Chequearla es del chequeador del
          andén, que es quien compara lo que sube contra el papel.
        </p>
      )}

      <div className="flex flex-col gap-2">
        <p className="text-sm text-azul/60">
          {chequeadas} de{' '}
          {plural(camion.detalle.length, 'producto chequeado', 'productos chequeados')}
          {faltantes.length > 0 ? ` · ${faltantes.length} sin producto suficiente` : ''}
        </p>
        {/*
          Lo que faltó no se reparte solo. El reparto corre al abrir el camión y nunca más, así
          que el producto que llega después —reabastecida la cara, reordenado un pallet— se
          queda a la vista sin que nadie lo mande a traer, y el camión sale corto con producto
          en bodega. Aquí y no en otro sitio: lo pide el que está en el andén.
        */}
        {!despachado && faltantes.length > 0 ? (
          <button
            type="button"
            disabled={pending}
            onClick={repartirDeNuevo}
            className={`${BOTON_SUAVE} self-start`}
          >
            {pending ? 'Repartiendo...' : 'Buscar otra vez lo que falta'}
          </button>
        ) : null}
        {/*
          Cómo va el camión, de un vistazo y desde lejos. Con doscientas líneas, contar
          palomitas no es una respuesta.
        */}
        <div
          className="h-2 overflow-hidden rounded-full bg-azul-08"
          role="progressbar"
          aria-valuenow={chequeadas}
          aria-valuemax={camion.detalle.length}
        >
          <div
            className="h-full bg-[var(--verde)] transition-[width]"
            style={{ width: `${porciento(chequeadas, camion.detalle.length)}%` }}
          />
        </div>
      </div>

      {/*
        La hoja entera se esconde. Un camión de doscientas cincuenta líneas dejaba la caja de
        escaneo fuera de la pantalla a la primera pasada de dedo, y lo que el chequeador hace
        todo el rato es escanear.
      */}
      <button
        type="button"
        onClick={() => setVerLista(!verLista)}
        className="flex items-center gap-1.5 self-start text-sm text-azul/60 underline"
      >
        <Icon name={verLista ? 'expand_less' : 'expand_more'} className="!text-[18px]" />
        {verLista
          ? 'Ocultar la hoja'
          : `Ver la hoja: ${camion.detalle.length - chequeadas} sin chequear`}
      </button>

      <ul className={`flex-col divide-y divide-borde ${verLista ? 'flex' : 'hidden'}`}>
        {camion.detalle.map((l) => (
          <Renglon
            key={l.sku}
            linea={l}
            editable={!despachado && deAnden}
            onCorregir={(unidades) =>
              empezar(async () => {
                const res = await corregirCantidad(camion.id, l.sku, unidades)
                if (!res.ok) return setError(res.error)
                setCamion(res.camion)
                // Lo que llega ya viene en unidades, sumadas las cajas y las sueltas: volver a
                // multiplicarlo por el corrugado decía dieciocho cajas donde subieron tres.
                setAviso(`${l.name}: ${textoCajas(unidades, l.porCaja)} arriba.`)
                setErrorEscaneo('')
                setError('')
              })
            }
          />
        ))}
      </ul>

      {/*
        Los marchamos, entre la hoja y el botón de cerrar, que es donde pasan: terminó de
        chequear, los pone y cierra.

        **Sale por los dos caminos a propósito.** El camión completo los pide aquí, y el que se
        cierra sin todo los pide dentro de su propio formulario: si sólo apareciera cuando está
        todo chequeado, el chequeador que tiene que sacar un camión corto se quedaría con un
        camión que la base no le deja cerrar y ninguna caja donde anotar el marchamo. Eso era un
        camino cerrado, y lo preguntó José antes de que yo lo escribiera.

        Y una vez puestos se quedan a la vista, para poder quitar uno mal tecleado y para que el
        camión que ya salió siga diciendo con qué se cerró.
      */}
      {completo || cerrandoCorto || camion.marchamos.length > 0 ? (
        <Marchamos
          marchamos={camion.marchamos}
          editable={!despachado && deAnden && enElAnden}
          obligatorio
          pending={pending}
          onPoner={anotarMarchamo}
          onCambiar={corregirMarchamo}
          onQuitar={sacarMarchamo}
        />
      ) : null}

      {!despachado && deAnden ? (
        cerrandoCorto ? (
          <form
            action={(datos) => cerrar(String(datos.get('nota') ?? ''))}
            className="flex flex-col gap-3 rounded-2xl border border-borde p-4"
          >
            <label className="flex flex-col gap-1.5">
              <span className={ETIQUETA}>¿Por qué sale sin todo?</span>
              <input
                name="nota"
                required
                maxLength={200}
                autoFocus
                placeholder="No había producto y el cliente lo recibe así"
                className={CAMPO}
              />
            </label>
            <p className="text-sm text-azul/60">
              Lo que quedó apartado y sin surtir se suelta para otro camión, y la razón queda
              guardada en la hoja.
            </p>
            {sinMarchamos ? (
              <p className="text-sm text-azul/60">
                Y falta anotar el marchamo, ahí arriba: sin eso el camión no sale, salga
                completo o corto.
              </p>
            ) : null}
            <button type="submit" disabled={pending || sinMarchamos} className={BOTON}>
              {cerrando ? 'Cerrando...' : 'Cerrar el camión así'}
            </button>
            <button type="button" onClick={() => setCerrandoCorto(false)} className={BOTON_SUAVE}>
              Mejor no
            </button>
          </form>
        ) : (
          <div className="flex flex-col gap-3">
            <button
              type="button"
              disabled={pending || !completo || sinMarchamos}
              onClick={() => (corto ? setCerrandoCorto(true) : cerrar())}
              className={BOTON}
            >
              {cerrando ? 'Despachando...' : 'Marcar camión despachado'}
            </button>
            {!completo ? (
              <>
                <p className="text-sm text-azul/60">
                  {camion.pendientes > 0
                    ? `${camion.pendientes === 1 ? 'Queda' : 'Quedan'} ${plural(camion.pendientes, 'tarea de surtido abierta', 'tareas de surtido abiertas')}.`
                    : 'Falta chequear líneas.'}{' '}
                  El camión se cierra cuando esté todo arriba.
                </p>
                <button
                  type="button"
                  onClick={() => setCerrandoCorto(true)}
                  className={BOTON_SUAVE}
                >
                  Cerrarlo igual, sin todo
                </button>
              </>
            ) : null}
            {completo && sinMarchamos ? (
              <p className="text-sm text-azul/60">
                Falta anotar el marchamo con que se cierra el camión.
              </p>
            ) : null}
            {completo && corto ? (
              <p className="text-sm text-azul/60">
                Alguna línea sale con menos de lo que pedía. Al cerrarlo hay que decir por qué.
              </p>
            ) : null}
          </div>
        )
      ) : null}

      {!despachado && !deAnden && completo ? (
        <p className="text-sm text-azul/60">
          Ya está todo arriba. El camión lo cierra el chequeador con la hoja en la mano.
        </p>
      ) : null}

      <div className="flex gap-3">
        <button
          type="button"
          disabled={pending}
          onClick={() => empezar(async () => resolver(await recargarDespacho(camion.id)))}
          className={BOTON_SUAVE}
        >
          <Icon name="refresh" />
          Actualizar
        </button>
        <button type="button" disabled={pending} onClick={volverALaLista} className={BOTON_SUAVE}>
          <Icon name="arrow_back" />
          {anden ? nombrePosicion(anden) : 'Otro camión'}
        </button>
      </div>

      {error ? <Aviso>{error}</Aviso> : null}
    </div>
  )
}

/** Lo que lleva hecho, en por ciento y sin dividir entre cero. */
function porciento(hecho: number, total: number) {
  return total > 0 ? Math.round((hecho / total) * 100) : 0
}

/**
 * Una línea de la hoja. Cuatro estados y se distinguen de un vistazo desde un metro:
 * completa y chequeada en verde, chequeada pero corta en rojo con fondo, corta sin chequear
 * en rojo sin fondo, y pendiente en gris.
 *
 * Antes la palomita verde la ponía el chequeo solo, así que una línea de la que subieron la
 * mitad salía igual que una completa: el verde decía «alguien la tocó», no «está completa».
 * Y lo que falta se cuenta contra lo que subió de verdad en cuanto hay chequeo; antes se
 * contaba siempre contra lo apartado, que es lo que la bodega prometió, no lo que hay en el
 * andén.
 */
function Renglon({
  linea,
  editable,
  onCorregir,
}: {
  linea: Producto
  editable: boolean
  onCorregir: (unidades: number) => void
}) {
  const [corrigiendo, setCorrigiendo] = useState(false)
  // Sin corregir nada, lo que sube es todo lo que bajó: el escaneo no congela una cifra,
  // porque una línea casi nunca baja de un solo viaje.
  const arriba = linea.arriba ?? linea.surtido
  const falta = linea.pedido - (linea.chequeada ? arriba : linea.apartado)
  const corta = falta > 0
  const { cajas: cajasArriba, sueltas: sueltasArriba } = desglose(arriba, linea.porCaja)
  const deMenos = linea.chequeada && arriba < linea.surtido

  return (
    <li
      className={`-mx-2 flex flex-col gap-2 rounded-xl px-2 py-3 ${
        linea.chequeada ? (corta ? 'bg-rojo/10' : 'bg-[var(--verde)]/20') : ''
      }`}
    >
      <div className="flex items-center gap-3">
        <Icon
          name={corta ? 'error' : linea.chequeada ? 'check_circle' : 'radio_button_unchecked'}
          className={corta ? 'text-rojo' : linea.chequeada ? 'text-azul' : 'text-azul/30'}
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate">{linea.name}</span>
          <span className="block text-sm text-azul/60">
            {linea.sku}
            {corta ? (
              <span className="text-rojo"> · faltan {textoCajas(falta, linea.porCaja)}</span>
            ) : null}
          </span>
          {/*
            De dónde sale. El chequeador lo usa para preguntar de dónde lo trajeron: si el
            que sube el producto dice otra posición, algo se movió sin registrarse.
          */}
          {linea.desde.length > 0 ? (
            <span className="block text-sm tabular-nums text-azul/60">
              de {linea.desde.map(nombrePosicion).join(', ')}
            </span>
          ) : null}
        </span>
        <span className="shrink-0 text-right tabular-nums">
          <span className="block">{textoCajas(linea.pedido, linea.porCaja)}</span>
          <span className="block text-xs text-azul/60">
            {linea.chequeada
              ? `${textoCajas(arriba, linea.porCaja)} arriba`
              : linea.surtido > 0
                ? `${textoCajas(linea.surtido, linea.porCaja)} surtidas`
                : 'sin surtir'}
          </span>
        </span>
      </div>

      {/*
        Corregir la cantidad es parte del oficio: el chequeador cuenta y la hoja dice otra
        cosa. Sólo sale cuando la línea ya está chequeada, porque antes no hay nada que
        corregir, y se va con el camión: despachado, el número ya no se toca.
      */}
      {linea.chequeada && editable ? (
        corrigiendo ? (
          <form
            action={(datos) => {
              onCorregir(
                Number(datos.get('cajas')) * linea.porCaja + Number(datos.get('sueltas') ?? 0),
              )
              setCorrigiendo(false)
            }}
            className="flex flex-wrap items-end gap-2"
          >
            {/*
              Cajas y sueltas, como en Contar. Antes sólo preguntaba cajas, y una línea que
              bajó en sueltas no tenía respuesta posible: visto a clic con 20 sueltas de una
              caja de 24, donde 1 decía que subieron 24 y 0 que no subió nada.
            */}
            <label className="flex flex-1 flex-col gap-1.5">
              <span className={ETIQUETA}>Cajas que subieron</span>
              <input
                name="cajas"
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                defaultValue={cajasArriba}
                autoFocus
                required
                className={CAMPO}
              />
            </label>
            <label className="flex flex-1 flex-col gap-1.5">
              <span className={ETIQUETA}>Sueltas</span>
              <input
                name="sueltas"
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                defaultValue={sueltasArriba}
                disabled={linea.porCaja <= 1}
                required
                className={CAMPO}
              />
            </label>
            <button type="submit" className={BOTON}>
              Guardar
            </button>
            <button type="button" onClick={() => setCorrigiendo(false)} className={BOTON_SUAVE}>
              Mejor no
            </button>
          </form>
        ) : (
          <div className="flex items-center gap-3 pl-9">
            {deMenos ? (
              <span className="text-sm text-rojo">
                Subieron {textoCajas(linea.surtido - arriba, linea.porCaja)} menos de lo que
                bajó
              </span>
            ) : null}
            <button
              type="button"
              onClick={() => setCorrigiendo(true)}
              className="text-sm text-azul/60 underline"
            >
              Corregir la cantidad
            </button>
          </div>
        )
      ) : null}
    </li>
  )
}
