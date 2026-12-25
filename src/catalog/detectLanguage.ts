/**
 * ¿En qué idioma está una sinopsis? Por las palabras más corrientes de cada uno (las que comparten
 * varios pesan menos) y por las letras y terminaciones que los delatan: muchas sinopsis de Open
 * Library están en inglés, algunas ya en español, y bastantes son de una sola frase. Módulo puro.
 */
const list = (words: string) => words.split(' ')
const WORDS: Record<string, string[]> = {
  es: list('de la el en un una que y a los las del al con por para su sus se no lo es como más pero está cuando sin este esta sobre entre hasta desde donde ha historia novela vida tres nadie todo nada muy también porque él ella hay ni ya fue ser era dos'),
  en: list('the a an and of to in is are he she his her it with that for from was this about one never who when their they story novel life on by as at all but not no two into after before'),
  fr: list('de la le les un une des du au aux et est en que qui dans pour avec ses son sur pas ne se ce cette il elle trois histoire roman vie où tout personne par plus mais sont était deux aussi'),
  it: list('di la il lo le i gli un una uno che e è in con per del della dei delle nel nella al alla si non suo sua sono tre storia romanzo vita dove tutto nessuno anche ma più da era due ha'),
  pt: list('de a o os as um uma que e é em no na do da dos das ao com por para seu sua não mas se como mais pelo pela você três história romance vida onde sobre entre até tudo ninguém também porque ela foi ser dois numa num'),
  ca: list('de la el els les un una que i a en al del dels amb per és seu seva no però més aquest aquesta sobre entre fins on història novel vida tres dones tot ningú també perquè ella hi va ser dos dues'),
  gl: list('de a o os as un unha que e é en no na do da dos das ao con por para seu súa non pero se como máis dun dunha cando sobre entre ata onde historia novela vida tres mulleres todo ninguén tamén porque ela foi ser dous dúas nunha nun cunha'),
  de: list('der die und das ist ein eine mit von den dem nicht sich auf zu im für über als er sie'),
}

/** Lo que se ve dentro de las palabras; cada coincidencia cuenta como una palabra propia. */
const HINTS: [RegExp, ...string[]][] = [
  [/[¿¡]/g, 'es', 'gl'],
  [/ñ/g, 'es', 'gl'],
  [/ción\b|sión\b|dad\b/g, 'es', 'gl'],
  [/[áí]/g, 'es', 'pt', 'gl'],
  [/ón\b/g, 'es', 'gl'],
  [/aje\b/g, 'es'],
  [/x(?=e\b)|nh/g, 'gl'],
  [/ã|õ|ç[ãõ]|lh|ss(?=ic)|ê|ô/g, 'pt'],
  [/·|ny\b|\b[dl]'|à(?=ss)|[èò]|tge|tja|rn\b/g, 'ca'],
  [/\b[dl]['’]/g, 'fr', 'it'],
  [/é(?=r)|è|ê|eau|oi|ette\b|ique\b/g, 'fr'],
  [/zz|tt|gli|zione\b|ggio\b|ss(?=ic)|\bsull['’]/g, 'it'],
  [/th|wh|ing\b|ck\b|'s\b|w/g, 'en'],
  [/sch|ß|ä|ö|ü(?!e)/g, 'de'],
]

const TIE = 0.01
const CLEAR = 0.2
/** Palabras que están en la lista española y en ninguna otra (salvo la gallega, tan cercana). */
const ONLY_ES = new Set(WORDS.es!.filter((w) => Object.entries(WORDS).every(([l, list]) => l === 'es' || l === 'gl' || !list.includes(w))))
const onlySpanish = (words: string[], common: string): boolean => words.some((w) => ONLY_ES.has(w)) || /[¿¡ñ]|ción\b|sión\b|dad\b|aje\b/.test(common)

/** Código de idioma (`es`, `en`…), o undefined si no hay forma de saberlo. */
export function detectLanguage(text: string): string | undefined {
  // Otros alfabetos: se reconocen por las letras.
  const letters = text.match(/\p{L}/gu)?.length ?? 0
  const share = (re: RegExp) => (text.match(re)?.length ?? 0) / Math.max(1, letters)
  if (share(/[\u3040-\u30ff]/g) > 0.1) return 'ja'
  if (share(/[\uac00-\ud7af]/g) > 0.3) return 'ko'
  if (share(/[\u3400-\u9fff]/g) > 0.3) return 'zh'
  if (share(/\p{Script=Cyrillic}/gu) > 0.3) return 'ru'

  const lower = text.toLowerCase().replace(/’/g, "'")
  const score = new Map<string, number>(Object.keys(WORDS).map((l) => [l, 0]))
  const add = (langs: string[], points: number) => {
    for (const l of langs) score.set(l, score.get(l)! + points)
  }
  const words: string[] = lower.match(/\p{L}+/gu) ?? []
  for (const w of words) {
    const langs = Object.keys(WORDS).filter((l) => WORDS[l]!.includes(w))
    add(langs, 1 / langs.length)
  }
  // Sin los nombres propios (salvo la primera palabra): «Sherlock» no hace inglesa una frase.
  const common = text.replace(/(?<!^\P{L}*)(?<!\p{L})\p{Lu}\p{L}*/gu, ' ').toLowerCase().replace(/’/g, "'")
  for (const [re, ...langs] of HINTS) add(langs, (common.match(re)?.length ?? 0) / langs.length)
  const ranked = [...score].sort((a, b) => b[1] - a[1])
  const [best, second] = ranked
  // Señal débil: no se sabe.
  if (best![1] < 0.2) return undefined
  // «es» quita el botón de traducir: hace falta una prueba a favor, no un empate. O va claramente por
  // delante o, empatado, tiene algo que solo es español (o gallego).
  const es = score.get('es')!
  if (es >= best![1] - TIE) {
    const rivals = ranked.filter(([l]) => l !== 'es')
    const clear = es - rivals[0]![1] >= CLEAR
    // Si solo le disputan el catalán o el francés: ellos casi nunca acaban palabras en -o, -os o -as.
    const endings = rivals.every(([l, n]) => n < es - TIE || l === 'ca' || l === 'fr' || l === 'gl') && /\p{L}{2}(?:o|os|as)(?!\p{L})/u.test(common)
    return clear || endings || onlySpanish(words, common) ? 'es' : undefined
  }
  return best![1] - second![1] < TIE ? undefined : best![0]
}
