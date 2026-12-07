import Link from 'next/link'
import { z } from 'zod'
import { requirePermission } from '@/lib/auth/session'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { Icon } from '@/components/ui/icon'
import { CAMPO, CAMPO_SIN_ANCHO } from '@/components/ui/campos'
import { BotonCamara } from '@/components/ui/boton-camara'
import { textoCajas } from '@/lib/cajas'
import { fecha } from '@/lib/fechas'
import { plural } from '@/lib/plural'

export const metadata = { title: 'Existencia · WMS Palmerola' }

/**
 * Lo que cabe leer de una sentada, y el seguro contra el corte mudo de PostgREST. La función
 * viene sumada por producto, así que con 378 productos en la bodega llegar aquí es difícil;
 * si pasa, la lista lo dice en vez de quedarse corta en silencio.
 */
const TOPE = 500

/**
 * Los filtros, tal como viajan en la dirección. Se validan aquí y no en la base: lo que llega
 * mal se ignora y la pantalla enseña todo, que es lo que la persona esperaba al entrar.
 */
const FILTROS = z.object({
  q: z.string().trim().max(60).optional(),
  zona: z.string().trim().max(12).optional(),
  clase: z.enum(['A', 'B', 'C']).optional(),
  donde: z.enum(['piso', 'rack']).optional(),
  solo: z.enum(['disponible', 'apartado', 'vencido']).optional(),
  vence: z.coerce.number().int().min(1).max(365).optional(),
})

type Filtros = z.infer<typeof FILTROS>

/**
 * Las opciones de un toque. Cada una dice sola lo que hace, así que no llevan título de grupo:
 * en el teléfono cuatro títulos con tres botones debajo no caben, y «Clase A» ya se entiende.
 *
 * Volver a tocar la que está puesta la quita. Sin eso, quitar un filtro obliga a borrar la
 * dirección a mano.
 */
const OPCIONES = [
  { clave: 'clase', valor: 'A', etiqueta: 'Clase A' },
  { clave: 'clase', valor: 'B', etiqueta: 'Clase B' },
  { clave: 'clase', valor: 'C', etiqueta: 'Clase C' },
  { clave: 'donde', valor: 'piso', etiqueta: 'Piso' },
  { clave: 'donde', valor: 'rack', etiqueta: 'Rack' },
  { clave: 'solo', valor: 'disponible', etiqueta: 'Con disponible' },
  { clave: 'solo', valor: 'apartado', etiqueta: 'Con apartado' },
  { clave: 'solo', valor: 'vencido', etiqueta: 'Vencido' },
  { clave: 'vence', valor: '30', etiqueta: 'Vence en 30 días' },
  { clave: 'vence', valor: '90', etiqueta: 'Vence en 90 días' },
] as const

/** La dirección con una opción puesta o quitada, y lo demás tal como estaba. */
function con(puestos: Record<string, string>, clave: string, valor: string) {
  const params = new URLSearchParams(puestos)
  if (params.get(clave) === valor) params.delete(clave)
  else params.set(clave, valor)
  const consulta = params.toString()
  return consulta ? `/existencia?${consulta}` : '/existencia'
}

const numero = (n: number) => Math.round(n).toLocaleString('es-HN')

/**
 * Ver la existencia, que es distinto de buscarla.
 *
 * «Buscar» contesta dónde está algo, pero pide saber de antemano qué se busca: sin el SKU, la
 * matrícula o la posición en la mano no enseña nada. Las dos preguntas con las que empieza
 * cualquier consulta de inventario —cuánto tengo de esto y en cuántos sitios está, y qué tengo
 * en esta zona de esta clase que se vence pronto— no tenían pantalla.
 *
 * Un renglón por producto y, dentro, el desglose por posición. Las tres cantidades van
 * siempre juntas: en existencia, apartado y disponible. Enseñar sólo la primera es lo que
 * manda a alguien a un pallet que ya está comprometido con otro camión.
 */
export default async function ExistenciaPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  await requirePermission('existencia:ver')

  const crudos = await searchParams
  const puestos: Record<string, string> = {}
  for (const [clave, valor] of Object.entries(crudos)) {
    if (typeof valor === 'string' && valor) puestos[clave] = valor
  }

  const leidos = FILTROS.safeParse(puestos)
  const filtros: Filtros = leidos.success ? leidos.data : {}

  const supabase = await createSupabaseServerClient()
  const [{ data: zonas }, { data, error }] = await Promise.all([
    supabase.from('zone').select('code').order('code'),
    supabase
      .rpc('existencia_resumen', {
        p_texto: filtros.q ?? undefined,
        p_zona: filtros.zona ?? undefined,
        p_clase: filtros.clase ?? undefined,
        p_donde: filtros.donde ?? undefined,
        p_vence_en: filtros.vence ?? undefined,
        p_solo: filtros.solo ?? undefined,
      })
      .limit(TOPE),
  ])

  const filas = data ?? []
  const total = filas[0]?.renglones ?? 0
  const unidades = filas.reduce((suma, f) => suma + Number(f.unidades ?? 0), 0)
  const apartadas = filas.reduce((suma, f) => suma + Number(f.apartadas ?? 0), 0)
  const posiciones = filas.reduce((suma, f) => suma + (f.posiciones ?? 0), 0)

  /*
    Los filtros que recortan el producto viajan al detalle. El texto y la clase no: el detalle
    es de un solo producto, así que ahí no recortan nada. Sin esto, tocar un renglón que dice
    «19 posiciones vencidas» abría una pantalla que decía 174 —el producto entero— y las dos
    cifras eran ciertas, que es la peor manera de que no cuadren.
  */
  const alDetalle = new URLSearchParams()
  for (const clave of ['zona', 'donde', 'solo', 'vence'] as const) {
    if (filtros[clave]) alDetalle.set(clave, String(filtros[clave]))
  }
  const cola = alDetalle.toString() ? `?${alDetalle}` : ''

  return (
    <main className="flex flex-1 flex-col gap-4 p-4 pb-8 md:p-8 xl:max-w-5xl">
      <h1 className="text-xl">Existencia</h1>

      <form className="flex flex-wrap gap-2">
        <input
          name="q"
          defaultValue={filtros.q ?? ''}
          placeholder="SKU, nombre o código base"
          className={`${CAMPO} min-w-40 flex-1`}
        />
        {/* La zona va en el formulario y no en los botones: son doce y no caben de un toque. */}
        <select name="zona" defaultValue={filtros.zona ?? ''} className={`${CAMPO_SIN_ANCHO} w-36`}>
          <option value="">Toda la bodega</option>
          {(zonas ?? []).map((z) => (
            <option key={z.code} value={z.code}>
              {z.code}
            </option>
          ))}
        </select>
        {/* Lo que está puesto con los botones se conserva al buscar por texto. */}
        {(['clase', 'donde', 'solo', 'vence'] as const).map((clave) =>
          filtros[clave] ? (
            <input key={clave} type="hidden" name={clave} value={String(filtros[clave])} />
          ) : null,
        )}
        <BotonCamara campo="q" enviar />
        <button
          aria-label="Buscar"
          className="flex h-14 items-center rounded-xl bg-azul px-4 text-white"
        >
          <Icon name="search" />
        </button>
      </form>

      <nav className="flex flex-wrap gap-2 text-sm">
        {OPCIONES.map((o) => {
          const activa = String(filtros[o.clave] ?? '') === o.valor
          return (
            <Link
              key={`${o.clave}-${o.valor}`}
              href={con(puestos, o.clave, o.valor)}
              className={`rounded-full px-3 py-1.5 ${
                activa ? 'bg-azul text-white' : 'bg-azul-08 text-azul/70'
              }`}
            >
              {o.etiqueta}
            </Link>
          )
        })}
      </nav>

      {error ? (
        <p className="text-sm text-azul/60">No se pudo consultar.</p>
      ) : filas.length === 0 ? (
        <p className="text-azul/60">Sin existencia con esos filtros.</p>
      ) : (
        <>
          <p className="text-sm text-azul/70">
            {plural(total, 'producto', 'productos')} · {numero(unidades)} unidades ·{' '}
            {plural(posiciones, 'posición', 'posiciones')}
            {apartadas > 0 ? ` · ${numero(apartadas)} apartadas` : ''}
          </p>

          <ul className="flex flex-col divide-y divide-borde">
            {filas.map((f) => (
              <li key={f.product_id}>
                <Link href={`/existencia/${f.product_id}${cola}`} className="flex gap-3 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{f.producto}</span>
                    <span className="block text-sm text-azul/60">
                      {f.sku} · clase {f.clase}
                    </span>
                    <span className="block text-sm text-azul/70">
                      {plural(f.posiciones ?? 0, 'posición', 'posiciones')}
                      {(f.pallets ?? 0) > 0 ? ` · ${plural(f.pallets!, 'pallet', 'pallets')}` : ''}
                      {(f.lotes ?? 0) > 1 ? ` · ${f.lotes} lotes` : ''}
                      {f.proximo ? ` · vence ${fecha(f.proximo)}` : ''}
                    </span>
                  </span>

                  <span className="shrink-0 text-right">
                    <span className="block tabular-nums">
                      {textoCajas(Number(f.unidades ?? 0), f.por_caja ?? 1)}
                    </span>
                    {/*
                      El apartado sólo cuando lo hay, y entonces el disponible al lado: un
                      renglón que dice «200 cajas» cuando 180 ya son de un camión que está
                      cargando es el que manda a alguien a un pallet que no puede tocar.
                    */}
                    {Number(f.apartadas ?? 0) > 0 ? (
                      <span className="block text-sm text-azul/70 tabular-nums">
                        {textoCajas(Number(f.disponibles ?? 0), f.por_caja ?? 1)} libres
                      </span>
                    ) : null}
                    {f.proximo && Number(f.dias) < 0 ? (
                      <span className="block text-sm text-rojo">vencido</span>
                    ) : null}
                  </span>
                </Link>
              </li>
            ))}
          </ul>

          {filas.length === TOPE ? (
            <p className="text-sm text-azul/60">
              Mostrando {TOPE} de {total}. Afina los filtros.
            </p>
          ) : null}
        </>
      )}
    </main>
  )
}
