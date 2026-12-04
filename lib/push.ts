import 'server-only'
import { sendNotification, setVapidDetails, WebPushError } from 'web-push'

export type Aparato = { endpoint: string; p256dh: string; auth: string }
export type Aviso = { titulo: string; cuerpo: string; url?: string; tag?: string }

const PUBLICA = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
const PRIVADA = process.env.VAPID_PRIVATE_KEY
// Un contacto por si el servicio de avisos necesita quejarse de nosotros. Lo pide la norma;
// vale la dirección de la propia aplicación, que ya está en el entorno.
const CONTACTO = process.env.APP_URL ?? 'https://example.org'

export const hayAvisos = Boolean(PUBLICA && PRIVADA)

if (hayAvisos) setVapidDetails(CONTACTO, PUBLICA!, PRIVADA!)

/**
 * Manda un aviso a un aparato.
 *
 * Devuelve `false` cuando ese aparato ya no existe —la persona revocó el permiso, o el
 * navegador rotó la suscripción—, que es la señal para borrar su fila. Cualquier otro fallo
 * se traga: que un celular apagado no reciba el aviso no puede tumbar la tarea que lo
 * provocó.
 */
export async function avisar(aparato: Aparato, aviso: Aviso): Promise<boolean> {
  if (!hayAvisos) return true

  try {
    await sendNotification(
      { endpoint: aparato.endpoint, keys: { p256dh: aparato.p256dh, auth: aparato.auth } },
      JSON.stringify(aviso),
      { TTL: 600 },
    )
    return true
  } catch (e) {
    if (e instanceof WebPushError && (e.statusCode === 404 || e.statusCode === 410)) return false
    return true
  }
}
