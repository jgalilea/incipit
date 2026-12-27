# Herramientas

Scripts de apoyo de la definición de Incipit 2.0 y de investigación. No forman parte de la app.

Node no está en el `PATH` de `sh` en este equipo. Usa `~/.nvm/versions/node/v24.16.0/bin/node` o carga `nvm` antes.

## `bocetos/` — pruebas y capturas de los bocetos

Necesitan `playwright-core` y un Chromium ya instalados. `navegador.cjs` los busca en la caché de npx y de Playwright. Se puede
forzar el navegador con `CHROMIUM=/ruta/a/chrome`.

| Script | Qué hace |
|---|---|
| `prueba-propuesta.cjs [carpeta]` | **40 comprobaciones de `e-propuesta.html`:** progreso, quitar la puntuación, reglas de lecturas y deshacer, acentos, tema claro/oscuro/auto y mosaico en los 3 formatos con 12, 45 y 120 libros. Deja capturas en `[carpeta]` (por defecto, una temporal) |
| `prueba-paginas.cjs` | Carga todos los bocetos: errores de JavaScript, portadas rotas y puntuación con teclado y ratón |
| `prueba-sincronizar.cjs [carpeta]` | **24 comprobaciones de `g-sincronizar.html`** (fase 3): crear cuenta, clave, passkey, QR, vincular la tableta, cambios que viajan, sin conexión, desvincular desde el otro, vincular con la clave escrita, borrar la cuenta y tema oscuro. Deja capturas en `[carpeta]` |
| `muestras.cjs [capturas] [muestras]` | Genera exportaciones reales a 1080 y 2160 px en `bocetos/muestras/` (ignorada por git) |
| `captura.sh pagina.html salida.png [ancho] [alto]` | Captura rápida con `chrome-headless-shell` |

```sh
N=~/.nvm/versions/node/v24.16.0/bin/node
$N herramientas/bocetos/prueba-propuesta.cjs
```

Las portadas vienen de Open Library, que a veces va lenta. Las pruebas esperan a que cargue la página, no a que la red quede
inactiva.

## `importacion-goodreads/` — prototipo del emparejador

Empareja una exportación de Goodreads con Open Library: obra, ediciones en español y edición principal con las reglas de
`docs/v2/decisiones.md`. **Solo envía a Open Library el título, el autor y el ISBN.** La caché de respuestas va en
`datos/importacion-goodreads/cache/` (fuera de git, porque las búsquedas llevan los títulos del usuario). Con la caché llena,
tarda menos de un segundo; vacía, unos 9 minutos para 310 libros.

| Script | Qué hace |
|---|---|
| `emparejar.cjs <csv> <salida.json>` | El emparejador (4 consultas en paralelo, con reintentos y caché) |
| `resumen.cjs <csv>` | Radiografía del CSV: estantes, formatos, ISBN, notas, fechas… |
| `ver.cjs <csv>` | Autores principales, libros sin ISBN e ISBN que no son españoles |
| `informe.cjs <resultado.json>` | Totales del emparejamiento |
| `detalle.cjs <resultado.json> manga\|fallos\|baja\|media\|sinEs` | Detalle por categoría |
| `comics.cjs <resultado.json>` | Detección de cómics y manga, y resultados solo de libros |
| `markdown.cjs <resultado.json> <informe.md>` | Informe libro a libro en Markdown |
| `csv.cjs` | Analizador del CSV (lo usan los demás) |

```sh
N=~/.nvm/versions/node/v24.16.0/bin/node
$N herramientas/importacion-goodreads/emparejar.cjs datos/goodreads_library_export.csv /tmp/resultado.json
$N herramientas/importacion-goodreads/informe.cjs /tmp/resultado.json
```

Resultados de referencia (21-12-2026), en `datos/importacion-goodreads/`:
- `resultado-1-primera-pasada.json`
- `resultado-2-corregido.json`
- `resultado-2-con-deteccion-comics.json`
- `informe-importacion.md`

## `iconos/` — iconos de la PWA

`generar.mjs` dibuja los iconos de `public/` con Inter Tight (la «I» en blanco sobre el azul del acento, con el
subrayado de la puntuación).

```sh
~/.nvm/versions/node/v24.16.0/bin/node herramientas/iconos/generar.mjs
```

## `fuentes/` — qué aportan otras fuentes

Scripts de investigación sobre la biblioteca real. Leen y escriben solo en `datos/` (fuera de git) y en pantalla muestran
totales. A las fuentes solo van ids, ISBN, títulos o autores.

| Script | Qué hace |
|---|---|
| `wikidata.mjs` | Saga, país, título en español y Wikipedia de cada obra (`analisis.md` §9) |
| `bne.mjs` | Qué tiene el catálogo de la BNE de cada ISBN |
| `generos.mjs` | Géneros de Wikidata, temas de Open Library y materias de la BNE de cada libro (`analisis.md` §12); lo usa la prueba `REAL_GENRES=1` |
| `google-books.mjs` | Qué aportaría Google Books sobre Open Library: ediciones en español, portadas, páginas y sinopsis en español (`analisis.md` §9). Necesita clave; **aún sin ejecutar contra Google** |

### `google-books.mjs`

```sh
N=~/.nvm/versions/node/v24.16.0/bin/node
read -rs GOOGLE_BOOKS_KEY && export GOOGLE_BOOKS_KEY   # pégala y pulsa Intro: así no queda en el historial
$N herramientas/fuentes/google-books.mjs --limite 10    # una prueba corta
$N herramientas/fuentes/google-books.mjs                # todo
```

- **Clave:** en [Google Cloud](https://console.cloud.google.com/apis/credentials), activa la «Books API» y crea una clave.
  Solo se lee de `GOOGLE_BOOKS_KEY` y viaja en la cabecera `X-Goog-Api-Key`; no se escribe en ningún sitio.
- **Entrada:** la biblioteca ya emparejada (`datos/importacion-goodreads/`, sin cómics) y, si está,
  `datos/fuentes/wikidata.json`. A Google solo van título, autor e ISBN.
- **Cuota:** una consulta por segundo, como mucho tres o cuatro por libro (1.000 al día por defecto). Con un 429 o un 403
  se para; al repetirlo sigue donde se quedó (`datos/fuentes/cache-google/`).
- **Salida:** totales en pantalla y el detalle en `datos/fuentes/google-books.json`. En páginas, `sinDatoDeOpenLibrary`
  incluye las ediciones cuyas páginas no guardó el prototipo, no solo las que no las tienen.
- **Sin clave:** `GOOGLE_BOOKS_URL=http://127.0.0.1:PUERTO` (solo servidores locales) y `GOOGLE_BOOKS_PAUSA` (ms) sirven
  para probarlo; caché y resultado aparte (`…-pruebas`).

## Pruebas de la app

Están con el código (`src/**/*.test.ts` y `tests/e2e/`); cómo ejecutarlas, en [`docs/v2/README.md`](../docs/v2/README.md).
La prueba con la biblioteca real (`src/catalog/real-match.test.ts`) reutiliza la caché del prototipo y guarda lo nuevo en
`datos/importacion-goodreads/cache-v2/`.
