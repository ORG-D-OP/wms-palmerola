import { existsSync, readFileSync } from 'node:fs'

const CANDIDATOS = ['.env.local', '.env']

/**
 * Dentro del contenedor las variables ya vienen en el entorno y no hay ningun archivo; fuera,
 * se leen del `.env.local` de la carpeta (o del que diga ENV_FILE), que manda sobre el entorno.
 */
export function loadEnv(required = []) {
  const env = { ...process.env }
  const archivo = process.env.ENV_FILE ?? CANDIDATOS.find((c) => existsSync(c))

  // Si el archivo no esta no se corta aqui: dentro del contenedor ENV_FILE apunta a una
  // ruta del servidor que ahi dentro no existe, y las variables ya vienen en el entorno.
  if (archivo && existsSync(archivo)) {
    // Partir por \r?\n: un .env guardado desde Windows deja un \r que el patron no come, y
    // entonces no reconoce ni una sola linea.
    for (const line of readFileSync(archivo, 'utf8').split(/\r?\n/)) {
      const match = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/)
      if (match) env[match[1]] = match[2].trim().replace(/^["']|["']$/g, '')
    }
  }

  const missing = required.filter((key) => !env[key])
  if (missing.length > 0) {
    console.error(
      `Falta ${missing.join(', ')}: no esta en el entorno ni en ${archivo ?? '.env.local'}.\n` +
        'Fuera del contenedor, corre esto desde la carpeta del proyecto.',
    )
    process.exit(1)
  }

  return env
}
