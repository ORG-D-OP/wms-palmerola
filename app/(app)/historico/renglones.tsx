import Link from 'next/link'
import { palabra, plural } from '@/lib/plural'
import { nombrePosicion } from '@/lib/posiciones'

const numero = (n: number) => Math.round(n).toLocaleString('es-HN')

/** Lo que tardó, dicho como se dice: en minutos hasta la hora, y después en horas. */
export function duracion(minutos: number | null) {
  if (minutos === null || minutos <= 0) return null
  if (minutos < 60) return `${plural(minutos, 'minuto', 'minutos')}`
  const horas = Math.floor(minutos / 60)
  const resto = minutos % 60
  return resto === 0 ? plural(horas, 'hora', 'horas') : `${horas} h ${resto} min`
}

/**
 * Un camión que descargó.
 *
 * Lo que decide si hay que reclamarle a la planta va delante: las cajas que se contaron contra
 * las que decía la hoja, y los pallets que no llegaron. El resto es para encontrarlo.
 */
export function RenglonDeIngreso({
  camion,
}: {
  camion: {
    id: string
    pedido: string
    transporte: string | null
    planta: string | null
    anden: string | null
    estado: string
    sin_aviso: boolean
    cuando: string | null
    pallets: number
    recibidos: number
    no_llegaron: number
    cajas_hoja: number
    cajas_contadas: number
    productos: number
    minutos: number | null
    nota: string | null
    /** Quien lo bajo y lo conto. En blanco en lo anterior al 07/12/2026. */
    recibieron: string | null
  }
}) {
  const descuadre = Number(camion.cajas_contadas) - Number(camion.cajas_hoja)
  const tardo = duracion(camion.minutos)

  return (
    <Link href={`/historico/ingreso/${camion.id}`} className="flex flex-col gap-1 py-3">
      <div className="flex items-baseline gap-3">
        <span className="min-w-0 flex-1">
          <span className="block tabular-nums">{camion.pedido}</span>
          <span className="block text-sm text-azul/60">
            {camion.cuando ?? '—'}
            {camion.anden ? ` · ${nombrePosicion(camion.anden)}` : ' · sin andén'}
            {camion.planta ? ` · ${camion.planta}` : ''}
          </span>
        </span>
        <span className="shrink-0 text-right tabular-nums">
          <span className="block">{numero(Number(camion.cajas_contadas))} cajas</span>
          {descuadre !== 0 ? (
            <span className="block text-sm text-rojo">
              {descuadre > 0 ? '+' : ''}
              {numero(descuadre)} contra la hoja
            </span>
          ) : null}
        </span>
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-azul/70">
        {/* «0 de 0 pallets» parece una pantalla rota; lo que pasó es que se cerró vacío. */}
        <span>
          {camion.pallets === 0
            ? 'cerrado sin recibir nada'
            : `${camion.recibidos} de ${plural(camion.pallets, 'pallet', 'pallets')}`}
        </span>
        {camion.productos > 0 ? <span>{plural(camion.productos, 'producto', 'productos')}</span> : null}
        {camion.no_llegaron > 0 ? (
          <span className="text-rojo">{camion.no_llegaron} no llegaron</span>
        ) : null}
        {camion.sin_aviso ? <span>llegó sin aviso</span> : null}
        {camion.estado !== 'CLOSED' ? <span>sin cerrar</span> : null}
        {tardo ? <span>{tardo}</span> : null}
        {camion.recibieron ? <span>recibió {camion.recibieron}</span> : null}
      </div>

      {camion.nota ? <p className="text-sm text-azul/60">«{camion.nota}»</p> : null}
    </Link>
  )
}

/**
 * Un camión que salió.
 *
 * Delante, lo que de verdad subió contra lo que el cliente pidió: es lo que se va a reclamar o
 * a explicar mañana. Las entregas son las paradas de ese viaje, y por ahí lo busca el que
 * llama preguntando por una de ellas.
 */
export function RenglonDeDespacho({
  camion,
}: {
  camion: {
    id: string
    code: string
    transporte: string | null
    entregas: string[] | null
    cliente: string | null
    anden: string | null
    cuando: string | null
    lineas: number
    pedidas: number
    subieron: number
    /** Líneas que salieron sin número de lo que subió. Si no es cero, `subieron` va corto. */
    sin_dato: number
    productos: number
    chequeadas: number
    minutos: number | null
    nota: string | null
    abrio: string | null
    chequeo: string | null
    /** Con qué marchamos se cerró. Vacío en los camiones de antes del 07/12/2026. */
    marchamos: string[] | null
  }
}) {
  const tardo = duracion(camion.minutos)
  const paradas = camion.entregas ?? []

  /*
    De lo que no consta no se dice un número. Un camión que nadie chequeó y cuyos apartados ya
    se consumieron no subió cero: no se sabe qué subió, y restarlo de lo pedido inventaba un
    faltante. Pasa con cinco de los ocho camiones que han salido, porque el rastro que lo
    contestaba se vació el 3 de diciembre.
  */
  const todoSinDato = camion.sin_dato >= camion.lineas && camion.lineas > 0
  const falto = Number(camion.pedidas) - Number(camion.subieron)

  return (
    <Link href={`/historico/despacho/${camion.id}`} className="flex flex-col gap-1 py-3">
      <div className="flex items-baseline gap-3">
        <span className="min-w-0 flex-1">
          <span className="block tabular-nums">{camion.transporte ?? camion.code}</span>
          <span className="block text-sm text-azul/60">
            {camion.cuando ?? '—'}
            {camion.anden ? ` · ${nombrePosicion(camion.anden)}` : ' · sin andén'}
            {camion.cliente ? ` · ${camion.cliente}` : ''}
          </span>
        </span>
        <span className="shrink-0 text-right tabular-nums">
          {todoSinDato ? (
            <span className="block text-sm text-azul/60">sin dato de lo que subió</span>
          ) : (
            <>
              <span className="block">{numero(Number(camion.subieron))} unidades</span>
              {camion.sin_dato > 0 ? (
                <span className="block text-sm text-azul/60">
                  y {plural(camion.sin_dato, 'línea', 'líneas')} sin dato
                </span>
              ) : falto > 0 ? (
                <span className="block text-sm text-rojo">faltaron {numero(falto)}</span>
              ) : null}
            </>
          )}
        </span>
      </div>

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-azul/70">
        <span>
          {camion.chequeadas} de {plural(camion.lineas, 'línea', 'líneas')}{' '}
          {palabra(camion.lineas, 'chequeada', 'chequeadas')}
        </span>
        {camion.productos > 0 ? <span>{plural(camion.productos, 'producto', 'productos')}</span> : null}
        {paradas.length > 0 ? <span>{plural(paradas.length, 'parada', 'paradas')}</span> : null}
        {tardo ? <span>{tardo}</span> : null}
        {camion.chequeo ? <span>chequeó {camion.chequeo}</span> : null}
        {camion.abrio ? <span>abrió {camion.abrio}</span> : null}
        {/*
          El marchamo va con los demás datos y no en grande: se busca por él desde la caja de
          arriba, y aquí lo que hace falta es poder confirmar de un vistazo que es ése.
        */}
        {(camion.marchamos ?? []).length > 0 ? (
          <span className="tabular-nums">
            {plural((camion.marchamos ?? []).length, 'marchamo', 'marchamos')}{' '}
            {(camion.marchamos ?? []).join(' · ')}
          </span>
        ) : null}
      </div>

      {camion.nota ? <p className="text-sm text-azul/60">«{camion.nota}»</p> : null}
    </Link>
  )
}
