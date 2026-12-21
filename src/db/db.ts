/**
 * Base de datos local (IndexedDB con Dexie): la copia principal de los datos.
 * La interfaz lee siempre de aquí y nunca espera a la red.
 *
 * Migraciones: cada cambio de esquema añade un `this.version(n + 1)` nuevo con
 * su `.upgrade()` si hace falta transformar datos. Las versiones anteriores no
 * se tocan nunca: Dexie las encadena al abrir una base antigua.
 */
import Dexie, { type Table } from 'dexie'
import type { Book, CoverCheck, Edition, HttpCacheEntry, Reading, Settings, Work } from '../lib/model'

export class IncipitDB extends Dexie {
  books!: Table<Book, string>
  readings!: Table<Reading, string>
  settings!: Table<Settings, string>
  works!: Table<Work, string>
  editions!: Table<Edition, string>
  covers!: Table<CoverCheck, number>
  http!: Table<HttpCacheEntry, string>

  constructor(name = 'incipit') {
    super(name)
    // v1 (21-12-2026): esquema inicial de la 2.0.
    // Solo se indexa lo que se consulta; el resto de campos se guarda igual.
    this.version(1).stores({
      books: 'id, status, workId, *goodreadsIds, updatedAt, deleted, match.state',
      readings: 'id, bookId, end, updatedAt, deleted',
      settings: 'id, updatedAt',
      works: 'id',
      editions: 'id, workId, isbn13, isbn10',
      covers: 'coverId',
      http: 'url, fetchedAt',
    })
  }
}

export const db = new IncipitDB()
