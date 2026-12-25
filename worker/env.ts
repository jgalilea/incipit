/**
 * Lo que el Worker recibe de Cloudflare (`env`): se declara en
 * cloudflare.config.ts. Los nombres tienen que coincidir.
 */
export interface Env {
  /** Base de datos D1 con las cuentas y los registros sincronizados (esquema en schema.ts). */
  DB: D1Database
  /** 10 peticiones por minuto y por IP: crear cuenta y entrar (clave, código o passkey). */
  AUTH_LIMIT?: RateLimit
  /** 120 peticiones por minuto y por usuario: el resto de la API. */
  API_LIMIT?: RateLimit
  /** 60 consultas por minuto y por IP: Wikidata a través del servidor (worker/wikidata.ts). */
  WIKIDATA_LIMIT?: RateLimit
  /** 600 consultas por minuto en total (por centro de datos): Wikidata a través del servidor. */
  WIKIDATA_GLOBAL_LIMIT?: RateLimit
  /** Workers AI, para traducir sinopsis (worker/translate.ts). En local no se usa. */
  AI?: { run(model: string, inputs: unknown): Promise<unknown> }
  /** 10 traducciones por minuto y por IP. */
  TRANSLATE_LIMIT?: RateLimit
  /** 60 traducciones por minuto en total (por centro de datos). */
  TRANSLATE_GLOBAL_LIMIT?: RateLimit
  /**
   * Secreto de Turnstile. Sin él no se pueden crear cuentas (falla cerrado). El
   * valor `local-bypass` solo vale en localhost: es para desarrollo y pruebas.
   */
  TURNSTILE_SECRET?: string
}
