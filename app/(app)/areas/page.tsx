import { requirePermission } from '@/lib/auth/session'
import { plural } from '@/lib/plural'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { todas } from '@/lib/supabase/paginar'
import { Icon } from '@/components/ui/icon'
import { CAMPO, ETIQUETA } from '@/components/ui/campos'
import { BotonCamara } from '@/components/ui/boton-camara'
import { Declarar } from './cambios'
import { Plano } from './plano'
import type { Database } from '@/lib/database.types'

type ClaseDeZona = Database['public']['Enums']['zone_type']

export const metadata = { title: 'Áreas · WMS Palmerola' }

/**
 * Los códigos que trae la caja, que pueden ser varios separados por coma: un conjunto de
 * posiciones que no es un rango —la orilla de los pasillos— se nombra enumerando. Mismo corte
 * y misma regla de tres caracteres que `posiciones_donde`, para que lo que cuenta la pantalla
 * sea lo que cambia la base.
 */
function partir(texto: string): string[] {
  const partes = texto.split(/[,;\s]+/).filter(Boolean)
  return partes.length > 0 && partes.every((p) => p.length >= 3) ? partes : []
}

type Resumen = { clave: string; nombre: string; n: number }

function contar(filas: { clave: string; nombre: string }[]): Resumen[] {
  const mapa = new Map<string, Resumen>()
  for (const f of filas) {
    const r = mapa.get(f.clave) ?? { clave: f.clave, nombre: f.nombre, n: 0 }
    r.n++
    mapa.set(f.clave, r)
  }
  return [...mapa.values()].sort((a, b) => b.n - a.n)
}

/**
 * Cómo está un área, dicho de la forma que esa área admite.
 *
 * Un «0 posiciones» engañaba de dos maneras distintas. En un área virtual —desguace,
 * contenedores de patio— no hay posiciones que contar y nunca va a haberlas, así que el cero
 * parecía un error; lo que el desguace sí puede decir es cuánto ha salido por ahí. Y en un
 * área real sin marcar todavía —calidad, retornables— el cero es cierto pero mudo: lo que
 * dice de verdad es que falta marcarlas aquí abajo.
 */
function comoEsta(a: {
  total: number | null
  ocupadas: number | null
  is_virtual: boolean | null
  es_terminal: boolean | null
  sacado: number | null
  unidades_fuera: number | null
}): { cifra: string; nota: string } {
  if (a.is_virtual) {
    if (a.es_terminal) {
      return {
        cifra:
          (a.sacado ?? 0) > 0
            ? `${plural(a.sacado ?? 0, 'salida', 'salidas')} · ${plural(Number(a.unidades_fuera ?? 0), 'unidad', 'unidades')}`
            : 'todavía no ha salido nada',
        nota: 'no es un lugar: lo que se manda aquí deja de estar en la bodega',
      }
    }
    return {
      cifra: 'todavía no lleva la cuenta',
      nota: 'fuera del almacén y sin posiciones: aquí va la cantidad de producto, no el lugar',
    }
  }
  if ((a.total ?? 0) === 0) {
    return { cifra: 'sin espacios marcados', nota: 'se marcan aquí abajo, escogiendo posiciones' }
  }
  return {
    cifra:
      plural(a.total ?? 0, 'posición', 'posiciones') +
      ((a.ocupadas ?? 0) > 0
        ? ` · ${(a.ocupadas ?? 0).toLocaleString('es-HN')} con producto`
        : ' · ninguna con producto'),
    nota: '',
  }
}

/**
 * Las áreas y los usos son datos, no estructura: el picking nació vacío porque nadie sabe
 * todavía cuáles posiciones se van a surtir a mano, y hay posiciones que no guardan
 * producto. Esta pantalla es la única forma de declararlo sin tocar la base.
 *
 * Va en dos pasos numerados porque son dos cosas distintas y antes no se veía que lo fueran:
 * **primero se escoge** —por el plano, por el código, por la zona o por el nivel, que se
 * cruzan— y la pantalla dice en palabras y en número lo que agarró; **después se declara**
 * para qué sirven, una sola vez y con una sola lista. Los tres criterios siguen siendo tres
 * porque así se habla de la bodega: «la primera columna de F1» es el código F1-001, «el piso
 * bajo de los racks» es la clase rack y el nivel 1. Y esto no se declara una vez y ya: la
 * planimetría y el ABC cambian seguido, así que redibujar el picking es mantenimiento.
 */
export default async function AreasPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; zona?: string; nivel?: string }>
}) {
  await requirePermission('areas:administrar')
  const { q = '', zona = '', nivel = '' } = await searchParams
  const patron = q.trim().toUpperCase()
  const supabase = await createSupabaseServerClient()

  const [{ data: ocupacion }, { data: destinos }, { data: criterios }] = await Promise.all([
    supabase
      .from('area_occupancy')
      .select('code, name, total, ocupadas, is_virtual, es_terminal, sacado, unidades_fuera')
      .order('code'),
    supabase
      .from('destino_de_posicion')
      .select('code, name, detalle, guarda_producto')
      .order('sort_order'),
    supabase
      .from('criterio_de_rango')
      .select('tipo, valor, nombre, posiciones')
      .order('orden')
      .order('valor'),
  ])

  // Las columnas de una vista llegan todas anulables aunque la vista nunca devuelva nulos;
  // se normaliza aquí una vez y no en cada sitio donde se usan.
  const cortes = (criterios ?? []).map((c) => ({
    tipo: c.tipo ?? '',
    valor: c.valor ?? '',
    nombre: c.nombre ?? '',
    posiciones: c.posiciones ?? 0,
  }))
  const zonas = cortes.filter((c) => c.tipo !== 'nivel')
  const niveles = cortes.filter((c) => c.tipo === 'nivel')
  const paraQue = (destinos ?? []).map((d) => ({
    code: d.code ?? '',
    name: d.name ?? '',
    detalle: d.detalle ?? '',
    guardaProducto: d.guarda_producto ?? true,
  }))
  const codigos = partir(patron)
  const hayCriterio = codigos.length > 0 || zona !== '' || nivel !== ''

  // Se arma en cada tanda: un constructor de supabase-js no se ejecuta dos veces.
  const armar = (desde: number, hasta: number) => {
    let consulta = supabase
      .from('posicion_detalle')
      .select('code, area_name, usage_name, holds_product, ocupada, zone_kind')
      .order('code')
      .range(desde, hasta)
    // El `or` de PostgREST quiere `*` donde el SQL lleva `%`.
    if (codigos.length > 0) {
      consulta = consulta.or(codigos.map((c) => `code.like.${c}*`).join(','))
    }
    if (zona) {
      const porClase = zonas.find((z) => z.valor === zona)?.tipo === 'clase'
      // El valor sale de `criterio_de_rango`, que lo saca del enum: si vino marcado como
      // clase, es una clase de zona de verdad.
      consulta = porClase
        ? consulta.eq('zone_kind', zona as ClaseDeZona)
        : consulta.eq('zone_code', zona)
    }
    if (nivel) consulta = consulta.eq('level', Number(nivel))
    return consulta
  }

  const filas = hayCriterio ? await todas(armar) : []
  const ocupadas = filas.filter((f) => f.ocupada).length
  const andenes = filas.flatMap((f) => (f.zone_kind === 'staging' && f.code ? [f.code] : []))

  // Lo que cada posición es hoy, dicho con la misma lista con la que se declara: el uso manda
  // sobre el área, así que una que no guarda producto se nombra por su uso y no por su área.
  const hoy = contar(
    filas.map((f) =>
      f.holds_product
        ? { clave: f.area_name ?? 'ANDEN', nombre: f.area_name ?? 'Andén, de paso' }
        : { clave: f.usage_name ?? '', nombre: f.usage_name ?? '' },
    ),
  )

  // El rango dicho en palabras, para que lo que se va a cambiar se lea antes de cambiarlo.
  const dicho = [
    codigos.length > 0 ? `los códigos que empiezan con ${codigos.join(', ')}` : '',
    zonas.find((z) => z.valor === zona)?.nombre.toLowerCase() ?? '',
    niveles.find((n) => n.valor === nivel)?.nombre.toLowerCase() ?? '',
  ].filter(Boolean)

  return (
    <main className="flex flex-1 flex-col gap-6 p-4 pb-8 md:p-8 xl:max-w-5xl">
      <div>
        <h1 className="text-xl">Áreas y usos</h1>
        <p className="text-sm text-azul/60">
          Aquí se define qué parte de la bodega es picking, cuál es calidad y cuáles posiciones
          no guardan producto. El motor de ubicación obedece esto.
        </p>
      </div>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg">Cómo está hoy</h2>
        <ul className="flex flex-col divide-y divide-borde">
          {(ocupacion ?? []).map((a) => {
            const estado = comoEsta(a)
            return (
              <li key={a.code} className="flex items-baseline justify-between gap-3 py-2.5">
                <span className="min-w-0">
                  <span className="block truncate">{a.name}</span>
                  {estado.nota ? (
                    <span className="text-xs text-azul/50">{estado.nota}</span>
                  ) : null}
                </span>
                <span className="shrink-0 text-sm tabular-nums text-azul/70">{estado.cifra}</span>
              </li>
            )
          })}
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg">1. Escoge las posiciones</h2>
        <Plano seleccionado={filas[0]?.code ?? undefined} />
        <form className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label className={ETIQUETA} htmlFor="q">
              Por código, o escanea la etiqueta del lugar
            </label>
            <div className="flex gap-2">
              <input
                id="q"
                name="q"
                defaultValue={q}
                placeholder="F1-001 o R-ABA-L01, varios con coma"
                className={`${CAMPO} flex-1`}
              />
              <BotonCamara campo="q" enviar />
              <button
                aria-label="Contar las posiciones"
                className="flex h-14 items-center rounded-xl bg-azul px-4 text-white"
              >
                <Icon name="search" />
              </button>
            </div>
          </div>
          <div className="flex gap-2">
            <div className="flex flex-1 flex-col gap-1">
              <label className={ETIQUETA} htmlFor="zona">
                Por zona
              </label>
              <select id="zona" name="zona" defaultValue={zona} className={CAMPO}>
                <option value="">Cualquiera</option>
                {zonas.map((z) => (
                  <option key={`${z.tipo}-${z.valor}`} value={z.valor}>
                    {z.nombre} ({z.posiciones})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-1 flex-col gap-1">
              <label className={ETIQUETA} htmlFor="nivel">
                Por nivel
              </label>
              <select id="nivel" name="nivel" defaultValue={nivel} className={CAMPO}>
                <option value="">Cualquiera</option>
                {niveles.map((n) => (
                  <option key={n.valor} value={n.valor}>
                    {n.nombre} ({n.posiciones})
                  </option>
                ))}
              </select>
            </div>
          </div>
          <p className="text-sm text-azul/60">
            Lo que digas se cruza: deja en «cualquiera» lo que no quieras usar. Los racks más el
            nivel 1 son el piso bajo de todos los racks.
          </p>
        </form>

        {!hayCriterio ? (
          <p className="text-sm text-azul/60">
            Todavía no has escogido nada. Toca el plano, escribe el principio de un código —F1 es
            ese bloque entero, F1-001 la primera línea, R-ABA-L01 el primer carril de abarrotes—
            o escoge zona y nivel.
          </p>
        ) : patron.length > 0 && codigos.length === 0 ? (
          <p className="text-sm text-azul/60">Escribe al menos tres caracteres de cada código.</p>
        ) : filas.length === 0 ? (
          <p className="text-azul/60">Ninguna posición cumple eso.</p>
        ) : (
          <div className="rounded-2xl border border-borde p-4">
            <p className="text-2xl tabular-nums">
              {plural(filas.length, 'posición escogida', 'posiciones escogidas')}
            </p>
            <p className="text-sm text-azul/60">
              {dicho.join(', ')} · de {filas[0]?.code} a {filas[filas.length - 1]?.code}
            </p>
            <dl className="mt-3 flex flex-col gap-1 text-sm">
              <div className="flex gap-2">
                <dt className="text-azul/60">Hoy sirven para:</dt>
                <dd>{hoy.map((h) => `${h.nombre} (${h.n})`).join(', ')}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="text-azul/60">Con producto encima:</dt>
                <dd>{ocupadas === 0 ? 'ninguna' : plural(ocupadas, 'posición', 'posiciones')}</dd>
              </div>
            </dl>
          </div>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-lg">2. Di para qué sirven</h2>
        {filas.length === 0 ? (
          <p className="text-sm text-azul/60">Primero escoge las posiciones, aquí arriba.</p>
        ) : (
          <Declarar
            patron={patron}
            zona={zona}
            nivel={nivel}
            cuantas={filas.length}
            ocupadas={ocupadas}
            andenes={andenes}
            destinos={paraQue}
          />
        )}
      </section>
    </main>
  )
}
