/**
 * Los países de las ediciones (fase 4): los nueve que se pueden elegir y los prefijos de ISBN de
 * cada país de habla hispana, según el registro internacional de rangos. Ojo: 979 no es siempre de
 * España (9798 es de Estados Unidos).
 */
export const COUNTRIES = [
  { id: 'ES', name: 'España', prefixes: ['97884', '97913'] },
  { id: 'MX', name: 'México', prefixes: ['978607', '978968', '978970'] },
  { id: 'AR', name: 'Argentina', prefixes: ['978950', '978987', '978631'] },
  { id: 'CO', name: 'Colombia', prefixes: ['978958', '978628'] },
  { id: 'CL', name: 'Chile', prefixes: ['978956'] },
  { id: 'PE', name: 'Perú', prefixes: ['978612', '9789972'] },
  { id: 'UY', name: 'Uruguay', prefixes: ['9789974', '9789915'] },
  { id: 'VE', name: 'Venezuela', prefixes: ['978980'] },
  { id: 'EC', name: 'Ecuador', prefixes: ['9789942', '9789978', '9789907'] },
] as const

export type CountryId = (typeof COUNTRIES)[number]['id']

export const isCountryId = (v: unknown): v is CountryId => COUNTRIES.some((c) => c.id === v)

export const countryName = (id: CountryId): string => COUNTRIES.find((c) => c.id === id)!.name

/**
 * Los demás países de América de habla hispana (Cuba, Bolivia, Guatemala, Costa Rica, República
 * Dominicana, Panamá, El Salvador, Nicaragua, Paraguay y Honduras): no se eligen, pero sus
 * ediciones también son en español.
 */
export const OTHER_SPANISH_PREFIXES = [
  '978959',
  '9789917', '97899905', '97899954', '97899974',
  '9789929', '97899922', '97899939',
  '9789930', '9789968', '9789977',
  '9789945', '97899934',
  '9789962',
  '97899923', '97899961', '97899983',
  '97899924', '97899964',
  '97899925', '97899953', '97899967', '97899989',
  '97899926', '97899979',
]

/** El ISBN en 13 cifras para mirar su prefijo (de 10, sin recalcular el dígito de control). */
const to13 = (isbn: string) => (isbn.length === 10 ? `978${isbn}` : isbn)

/** El país (de los que se pueden elegir) del ISBN de una edición. */
export function isbnCountry(isbn: string | undefined): CountryId | undefined {
  if (!isbn) return undefined
  const d = to13(isbn)
  return COUNTRIES.find((c) => c.prefixes.some((p) => d.startsWith(p)))?.id
}

export const isOtherSpanishIsbn = (isbn: string) => OTHER_SPANISH_PREFIXES.some((p) => to13(isbn).startsWith(p))
