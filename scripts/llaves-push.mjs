// Genera el par de llaves VAPID que firma los avisos al celular. Se corre una vez:
// la publica va en NEXT_PUBLIC_VAPID_PUBLIC_KEY y la privada en VAPID_PRIVATE_KEY.
//   node scripts/llaves-push.mjs
//
// Sin dependencias: una llave VAPID es un par de curva P-256 y nada mas. La publica es el
// punto sin comprimir (04 + x + y) y la privada es la d, las dos en base64url.
import { generateKeyPairSync } from 'node:crypto'

const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
const { x, y, d } = privateKey.export({ format: 'jwk' })

const publica = Buffer.concat([
  Buffer.from([4]),
  Buffer.from(x, 'base64url'),
  Buffer.from(y, 'base64url'),
]).toString('base64url')

console.log('Pegalas en .env.local, y en Vercel como variables del proyecto.\n')
console.log(`NEXT_PUBLIC_VAPID_PUBLIC_KEY=${publica}`)
console.log(`VAPID_PRIVATE_KEY=${d}`)
console.log('\nLa privada es un secreto: no va al repositorio.')
