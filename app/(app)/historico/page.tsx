import Link from 'next/link'
import { z } from 'zod'
import { requirePermission } from '@/lib/auth/session'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { Icon } from '@/components/ui/icon'
import { CAMPO, CAMPO_SIN_ANCHO } from '@/components/ui/campos'
import { plural } from '@/lib/plural'
import { RenglonDeDespacho, RenglonDeIngreso } from './renglones'

export const metadata = { title: 'Histórico · WMS Palmerola' }

/** Lo que cabe leer de una sentada, y el seguro contra el corte mudo de PostgREST. */
const TOPE = 300

const FILTROS = z.object({
  tipo: z.enum(['ingresos', 'despachos']).default('ingresos'),
  q: z.string().trim().max(60).optional(),
  anden: z.string().trim().max(12).optional(),
  dias: z.coerce.number().int().min(1).max(730).optional(),
  solo: z.enum(['corto', 'descuadre', 'sin_aviso', 'sin_chequear']).optional(),
})

const DIAS = [
  { valor: '1', etiqueta: 'Hoy' },
  { valor: '7', etiqueta: '7 días' },
  { valor: '30', etiqueta: '30 días' },
  { valor: '365', etiqueta: 'Todo el año' },
] as const

/** Los avisos que vale filtrar, cada sentido con los suyos: no son las mismas preguntas. */
const AVISOS = {
  ingresos: [
    { valor: 'corto', etiqueta: 'Llegó corto' },
    { valor: 'descuadre', etiqueta: 'No cuadró con la hoja' },
    { valor: 'sin_aviso', etiqueta: 'Llegó sin aviso' },
  ],
  despachos: [
    { valor: 'corto', etiqueta: 'Salió corto' },
    { valor: 'sin_chequear', etiqueta: 'Salió sin chequear todo' },
  ],
} as const

function con(puestos: Record<string, string>, clave: string, valor: string) {
  const params = new URLSearchParams(puestos)
  if (params.get(clave) === valor) params.delete(clave)
  else params.set(clave, valor)
  const consulta = params.toString()
  return consulta ? `/historico?${consulta}` : '/historico'
}

/**
 * El histórico de los camiones que entraron y salieron.
 *
 * Ingreso y Despacho enseñan lo que está pasando; en cuanto un camión se cierra desaparece de
 * la pantalla. Esto es el otro lado: lo que ya pasó, con lo que trajo o se llevó, para las
 * preguntas que llegan después —en qué camión vino este producto, cuál llegó corto la semana
 * pasada, cuánto nos descuadró la hoja de SAP este mes—.
 *
 * Las dos pestañas comparten la pantalla porque comparten los filtros: el andén, las fechas y
 * la caja de búsqueda son los mismos, y separarlas sería escribirlos dos veces. Lo que no
 * comparten son los avisos: a un camión que entra se le pregunta si cuadró con la hoja, y a
 * uno que sale si se llevó todo lo pedido.
 */
export default async function HistoricoPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  await requirePermission('historico:ver')

  const crudos = await searchParams
  const puestos: Record<string, string> = {}
  for (const [clave, valor] of Object.entries(crudos)) {
    if (typeof valor === 'string' && valor) puestos[clave] = valor
  }

  const leidos = FILTROS.safeParse(puestos)
  const filtros = leidos.success ? leidos.data : FILTROS.parse({})
  const esIngresos = filtros.tipo === 'ingresos'
  const dias = filtros.dias ?? 30

  const supabase = await createSupabaseServerClient()
  const [{ data: andenes }, ingresos, despachos] = await Promise.all([
    supabase.from('dock_door').select('code').eq('is_active', true).order('code'),
    esIngresos
      ? supabase
          .rpc('historico_de_ingresos', {
            p_texto: filtros.q ?? undefined,
            p_anden: filtros.anden ?? undefined,
            p_dias: dias,
            p_solo: filtros.solo ?? undefined,
          })
          .limit(TOPE)
      : null,
    esIngresos
      ? null
      : supabase
          .rpc('historico_de_despachos', {
            p_texto: filtros.q ?? undefined,
            p_anden: filtros.anden ?? undefined,
            p_dias: dias,
            p_solo: filtros.solo ?? undefined,
          })
          .limit(TOPE),
  ])

  const deIngreso = ingresos?.data ?? []
  const deDespacho = despachos?.data ?? []
  const cuantos = esIngresos ? deIngreso.length : deDespacho.length
  const total = (esIngresos ? deIngreso[0]?.renglones : deDespacho[0]?.renglones) ?? 0
  const error = esIngresos ? ingresos?.error : despachos?.error

  // La pestaña se cambia sin arrastrar un aviso que la otra no tiene: «no cuadró con la hoja»
  // no existe en despachos, y dejarlo puesto devolvería una lista vacía sin explicar por qué.
  const otra = new URLSearchParams(puestos)
  otra.set('tipo', esIngresos ? 'despachos' : 'ingresos')
  otra.delete('solo')

  return (
    <main className="flex flex-1 flex-col gap-4 p-4 pb-8 md:p-8 xl:max-w-5xl">
      <h1 className="text-xl">Histórico</h1>

      <nav className="flex gap-5 border-b border-borde text-sm">
        {(['ingresos', 'despachos'] as const).map((tipo) => {
          const activa = filtros.tipo === tipo
          const destino = new URLSearchParams(puestos)
          destino.set('tipo', tipo)
          if (!activa) destino.delete('solo')
          return (
            <Link
              key={tipo}
              href={`/historico?${destino}`}
              className={`-mb-px border-b-2 pb-2 ${
                activa ? 'border-azul font-semibold' : 'border-transparent text-azul/60'
              }`}
            >
              {tipo === 'ingresos' ? 'Ingresos' : 'Despachos'}
            </Link>
          )
        })}
      </nav>

      <form className="flex flex-wrap gap-2">
        <input type="hidden" name="tipo" value={filtros.tipo} />
        <input
          name="q"
          defaultValue={filtros.q ?? ''}
          placeholder={esIngresos ? 'Pedido, transporte, planta o producto' : 'Transporte, entrega, cliente o producto'}
          className={`${CAMPO} min-w-40 flex-1`}
        />
        <select name="anden" defaultValue={filtros.anden ?? ''} className={`${CAMPO_SIN_ANCHO} w-36`}>
          <option value="">Todos los andenes</option>
          {(andenes ?? []).map((a) => (
            <option key={a.code} value={a.code}>
              {a.code}
            </option>
          ))}
        </select>
        {filtros.dias ? <input type="hidden" name="dias" value={String(filtros.dias)} /> : null}
        {filtros.solo ? <input type="hidden" name="solo" value={filtros.solo} /> : null}
        <button
          aria-label="Buscar"
          className="flex h-14 items-center rounded-xl bg-azul px-4 text-white"
        >
          <Icon name="search" />
        </button>
      </form>

      <nav className="flex flex-wrap gap-2 text-sm">
        {DIAS.map((d) => (
          <Link
            key={d.valor}
            href={con(puestos, 'dias', d.valor)}
            className={`rounded-full px-3 py-1.5 ${
              String(dias) === d.valor ? 'bg-azul text-white' : 'bg-azul-08 text-azul/70'
            }`}
          >
            {d.etiqueta}
          </Link>
        ))}
        {AVISOS[filtros.tipo].map((a) => (
          <Link
            key={a.valor}
            href={con(puestos, 'solo', a.valor)}
            className={`rounded-full px-3 py-1.5 ${
              filtros.solo === a.valor ? 'bg-azul text-white' : 'bg-azul-08 text-azul/70'
            }`}
          >
            {a.etiqueta}
          </Link>
        ))}
      </nav>

      {error ? (
        <p className="text-sm text-azul/60">No se pudo consultar.</p>
      ) : cuantos === 0 ? (
        <p className="text-azul/60">
          {esIngresos
            ? 'Ningún camión descargó con esos filtros.'
            : 'Ningún camión salió con esos filtros.'}
        </p>
      ) : (
        <>
          <p className="text-sm text-azul/70">
            {plural(total, 'camión', 'camiones')} en los últimos{' '}
            {plural(dias, 'día', 'días')}
          </p>

          <ul className="flex flex-col divide-y divide-borde">
            {esIngresos
              ? deIngreso.map((c) => (
                  <li key={c.id}>
                    <RenglonDeIngreso camion={c} />
                  </li>
                ))
              : deDespacho.map((c) => (
                  <li key={c.id}>
                    <RenglonDeDespacho camion={c} />
                  </li>
                ))}
          </ul>

          {cuantos === TOPE ? (
            <p className="text-sm text-azul/60">
              Mostrando {TOPE} de {total}. Acorta las fechas o filtra por andén.
            </p>
          ) : null}
        </>
      )}
    </main>
  )
}
