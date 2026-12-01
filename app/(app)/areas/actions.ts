'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { requirePermission } from '@/lib/auth/session'
import { toErrorResponse } from '@/lib/errors'

function fallo(error: { code?: string; message: string }) {
  if (error.code === 'P0001' || error.code === '23514')
    return { ok: false as const, error: error.message }
  return { ok: false as const, error: toErrorResponse(error).body.error }
}

/**
 * El rango son los tres criterios que la pantalla acaba de contar, y viajan tal cual para que
 * lo que se cambie sea exactamente lo que se vio. Vacío significa «no filtra por eso»; la base
 * exige que al menos uno venga.
 */
const Declaracion = z.object({
  // Caben varios códigos separados por coma, así que el tope es el de una lista, no el de un
  // código: las catorce líneas de la orilla del piso son 97 caracteres.
  patron: z.string().trim().max(400, 'Son demasiados códigos de una vez.').optional(),
  zona: z.string().trim().max(20, 'Esa zona no existe.').optional(),
  nivel: z.coerce
    .number({ message: 'Ese nivel no existe.' })
    .int()
    .min(0)
    .max(20)
    .optional(),
  destino: z.string().trim().min(2, 'Escoge para qué van a servir esas posiciones.').max(20),
})

/**
 * Declara para qué sirven las posiciones escogidas. Un solo enunciado, porque el área y el uso
 * sólo tienen sentido juntos: `declarar_posiciones` escribe los dos y niega las combinaciones
 * que se contradicen.
 */
export async function declarar(_prev: unknown, datos: FormData) {
  await requirePermission('areas:administrar')

  const parsed = Declaracion.safeParse({
    patron: (datos.get('patron') as string) || undefined,
    zona: (datos.get('zona') as string) || undefined,
    nivel: (datos.get('nivel') as string) || undefined,
    destino: datos.get('destino'),
  })
  if (!parsed.success) {
    return {
      ok: false as const,
      error: parsed.error.issues[0]?.message ?? 'Revisa el rango y lo que escogiste.',
    }
  }

  const supabase = await createSupabaseServerClient()
  const { data, error } = await supabase
    .rpc('declarar_posiciones', {
      p_destino: parsed.data.destino,
      p_patron: parsed.data.patron,
      p_zona: parsed.data.zona,
      p_nivel: parsed.data.nivel,
    })
    .maybeSingle()

  if (error) return fallo(error)
  revalidatePath('/areas')
  revalidatePath('/')
  return {
    ok: true as const,
    cambiadas: data?.cambiadas ?? 0,
    yaEstaban: data?.ya_estaban ?? 0,
  }
}
