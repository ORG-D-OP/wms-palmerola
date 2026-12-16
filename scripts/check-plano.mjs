import { bootDb, check } from './lib/boot-db.mjs'
import { posicionEnPalabras } from '../lib/posiciones.ts'
import {
  ANDEN,
  ANDENES,
  ANDENES_DIBUJADOS,
  BLOQUES,
  cajas,
  claveDePlanta,
  colorPlanimetria,
  huella,
  NAVE,
  PLANIMETRIA,
  RACK,
  rectanguloDelAnden,
  ruta,
} from '../lib/warehouse/plano.ts'


/**
 * El dibujo del plano y las posiciones de la base se escriben en dos lugares distintos: la
 * geometria sale de las cotas del plano A-2 y los codigos salen de `zone_spec`. Mientras el
 * mapa pintaba zonas enteras del mismo tono, que no cuadraran no se notaba. Ahora que pinta
 * posicion por posicion, un codigo de mas o de menos deja cuadros muertos en el mapa, asi
 * que aqui se comparan los dos: codigo por codigo, sin que sobre ni falte ninguno.
 */
const db = await bootDb()

const { rows: reales } = await db.query(`
  select l.code
  from location l
  join lane la on la.id = l.lane_id
  join zone z on z.id = la.zone_id
  where z.kind in ('floor', 'rack') and l.retired_at is null
`)

const enBase = new Set(reales.map((r) => r.code))
const delDibujo = new Set(cajas().flatMap((g) => g.cajas.map((c) => c.code)))

check(enBase.size === 5581, `la base tiene las 5,581 posiciones (tiene ${enBase.size})`)
check(
  delDibujo.size === enBase.size,
  `el dibujo tiene tantas posiciones como la base (${delDibujo.size} contra ${enBase.size})`,
)

const faltan = [...enBase].filter((c) => !delDibujo.has(c))
const sobran = [...delDibujo].filter((c) => !enBase.has(c))

check(
  faltan.length === 0,
  `el dibujo no deja posiciones sin cuadro${faltan.length ? `: ${faltan.slice(0, 4).join(', ')}` : ''}`,
)
check(
  sobran.length === 0,
  `el dibujo no inventa posiciones${sobran.length ? `: ${sobran.slice(0, 4).join(', ')}` : ''}`,
)

// Un cuadro de la planta es una posicion de piso o una pila de niveles de rack.
const enPlanta = new Set(BLOQUES.flatMap((b) => b.celdas.map((c) => c.code)))
check(
  [...enBase].every((c) => enPlanta.has(claveDePlanta(c))),
  'toda posicion de la base cae en un cuadro de la planta',
)

// Que los codigos cuadren no basta: el cuadro tiene que estar donde dice el plano. El dibujo
// numeraba los fondos del rack de corrido y en nueve de los diecinueve carriles ponia el
// frente sobre la posicion de atras, asi que el mapa pintaba de picking un fondo. Eso no lo
// agarra comparar codigos: hay que comparar metros contra `coord_x` y `coord_y`, que son los
// del plano del 12/11/2026 (migracion 0096).
const centro = new Map(
  BLOQUES.flatMap((b) => b.celdas.map((c) => [c.code, { x: c.x + c.w / 2, y: c.y + c.h / 2 }])),
)
const { rows: medidas } = await db.query(`
  select l.code, l.coord_x::float8 as x, l.coord_y::float8 as y
  from location l
  join lane la on la.id = l.lane_id
  join zone z on z.id = la.zone_id
  where z.kind in ('floor', 'rack') and l.retired_at is null and l.coord_x is not null
`)
let peor = { code: null, d: 0 }
for (const m of medidas) {
  const c = centro.get(claveDePlanta(m.code))
  if (!c) continue
  const d = Math.hypot(c.x - m.x, c.y - m.y)
  if (d > peor.d) peor = { code: m.code, d }
}
check(medidas.length === enBase.size, `el plano midio las ${enBase.size} posiciones`)
check(
  peor.d < 0.1,
  `cada cuadro se pinta donde dice el plano (el peor, ${peor.code}, a ${peor.d.toFixed(2)} m)`,
)

const { rows: pila } = await db.query(`
  select count(*)::int as n from location l
  join lane la on la.id = l.lane_id
  join zone z on z.id = la.zone_id
  where z.code = 'R-ABA' and l.code like 'R-ABA-L01-B01-%-P1'
`)
check(pila[0].n === 6, 'la pila de una bahia de abarrotes son sus 6 niveles')

const { rows: estado } = await db.query(`select count(*)::int as n from posicion_estado`)
check(estado[0].n === 0, 'con la bodega vacia el mapa no pinta nada distinto')

// El tablero no pide la planta por la vista: PostgREST corta en mil filas y la bodega tiene
// 5,581 posiciones. La pide por `planta()`, que es una sola fila (migracion 0098).
const { rows: mapa } = await db.query(`
  select jsonb_array_length(planta()->'ocupadas') as ocupadas
`)
check(Number(mapa[0].ocupadas) === 0, 'con la bodega vacia no hay ninguna posicion ocupada')

// La segmentacion: una cara de picking tiene que salir en el mapa con su codigo de posicion.
await db.query(`
  update location_area set valid_to = now()
  where valid_to is null
    and location_id = (select id from location where code = 'F1-001-11')
`)
await db.query(`
  insert into location_area (location_id, area_id, valid_from)
  select l.id, a.id, now()
  from location l cross join area a
  where l.code = 'F1-001-11' and a.code = 'PICKING'
`)
const { rows: seg } = await db.query(`
  select coalesce(planta()->'areas'->'PICKING', '[]'::jsonb) ? 'F1-001-11' as esta,
         jsonb_array_length(planta()->'no_alimento') as no_alimento
`)
check(seg[0].esta === true, 'la planta dice cual posicion es cara de picking')

const { rows: cuadros } = await db.query(`
  select jsonb_array_elements_text(planta()->'areas'->'PICKING') as code
`)
check(
  cuadros.every((c) => enPlanta.has(claveDePlanta(c.code))),
  'las posiciones que manda la planta caen en cuadros del dibujo',
)

// El area va con su nivel (migracion 0102): el isometrico dibuja una caja por nivel y la cara
// de picking de un rack es el nivel 1 del frente, no la columna entera.
await db.query(`
  update location_area set valid_to = now()
  where valid_to is null
    and location_id = (select id from location where code = 'R-ABA-L01-B01-N1-P1')
`)
await db.query(`
  insert into location_area (location_id, area_id, valid_from)
  select l.id, a.id, now()
  from location l cross join area a
  where l.code = 'R-ABA-L01-B01-N1-P1' and a.code = 'PICKING'
`)
const { rows: nivel } = await db.query(`
  select coalesce(planta()->'areas'->'PICKING', '[]'::jsonb) as caras,
         planta()->'no_alimento' as no_alimento
`)
const caras = new Set(nivel[0].caras)
check(caras.has('R-ABA-L01-B01-N1-P1'), 'la cara de un rack sale con su nivel')
check(
  !caras.has('R-ABA-L01-B01-N2-P1'),
  'el nivel 2 de esa misma columna no sale como cara de picking',
)

// Y lo que de verdad importa: que el isometrico pinte esa cara y solo esa. Pinta una caja por
// nivel, asi que aqui se le pregunta por el color igual que lo hace la pantalla.
const noAlimento = new Set(nivel[0].no_alimento ?? [])
const delIsometrico = (code) => colorPlanimetria(code, noAlimento, caras)
check(
  delIsometrico('R-ABA-L01-B01-N1-P1') === PLANIMETRIA.NO_ALIMENTO.cara,
  'el isometrico pinta de cara el nivel 1 del frente',
)
check(
  delIsometrico('R-ABA-L01-B01-N2-P1') === PLANIMETRIA.NO_ALIMENTO.reserva,
  'y de reserva el nivel de encima, que es la misma columna',
)
check(
  delIsometrico('F1-001-11') === PLANIMETRIA.NO_ALIMENTO.cara &&
    delIsometrico('F1-001-10') === PLANIMETRIA.NO_ALIMENTO.reserva,
  'en piso pinta de cara la boca del carril y de reserva lo de adentro',
)
// El mapa de arriba pinta por cuadro, asi que le quita el nivel al codigo.
const porCuadro = new Set([...caras].map(claveDePlanta))
check(
  colorPlanimetria('R-ABA-L01-B01-P1', noAlimento, porCuadro) === PLANIMETRIA.NO_ALIMENTO.cara,
  'el mapa de arriba pinta de cara la columna que tiene una',
)

// Tocar un cuadro de rack trae su pila entera; tocar uno de piso, esa posicion y nada mas.
const { rows: bahia } = await db.query(`select * from que_hay_en('R-ABA-L01-B01-P1')`)
check(bahia.length === 6, `un cuadro de rack son sus 6 niveles (son ${bahia.length})`)
check(
  bahia.every((f) => f.sku === null),
  'con la bodega vacia el cuadro sale libre, no vacio de filas',
)

const { rows: suelo } = await db.query(`select * from que_hay_en('F1-001-01')`)
check(suelo.length === 1, 'un cuadro de piso es una sola posicion')
// El panel escribia «ALMACEN», que es el codigo con el que la tabla se llama a si misma. El
// nombre bueno esta en `area.name` y lo pone la funcion: una lista de codigos a nombres
// escrita en la pantalla se desfasa el dia que el jefe de bodega crea un area.
check(
  suelo[0].area === 'Almacen de pallets completos' ||
    suelo[0].area === 'Almacén de pallets completos',
  `el area sale con su nombre, no con su codigo (salio «${suelo[0].area}»)`,
)
check(
  (await db.query(`select * from que_hay_en('F1')`)).rows.length === 0,
  'un bloque entero no es un cuadro: no devuelve nada',
)

/*
  Vacia no es libre. Una posicion apartada por una tarea tiene dueno: alguien va en camino con
  su pallet, y mandarle otro encima es el descuadre de manana. El mapa la pintaba de celeste y
  el panel de abajo decia «libre», la contraria de lo que el color estaba diciendo, porque
  `que_hay_en` no devolvia ni la reserva ni si la posicion guarda producto.
*/
const { rows: tarea } = await db.query(
  `insert into task (type, status) values ('PUTAWAY', 'READY') returning id`,
)
await db.query(
  `update location set reserved_by_task_id = $1 where code = 'F1-002-01'`,
  [tarea[0].id],
)
const { rows: apartada } = await db.query(`select * from que_hay_en('F1-002-01')`)
check(
  apartada[0].apartada === true && apartada[0].sku === null,
  'una posicion apartada por una tarea sale apartada y sin producto',
)
check(
  apartada[0].guarda === true,
  'y sigue siendo de las que guardan producto: lo suyo es que ya tiene dueno',
)
const { rows: enMapa } = await db.query(
  `select planta()->'apartadas' ? 'F1-002-01' as esta`,
)
check(enMapa[0].esta === true, 'y el mapa la pinta de apartada, no de libre')

await db.query(`update location set usage_code = 'PALLET_VACIO' where code = 'F1-002-02'`)
const { rows: otroUso } = await db.query(`select * from que_hay_en('F1-002-02')`)
check(
  otroUso[0].guarda === false && otroUso[0].usage_name === 'Guarda pallets vacíos',
  'una que no guarda producto lo dice, y dice para que es',
)

/*
  Y el isometrico tiene que levantar la pila: una posicion de piso con tres pallets son tres
  cajas, una sobre otra, no una sola. El dibujo lo pide por posicion, asi que aqui se le dan
  las pilas a mano y se cuentan las cajas que devuelve.
*/
const delPiso = (pilas) =>
  cajas(pilas)
    .flatMap((g) => g.cajas)
    .filter((c) => c.code === 'F1-001-01')

check(delPiso({}).length === 1, 'sin pilas, una posicion de piso es una caja')
const tres = delPiso({ 'F1-001-01': { hay: 3, caben: 3 } })
check(tres.length === 3, `con tres pallets son tres cajas (son ${tres.length})`)
check(
  new Set(tres.map((c) => c.y)).size === 3 && Math.min(...tres.map((c) => c.y)) === 0,
  'y cada una va a su altura, la primera en el suelo',
)

/*
  La ruta no puede ofrecer lo que la maquina no puede recorrer.

  El plano deja una franja libre contra cada pared y la lista de pasillos las llevaba escritas
  a mano como si fueran pasillos de verdad. Medidas, son de 0.56 m la de la izquierda y de
  0.73 m la de la derecha, contra los 3.2 m con que se diseno el pasillo del rack: por ahi no
  pasa un montacargas ni un burro, y la ruta mandaba a la gente por ahi.

  Aqui no se comprueba la lista: se comprueba el camino. A cada tramo se le ensancha el ancho
  de la maquina y se le pide que no toque ni un cuadro ni se salga de la nave. Un tramo que
  solo cabe sin ensanchar no cabe.
*/
const CUADROS = BLOQUES.flatMap((b) =>
  b.celdas.map((c) => ({ ...huella(c), code: c.code, bloque: b.code, tipo: b.tipo })),
)

// Un indice de un metro: son 3,373 cuadros y miles de caminos, y cruzarlos todos no acaba.
const REJILLA = new Map()
const llave = (i, j) => `${i}:${j}`
for (const q of CUADROS) {
  for (let i = Math.floor(q.x1); i <= Math.floor(q.x2); i++) {
    for (let j = Math.floor(q.y1); j <= Math.floor(q.y2); j++) {
      const lista = REJILLA.get(llave(i, j)) ?? []
      lista.push(q)
      REJILLA.set(llave(i, j), lista)
    }
  }
}

// Los pasillos del rack miden 3.2 m justos, asi que rozar no es pisar: el solape tiene que ser
// de verdad y no el redondeo del ultimo decimal.
const HOLGURA = 1e-6

function pisados(x1, y1, x2, y2) {
  const vistos = new Set()
  const encima = []
  for (let i = Math.floor(x1); i <= Math.floor(x2); i++) {
    for (let j = Math.floor(y1); j <= Math.floor(y2); j++) {
      for (const q of REJILLA.get(llave(i, j)) ?? []) {
        if (vistos.has(q.code)) continue
        vistos.add(q.code)
        if (
          Math.min(x2, q.x2) - Math.max(x1, q.x1) > HOLGURA &&
          Math.min(y2, q.y2) - Math.max(y1, q.y1) > HOLGURA
        ) {
          encima.push(q)
        }
      }
    }
  }
  return encima
}

// Un tramo es una raya sin grosor, y una raya no solapa nada: para preguntar por donde pasa
// hay que darle un dedo de ancho. Un dedo y no mas, que si no toca el cuadro de al lado.
const ROCE = 0.05

// Un ejemplo de cada clase de fallo: enseñar solo el primero tapa a los demas, y lo que
// importa saber es si el camino falla de una manera o de cuatro.
const unoDeCada = () =>
  [...new Map(fallos.map((f) => [f.tipo, f.texto])).values()].join(' / ')

const DE_CUADRO = new Map(CUADROS.map((q) => [q.code, q]))
const carrilDe = (code) => code.match(/^(.+-L\d+)-(B\d+)/)
const ancho = RACK.pasillo / 2
const fallos = []

function caminar(origen, destino) {
  const puntos = ruta(origen, destino)
  if (puntos.length < 2) {
    fallos.push({ tipo: 'sin camino', texto: `${origen} -> ${destino}: sin camino` })
    return
  }
  for (let i = 0; i < puntos.length - 1; i++) {
    const a = puntos[i]
    const b = puntos[i + 1]
    const x1 = Math.min(a.x, b.x)
    const x2 = Math.max(a.x, b.x)
    const y1 = Math.min(a.y, b.y)
    const y2 = Math.max(a.y, b.y)
    const tramo = `(${a.x.toFixed(2)}, ${a.y.toFixed(2)})-(${b.x.toFixed(2)}, ${b.y.toFixed(2)})`
    const horizontal = y2 - y1 < 1e-9
    const vertical = x2 - x1 < 1e-9
    if (!horizontal && !vertical) {
      fallos.push({ tipo: 'diagonal', texto: `${origen} -> ${destino}: el tramo ${tramo} va en diagonal` })
      continue
    }

    // Salir de la posicion y entrar en ella pasa por los cuadros de su propio bloque: por el
    // fondo de su carril se pasa por fuerza, que el carril es de doble profundidad.
    if (i === 0 || i === puntos.length - 2) {
      const propio = DE_CUADRO.get(claveDePlanta(i === 0 ? origen : destino))
      const dentro = pisados(x1 - ROCE, y1 - ROCE, x2 + ROCE, y2 + ROCE)
      const ajenos = dentro.filter((q) => q.bloque !== propio?.bloque)
      if (ajenos.length > 0) {
        const que = i === 0 ? 'de salida' : 'de entrada'
        fallos.push({
          tipo: `tramo ${que}`,
          texto: `${origen} -> ${destino}: el tramo ${que} pisa ${ajenos[0].code}`,
        })
      }
      if (propio?.tipo === 'rack' && i === puntos.length - 2) {
        const suyo = carrilDe(propio.code)
        const ajeno = dentro.find((q) => {
          const otro = carrilDe(q.code)
          return otro?.[1] !== suyo?.[1] || otro?.[2] !== suyo?.[2]
        })
        if (ajeno) {
          fallos.push({
            tipo: 'carril ajeno',
            texto: `${origen} -> ${destino}: entra atravesando ${ajeno.code}, que no es su carril`,
          })
        }
        const orden = dentro
          .map((q) => ({ code: q.code, d: Math.min(Math.abs(q.x1 - a.x), Math.abs(q.x2 - a.x)) }))
          .sort((u, w) => u.d - w.d)
          .map((q) => q.code.slice(-1))
        if (orden.join('') !== orden.slice().sort().join('')) {
          fallos.push({
            tipo: 'por el fondo',
            texto: `${origen} -> ${destino}: entra por el fondo (${orden.join(' luego ')})`,
          })
        }
      }
      continue
    }

    const X1 = horizontal ? x1 : x1 - ancho
    const X2 = horizontal ? x2 : x2 + ancho
    const Y1 = horizontal ? y1 - ancho : y1
    const Y2 = horizontal ? y2 + ancho : y2
    if (X1 < 0 || Y1 < 0 || X2 > NAVE.ancho || Y2 > NAVE.alto) {
      fallos.push({
        tipo: 'fuera de la nave',
        texto: `${origen} -> ${destino}: el tramo ${tramo} se sale de la nave`,
      })
    }
    const encima = pisados(X1, Y1, X2, Y2)
    if (encima.length > 0) {
      fallos.push({
        tipo: 'no cabe',
        texto: `${origen} -> ${destino}: por el tramo ${tramo} no cabe la maquina (pisa ${encima[0].code})`,
      })
    }
  }
}

const TODOS = [...new Set(CUADROS.map((q) => claveDePlanta(q.code)))]
const DE_RACK = TODOS.filter((c) => c.startsWith('R-'))

for (const destino of TODOS) {
  caminar('STG-AND-13', destino)
  caminar('STG-AND-15', destino)
}
check(
  fallos.length === 0,
  `la ruta a cada uno de los ${TODOS.length} cuadros va por donde cabe la maquina${
    fallos.length ? ` (${fallos.length} no: ${unoDeCada()})` : ''
  }`,
)

fallos.length = 0
for (const origen of DE_RACK) {
  caminar(origen, 'F1-001-01')
  caminar(origen, 'R-SNK-L13-B16-P2')
}
for (const origen of ['F3-001-01', 'F4-037-17', 'F5-014-19', 'F7-032-11']) {
  caminar(origen, 'R-ABA-L01-B08-P2')
}
check(
  fallos.length === 0,
  `y la que sale de una posicion tambien${
    fallos.length ? ` (${fallos.length} no: ${unoDeCada()})` : ''
  }`,
)

/*
  Y las medidas, para que el dia que alguien ensanche un bloque se vea aqui y no en el anden:
  el unico hueco que cruza la nave de pared a pared es el de en medio.
*/
function bandas(proyectar, largo) {
  const ocupado = CUADROS.map(proyectar).sort((u, w) => u[0] - w[0])
  const libres = []
  let hasta = 0
  for (const [a, b] of ocupado) {
    if (a > hasta) libres.push([hasta, a])
    hasta = Math.max(hasta, b)
  }
  if (hasta < largo) libres.push([hasta, largo])
  return libres
}
const verticales = bandas((q) => [q.x1, q.x2], NAVE.ancho)
const pasantes = verticales.filter(([a, b]) => b - a >= RACK.pasillo)
check(
  pasantes.length === 1,
  `un solo hueco cruza la nave entera (son ${pasantes.length}: ${pasantes
    .map(([a, b]) => `${a.toFixed(2)}-${b.toFixed(2)}`)
    .join(', ')})`,
)
const pared = [verticales[0], verticales[verticales.length - 1]]
check(
  pared.every(([a, b]) => b - a < RACK.pasillo),
  `los margenes contra las paredes no son pasillos (${pared
    .map(([a, b]) => `${(b - a).toFixed(2)} m`)
    .join(' y ')}, contra ${RACK.pasillo} m)`,
)

/*
  Frente o fondo dicho en palabras. El codigo de rack acaba en `P1` o `P2` y es lo unico que
  dice si el hueco es el de delante o el de atras; en pantalla eso se lee en una linea, y esa
  linea sale de parsear el codigo, asi que se comprueba contra los codigos de la base.
*/
const deRack = [...enBase].filter((c) => /-N\d+-P\d+$/.test(c))
const dePiso = [...enBase].filter((c) => !/-N\d+-P\d+$/.test(c))

check(deRack.length > 0 && dePiso.length > 0, 'hay posiciones de rack y de piso que comparar')

const malDichas = deRack.filter((code) => {
  const partes = code.match(/-L(\d+)-B(\d+)-N(\d+)-P(\d+)$/)
  if (!partes) return true
  const esperado = `Bahia ${Number(partes[2])}, nivel ${Number(partes[3])}, ${
    Number(partes[4]) === 1 ? 'al frente' : 'al fondo'
  }`.replace('Bahia', 'Bahía')
  return posicionEnPalabras(code) !== esperado
})
check(
  malDichas.length === 0,
  `las ${deRack.length} posiciones de rack se dicen en palabras (mal: ${malDichas
    .slice(0, 3)
    .join(', ')})`,
)

check(
  dePiso.every((code) => posicionEnPalabras(code) === ''),
  'las posiciones de piso y de anden no inventan frente ni fondo',
)

const pareja = deRack.find((c) => c.endsWith('-P1'))
check(
  pareja !== undefined && posicionEnPalabras(pareja).endsWith('al frente'),
  'un P1 se dice «al frente»',
)
const atras = deRack.find((c) => c.endsWith('-P2'))
check(
  atras !== undefined && posicionEnPalabras(atras).endsWith('al fondo'),
  'un P2 se dice «al fondo»',
)

// ---------------------------------------------------------------------------------------
// Los andenes estan donde van, y cada uno lleva su numero
// ---------------------------------------------------------------------------------------

/*
  El mapa dibujaba las dos franjas arrancando en el mismo margen, asi que los diez del norte
  se apelotonaban en la mitad izquierda y media franja quedaba vacia: en pantalla parecia que
  el 15 estaba encima del 1. El 15 es el que sigue al 14 dando la vuelta por la derecha, y eso
  ya lo decia `sitioDelAnden`; el dibujo no lo miraba.
*/

const total = ANDENES.sur + ANDENES.norte
check(
  ANDENES_DIBUJADOS.length === total,
  `se dibujan los ${total} andenes (son ${ANDENES_DIBUJADOS.length})`,
)
check(
  rectanguloDelAnden(0) === null && rectanguloDelAnden(total + 1) === null,
  'un numero de anden que no existe no devuelve rectangulo',
)

const norte = ANDENES_DIBUJADOS.filter((a) => a.norte)
const sur = ANDENES_DIBUJADOS.filter((a) => !a.norte)
check(
  sur.length === ANDENES.sur && norte.length === ANDENES.norte,
  `${ANDENES.sur} puertas al sur y ${ANDENES.norte} al norte`,
)
check(
  sur[0].n === 1 && sur[sur.length - 1].n === ANDENES.sur,
  'la franja sur va del 1 al 14, de izquierda a derecha',
)

const masALaDerechaDelNorte = norte.reduce((a, b) => (b.x > a.x ? b : a))
const masALaIzquierdaDelNorte = norte.reduce((a, b) => (b.x < a.x ? b : a))
check(
  masALaDerechaDelNorte.n === ANDENES.primeroDelNorte,
  `el ${ANDENES.primeroDelNorte} es el de la derecha del todo de su franja (es el ${masALaDerechaDelNorte.n})`,
)
check(
  masALaIzquierdaDelNorte.n === total,
  `y el ${total} el de la izquierda (es el ${masALaIzquierdaDelNorte.n})`,
)

const derechaDelSur = Math.max(...sur.map((a) => a.x + a.w))
const derechaDelNorte = Math.max(...norte.map((a) => a.x + a.w))
check(
  Math.abs(derechaDelSur - derechaDelNorte) < 0.01,
  `las dos franjas acaban en la misma linea de la derecha (${derechaDelSur.toFixed(1)} y ${derechaDelNorte.toFixed(1)} m)`,
)
check(
  masALaIzquierdaDelNorte.x > sur[0].x + ANDEN.paso,
  'y lo que sobra queda a la izquierda del norte, que es donde no hay puertas',
)

const dentro = ANDENES_DIBUJADOS.every(
  (a) => a.x >= 0 && a.x + a.w <= NAVE.ancho && a.y >= 0 && a.y + a.h <= NAVE.alto,
)
check(dentro, 'ninguna puerta se sale de la nave')

const pisadas = ANDENES_DIBUJADOS.filter((a) =>
  ANDENES_DIBUJADOS.some(
    (o) => o !== a && o.norte === a.norte && o.x < a.x + a.w && a.x < o.x + o.w,
  ),
)
check(pisadas.length === 0, `ninguna puerta se encima con otra (${pisadas.length} encimadas)`)

// ---------------------------------------------------------------------------------------
// La regla no miente: el numero que pinta cae sobre el cuadro que lo lleva
// ---------------------------------------------------------------------------------------

/*
  El codigo de una posicion **es** su fila y su columna: `F6-025-11` es la columna 25, fila 11
  de F6, y `R-ABA-L02-B03` es el carril 2, bahia 3. La regla del mapa los saca de la misma
  geometria que dibuja los cuadros, asi que lo que hay que fijar es que no se desfasen: el
  numero 25 tiene que caer sobre la columna que los codigos llaman 025, no sobre la de al lado.
*/

const columnaYFila = (code) => {
  const piso = code.match(/^F\d+-(\d+)-(\d+)$/)
  if (piso) return { col: Number(piso[1]), fila: Number(piso[2]) }
  const rack = code.match(/-L(\d+)-B(\d+)-P\d+$/)
  return rack ? { col: Number(rack[1]), fila: Number(rack[2]) } : null
}

let desfasadas = []
let sinMarca = []
for (const b of BLOQUES) {
  if (b.tipo === 'preparacion') continue
  const porColumna = new Map(b.reglas.columnas.map((m) => [m.n, m.pos]))
  const porFila = new Map(b.reglas.filas.map((m) => [m.n, m.pos]))
  for (const c of b.celdas) {
    const n = columnaYFila(c.code)
    if (!n) continue
    const x = porColumna.get(n.col)
    const y = porFila.get(n.fila)
    if (x === undefined || y === undefined) {
      sinMarca.push(c.code)
      continue
    }
    // En rack la marca de columna es el carril entero, que son dos huecos: basta con que caiga
    // dentro del carril, y el carril son los dos cuadros juntos.
    const holgura = b.tipo === 'rack' ? c.w : 0
    if (x < c.x - holgura || x > c.x + c.w + holgura || y < c.y || y > c.y + c.h) {
      desfasadas.push(c.code)
    }
  }
}

check(sinMarca.length === 0, `toda posicion tiene su numero de fila y columna (faltan ${sinMarca.length})`)
check(
  desfasadas.length === 0,
  `el numero de la regla cae sobre su cuadro (${desfasadas.length} desfasadas${
    desfasadas.length ? ': ' + desfasadas.slice(0, 3).join(', ') : ''
  })`,
)

const piso = BLOQUES.filter((b) => b.tipo === 'piso')
check(
  piso.every((b) => b.reglas.columnas.every((m) => m.pos > b.x && m.pos < b.x + b.ancho)),
  'los numeros de columna caen dentro del ancho de su zona',
)
check(
  BLOQUES.every((b) => b.tipo === 'preparacion' || b.reglas.filas.length > 0),
  'toda zona con cuadros tiene numeros de fila',
)

await db.close()
