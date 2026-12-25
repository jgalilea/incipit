import { describe, expect, it } from 'vitest'
import { detectLanguage } from './detectLanguage'
import { cutForTranslation, translationSource } from './translationSource'

describe('idioma de una sinopsis', () => {
  it.each([
    ['en', 'Originally published in 1954, this is the story of a hobbit and the ring that was lost for centuries.'],
    ['es', 'Barcelona, 1945. El librero lleva a su hijo al Cementerio de los Libros Olvidados, donde todo cambia.'],
    ['es', '*Nada* es la primera novela de Carmen Laforet. Andrea llega a Barcelona para estudiar Letras.'],
    ['es', '¿Quién mató a la señora Ackroyd?'],
    ['fr', 'Dans une petite ville, les habitants sont pris par la peste et le docteur est seul avec ses malades.'],
    ['de', 'Die Geschichte von einem Mann, der eines Morgens erwacht und sich in ein Ungeziefer verwandelt sieht.'],
    ['it', 'Il nome della rosa è un romanzo che si svolge nel Medioevo, dove un frate e il suo allievo indagano.'],
    ['pt', 'Uma história sobre um homem que não quer sair do seu país, mas a vida leva os dois para longe.'],
    ['ca', "La història d'una noia i els seus amics, que viuen amb aquest secret a la ciutat, però no el diuen."],
    ['ru', 'Роман о судьбе нескольких семей на фоне войны.'],
    ['ja', '少年は海辺の町で不思議な猫と出会う。'],
    ['zh', '这是一部关于宇宙文明的科幻小说。'],
  ])('%s', (lang, text) => expect(detectLanguage(text)).toBe(lang))

  // Sinopsis de una frase (revisión independiente, 25-12-2026): con las españolas salía «Traducir».
  it.each(
    Object.entries({
      es: [
        'Un clásico de la literatura universal.',
        'En un lugar de la Mancha vivía un hidalgo.',
        'La historia de una familia en la España de posguerra.',
        'Una novela sobre el amor y la pérdida.',
        'Primera entrega de la saga que ha conquistado a millones de lectores.',
        'Un viaje al centro de la Tierra.',
        'Tres mujeres, un secreto y una ciudad que no perdona.',
        'El regreso de Sherlock Holmes.',
      ],
      en: [
        'A classic of world literature.',
        'The story of a family in postwar Spain.',
        'A novel about love and loss.',
        'Three women, one secret.',
        'He never came back.',
        'An unforgettable journey to the centre of the Earth.',
      ],
      fr: [
        'Un classique de la littérature universelle.',
        "L'histoire d'une famille dans l'Espagne de l'après-guerre.",
        'Un roman sur l’amour et la perte.',
        'Trois femmes, un secret.',
        'Le retour de Sherlock Holmes.',
        'Un voyage au centre de la Terre.',
      ],
      it: [
        'Un classico della letteratura mondiale.',
        'La storia di una famiglia nella Spagna del dopoguerra.',
        "Un romanzo sull'amore e la perdita.",
        'Tre donne, un segreto.',
        'Il ritorno di Sherlock Holmes.',
        'Un viaggio al centro della Terra.',
      ],
      pt: [
        'Um clássico da literatura universal.',
        'A história de uma família na Espanha do pós-guerra.',
        'Um romance sobre o amor e a perda.',
        'Três mulheres, um segredo.',
        'Uma viagem ao centro da Terra.',
      ],
      ca: [
        'Un clàssic de la literatura universal.',
        "La història d'una família a l'Espanya de la postguerra.",
        "Una novel·la sobre l'amor i la pèrdua.",
        'Tres dones, un secret.',
        'El retorn de Sherlock Holmes.',
        'Un viatge al centre de la Terra.',
      ],
      gl: [
        'Un clásico da literatura universal.',
        'A historia dunha familia na España da posguerra.',
        'Unha novela sobre o amor e a perda.',
        'Tres mulleres, un segredo.',
        'Unha viaxe ao centro da Terra.',
      ],
    }).flatMap(([lang, list]) => list.map((text) => [lang, text])),
  )('frase corta en %s: %s', (lang, text) => expect(detectLanguage(text)).toBe(lang))

  // Segunda revisión (25-12-2026): «es» necesita una prueba a favor; con empate o poca señal, no se sabe.
  it.each([
    'Dune, a desert planet.',
    'Science fiction',
    'Science fiction, American',
    'Romanzo storico ambientato a Milano.',
    'A biografia definitiva de Marie Curie.',
    'La biografia definitiva de Marie Curie.',
    'Un assassinat en un petit poble.',
    'Fantasy novel',
    'Detective and mystery stories',
  ])('no es español: %s', (text) => expect(detectLanguage(text)).not.toBe('es'))

  it.each(['Un joven mago descubre su destino.', 'Novela ganadora del Premio Planeta.', 'Kafka en estado puro.', 'Aventuras en alta mar.'])(
    'español: %s',
    (text) => expect(detectLanguage(text)).toBe('es'),
  )

  it('lo que vale para gallego y portugués no se toma por español', () => {
    for (const text of ['O regreso de Sherlock Holmes.', 'O regresso de Sherlock Holmes.']) expect(detectLanguage(text)).not.toBe('es')
  })

  it('sin palabras conocidas, no se sabe', () => {
    expect(detectLanguage('Dune.')).toBeUndefined()
    expect(detectLanguage('')).toBeUndefined()
  })
})

describe('el texto que se traduce', () => {
  it('se limpia como al enseñarlo', () => {
    expect(translationSource('A story. ([source][1])\n\n----------\nContains:\n- x\n\n[1]: http://x')).toBe('A story.')
  })

  it('entero si es corto; si es largo, hasta el final de una frase, sin perder los párrafos', () => {
    expect(cutForTranslation('One.\n\nTwo.')).toEqual({ text: 'One.\n\nTwo.', partial: false })
    const long = `First paragraph.\n\n${'This is a sentence. '.repeat(300)}`
    const cut = cutForTranslation(long)
    expect(cut.partial).toBe(true)
    expect(cut.text.length).toBeLessThanOrEqual(3000)
    expect(cut.text.length).toBeGreaterThan(2900)
    expect(cut.text).toContain('First paragraph.\n\nThis')
    expect(cut.text.endsWith('sentence.')).toBe(true)
  })

  it('sin puntos, por una palabra; en chino o japonés, menos letras', () => {
    const words = cutForTranslation('word '.repeat(1000))
    expect(words.text.endsWith('word')).toBe(true)
    const zh = cutForTranslation('这是一个很长的故事。'.repeat(400))
    expect(zh.text.length).toBeLessThanOrEqual(1000)
    expect(zh.text.endsWith('。')).toBe(true)
  })

  it('un texto enorme o raro no atasca la limpieza', () => {
    const t0 = performance.now()
    translationSource(`${' '.repeat(200_000)}${'\n'.repeat(200_000)}x`)
    expect(performance.now() - t0).toBeLessThan(500)
  })
})
