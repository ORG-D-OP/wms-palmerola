// Carga el maestro de materiales de la bodega. Es idempotente: se vuelve a correr cuando
// llega un maestro nuevo y refresca sin duplicar nada.
//   node scripts/cargar-maestro.mjs [ruta del .xlsx] [hoja] [hoja de los que SAP no trae]
//
// El archivo no va al repositorio: vive en datos/, que esta en .gitignore.
//
// Esto es solo la puerta de consola. La traduccion del Excel vive en `lib/maestro.ts` y
// guardar lo hace `cargar_maestro` en la base, en una sola transaccion. La pantalla de Datos
// usa esos mismos dos, asi que no hay dos formas de cargar el maestro que puedan desviarse.
import { loadEnv } from './lib/env.mjs'
import { abrirArchivo } from './lib/xlsx.mjs'
import { leerMaestro } from '../lib/maestro.ts'

const ARCHIVO = process.argv[2] ?? 'datos/maestro.xlsx'
const HOJA = process.argv[3] ?? 'Hoja1'
/** La hoja donde el maestro apunta los codigos que la empresa usa y SAP todavia no tiene. */
const HOJA_NUEVOS = process.argv[4] ?? 'Hoja2'

const env = loadEnv(['NEXT_PUBLIC_SUPABASE_URL', 'SUPABASE_SECRET_KEY'])

const libro = await abrirArchivo(ARCHIVO)
if (!libro.hojas.includes(HOJA)) {
  console.error(`${ARCHIVO} no trae la hoja ${HOJA}. Trae: ${libro.hojas.join(', ')}`)
  process.exit(1)
}

const maestro = leerMaestro(
  await libro.filas(HOJA),
  libro.hojas.includes(HOJA_NUEVOS) ? await libro.filas(HOJA_NUEVOS) : [],
)

console.log(`${maestro.productos.length} materiales en ${ARCHIVO} (hoja ${HOJA})`)
console.log(`corrugados: ${maestro.corrugados.length}`)
console.log(`categorias: ${maestro.categorias.length}`)

const res = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/rpc/cargar_maestro`, {
  method: 'POST',
  headers: {
    apikey: env.SUPABASE_SECRET_KEY,
    Authorization: `Bearer ${env.SUPABASE_SECRET_KEY}`,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({ p_datos: maestro }),
})

const texto = await res.text()
if (!res.ok) {
  console.error(`No se pudo cargar: ${res.status} ${texto.slice(0, 400)}`)
  process.exit(1)
}

const r = JSON.parse(texto)
console.log(`productos: ${r.productos}`)
console.log(`empaques: ${r.empaques}`)
console.log(`codigos DUN-14: ${r.codigos}`)
console.log(`estibas: ${r.estibas}`)
if (r.porVenir > 0) {
  console.log(`\n${r.porVenir} que SAP no trae, dados de alta sin codigo ni estiba:`)
  for (const f of maestro.porVenir) console.log(`  ${f.sku}  ${f.name}`)
}

const { sinDun, sinUnidades, compartidosEntreVariantes, conflictosDeVerdad } = maestro.revisar
console.log('\nLo que queda pendiente de revisar:')
console.log(
  `  sin DUN-14 valido: ${sinDun.length}` +
    (sinDun.length ? ` (${sinDun.slice(0, 5).join(', ')}...)` : ''),
)
console.log(`  codigos compartidos entre variantes del mismo producto: ${compartidosEntreVariantes}`)
console.log(`  codigos compartidos entre productos DISTINTOS (conflicto real): ${conflictosDeVerdad}`)
if (sinUnidades.length) {
  console.log(`  sin unidades por caja en el nombre, quedaron en 1: ${sinUnidades.join(', ')}`)
}
