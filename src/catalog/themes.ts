/**
 * Explorar por temática (fase 4): con qué temas de Open Library se pregunta por cada género y qué
 * resultados se quedan. Módulo puro.
 *
 * Los temas de Open Library los pone cualquiera: en ciencia ficción salían primero Harry Potter y
 * «Juego de tronos», en cómic «El arte de la guerra» y en juvenil una novela erótica para adultos.
 * Por eso cada resultado pasa además por las reglas de Incipit (genreRules.ts) con sus temas. Medido
 * contra Open Library el 25-12-2026. La lista de temas es cerrada: nada de lo que se escribe llega a
 * esta consulta.
 */
import type { GenreId } from '../lib/genres'
import { genresFromSources, genresOfTerm } from './genreRules'

const SUBJECTS: Record<GenreId, string[]> = {
  fantasy: ['fantasy'],
  scifi: ['science fiction'],
  horror: ['horror tales'],
  crime: ['detective and mystery stories'],
  thriller: ['thrillers'],
  historical: ['historical fiction'],
  romance: ['romance'],
  adventure: ['adventure stories'],
  humor: ['humor'],
  literary: ['literary fiction', 'psychological fiction', 'classic literature', 'fiction, literary', 'domestic fiction'],
  poetry: ['poetry'],
  comics: ['comic books, strips, etc.', 'manga'],
  essay: ['essays'],
  history: ['world history', 'historiography', 'history, ancient', 'history, modern', 'world war, 1939-1945', 'middle ages'],
  biography: ['biography'],
  popularScience: ['popular science', 'popular works', 'cosmology', 'evolution (biology)', 'physics', 'human evolution', 'neurosciences'],
  youngAdult: ['young adult fiction', 'teen fiction'],
  children: ["children's stories", "children's fiction", 'picture books'],
}

/** La parte de la consulta de un tema, o null si no es un género de la lista. */
export function themeSearch(genre: GenreId): string | null {
  const subjects = Object.hasOwn(SUBJECTS, genre) ? SUBJECTS[genre] : undefined
  if (!subjects) return null
  const quoted = subjects.map((s) => `"${s}"`)
  return quoted.length === 1 ? `subject:${quoted[0]}` : `subject:(${quoted.join(' OR ')})`
}

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

/** Temas que dicen que es una novela. */
const FICTION = /\bfiction\b|\bnovela?s?\b|ficcion|\broman\b/
const NONFICTION = /non-?fiction/
const fictionCount = (subjects: string[]) => subjects.filter((s) => FICTION.test(fold(s)) && !NONFICTION.test(fold(s))).length

/** Señales de libro para adultos (sin contar «young adult»). */
const ADULT = /erotic|dark romance|adult fiction|\bsex\b|sexual|stalk|serial murder|\brape\b|bdsm|pornograph/
const forAdults = (subjects: string[]) => subjects.some((s) => ADULT.test(fold(s).replace(/young[- ]adults?( fiction)?/g, '')))

/** Cuántos temas apuntan a un público (juvenil o infantil). */
const audienceCount = (subjects: string[], id: GenreId) => subjects.filter((s) => genresOfTerm(s).includes(id)).length

/** Señales de ciencia (para divulgación: «popular works» a secas trae autoayuda y biografías). */
const SCIENCE = /\bsciences?\b|cienc|physic|cosmo|evolution|neuro|biolog|astro|mathemat/
const SOCIAL = /political science|social science|science fiction/

/** ¿Se queda este resultado al explorar el género, con los temas que trae de Open Library? */
export function themeKeeps(genre: GenreId, subjects: string[]): boolean {
  const genres = () => genresFromSources({ openLibrary: subjects })
  switch (genre) {
    case 'literary': {
      // Los clásicos no suelen llevar más temas de género: valen si las reglas no ven otro.
      const g = genres()
      return !g.length || g.includes('literary')
    }
    case 'popularScience':
      // La consulta ya pide divulgación o ciencia: fuera las novelas, las biografías y lo que no hable de ciencia.
      return (
        fictionCount(subjects) < 2 &&
        subjects.some((s) => SCIENCE.test(fold(s)) && !SOCIAL.test(fold(s))) &&
        !genres().includes('biography')
      )
    case 'comics': {
      // Un clásico con alguna adaptación al cómic («Hamlet», «Cumbres borrascosas») tiene muy pocos temas de cómic entre muchos.
      const comic = subjects.filter((s) => genresOfTerm(s).includes('comics')).length
      return genres().includes('comics') && comic / subjects.length >= 0.075
    }
    case 'history':
      // Las guerras y las épocas arrastran novelas: una señal de ficción como mucho.
      return fictionCount(subjects) <= 1 && subjects.some((s) => /histor/.test(fold(s)))
    // El público va el último en los géneros y se quedaría fuera: se cuentan sus temas.
    case 'youngAdult':
      return audienceCount(subjects, 'youngAdult') >= 2 && !forAdults(subjects)
    case 'children':
      return audienceCount(subjects, 'children') >= 2 && !forAdults(subjects) && !genres().some((g) => g === 'thriller' || g === 'horror')
    default:
      return genres().includes(genre)
  }
}
