'use server'

import { z } from 'zod'
import { getSessionUser } from '@/lib/auth/session'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { avisar } from '@/lib/push'

const Aparato = z.object({
  endpoint: z.string().url('El navegador no dio una dirección válida para avisarte.'),
  p256dh: z.string().min(1, 'El navegador no dio la clave del aparato.'),
  auth: z.string().min(1, 'El navegador no dio la clave del aparato.'),
  aparato: z.string().max(300, 'El nombre del aparato es demasiado largo.').nullish(),
})

type Respuesta = { ok: true } | { ok: false; error: string }

/**
 * Apunta este aparato para avisarle a esta persona.
 *
 * Va por `endpoint` y no por persona: el mismo navegador rota la suscripción cada tanto, y
 * así volver a dar el permiso actualiza la fila en vez de dejar una muerta detrás.
 */
export async function guardarAparato(datos: unknown): Promise<Respuesta> {
  const user = await getSessionUser()
  if (!user) return { ok: false, error: 'Entra de nuevo para encender los avisos.' }

  const leido = Aparato.safeParse(datos)
  if (!leido.success) {
    return {
      ok: false,
      error: leido.error.issues[0]?.message ?? 'El navegador no dio bien los datos del aparato.',
    }
  }

  const supabase = await createSupabaseServerClient()
  const { error } = await supabase.from('push_celular').upsert(
    {
      profile_id: user.id,
      endpoint: leido.data.endpoint,
      p256dh: leido.data.p256dh,
      auth: leido.data.auth,
      aparato: leido.data.aparato ?? null,
      vista_at: new Date().toISOString(),
    },
    { onConflict: 'endpoint' },
  )

  if (error) return { ok: false, error: 'No se pudo encender los avisos en este aparato.' }
  return { ok: true }
}

/** Un aviso de prueba a todos los aparatos de quien lo pide, para ver si de verdad llega. */
export async function probarAviso(): Promise<Respuesta> {
  const user = await getSessionUser()
  if (!user) return { ok: false, error: 'Entra de nuevo para probar los avisos.' }

  const supabase = await createSupabaseServerClient()
  const { data } = await supabase
    .from('push_celular')
    .select('endpoint, p256dh, auth')
    .eq('profile_id', user.id)

  const aparatos = data ?? []
  if (aparatos.length === 0) return { ok: false, error: 'Este aparato todavía no está apuntado.' }

  const muertos: string[] = []
  for (const a of aparatos) {
    const vivo = await avisar(a, {
      titulo: 'WMS Palmerola',
      cuerpo: 'Si lees esto con la pantalla apagada, los avisos funcionan.',
      tag: 'prueba',
    })
    if (!vivo) muertos.push(a.endpoint)
  }

  if (muertos.length > 0) await supabase.from('push_celular').delete().in('endpoint', muertos)
  if (muertos.length === aparatos.length) {
    return { ok: false, error: 'Este aparato ya no acepta avisos. Vuelve a encenderlos.' }
  }
  return { ok: true }
}
