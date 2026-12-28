# Incipit

Diario de lecturas personal, en español y sin red social: qué estás leyendo, qué tienes pendiente, qué has terminado y
qué has abandonado. Es una PWA que se instala en el móvil o el ordenador y funciona sin conexión. Sin anuncios ni
analítica.

**En producción:** https://incipit.jgalilea.workers.dev

| Biblioteca | Ficha | Resumen |
|---|---|---|
| ![Biblioteca: dos libros en curso, el resumen del año y los cuatro estantes](docs/capturas/biblioteca.png) | ![Ficha de un libro con estado, puntuación y lecturas](docs/capturas/ficha.png) | ![Resumen de 2026: libros leídos, páginas, nota media, países y géneros](docs/capturas/resumen.png) |

<sub>Capturas de la app con libros y autores inventados (sin portada, Incipit dibuja una con el título).</sub>

> **Incipit 2.0** sustituye por completo a la v1. La v1 está archivada en la etiqueta
> [`v1.0.0`](https://github.com/jgalilea/incipit/tree/v1.0.0) y en la rama
> [`v1`](https://github.com/jgalilea/incipit/tree/v1).

## Qué hace

**Llevar la cuenta**

- **Biblioteca:** lo que lees ahora, con el progreso anotado sin abrir el libro (en % o en páginas), los cuatro estantes y
  los leídos del año.
- **Ficha de cada libro:** estado, puntuación del 1 al 10 con su palabra («Un suplicio»… «Imprescindible»), historial de
  lecturas y relecturas con fechas editables, géneros, notas privadas y sinopsis. Los cambios se pueden deshacer.

**Añadir libros**

- **Búsqueda** en Open Library, con preferencia por la edición en español de tu país (España, México, Argentina, Colombia,
  Chile, Perú, Uruguay, Venezuela o Ecuador): en papel, la edición normal y con portada. Se puede elegir otra.
- **Escáner de ISBN:** apunta al código de barras y sale la ficha del libro.
- **Explorar por temática** y alta a mano para lo que no está en el catálogo.
- **Importación de Goodreads** desde su CSV oficial. Cómics y manga se detectan y no se importan salvo que se marquen.
  La biblioteca aparece al momento y cada libro se busca en el catálogo en segundo plano. Al final, una pantalla para
  revisar los dudosos y elegir el idioma de cada saga.
- **Datos completados solos:** saga y número, país del autor, géneros y sinopsis en español cuando las hay (Wikidata,
  Wikipedia y la Biblioteca Nacional de España). Lo que escribes tú no se pisa.
- **Traducir** las sinopsis que no estén en español: con el traductor del navegador o, si no tiene, con la IA del
  servidor (con un límite diario).

**Mirar atrás**

- **Resumen** por año, mes, estación, entre dos fechas o desde siempre.
- **Estadísticas** del mismo periodo: géneros, ficción y no ficción, longitud, ritmo, notas, autores, décadas, abandonados
  y pendientes, con comparación con el periodo anterior.
- **Imagen para compartir** el resumen, con varias plantillas y en tres formatos (9:16, 4:5 y 1:1).

**Conservar**

- **Sincronización entre dispositivos sin cuentas de email:** una clave de 26 caracteres, vinculando con un código QR o
  con passkey.
- **Copias:** exportar en JSON (completa) o CSV, e importar una copia, también la de la v1. Si no sincronizas y hace
  tiempo que no guardas una, un aviso discreto te lo recuerda.
- **Apariencia:** tema claro, oscuro o automático y 8 colores de acento.

## Tus datos

- **Sin activar la sincronización**, la biblioteca se guarda solo en tu dispositivo (IndexedDB). Si borras los datos del
  navegador, se pierde: guarda copias.
- **Con la sincronización activada**, libros, lecturas, notas y ajustes se guardan además en el servidor de Incipit
  (Cloudflare D1, restringida a la Unión Europea), sin cifrado de extremo a extremo. No se pide email, nombre ni teléfono.
  Los datos del servidor se pueden borrar desde la app.
- **A los catálogos** (Open Library, Wikidata, Wikipedia y BNE) solo va lo necesario para encontrar cada libro: título,
  autor, ISBN e identificadores. Las portadas vienen de Open Library.

El detalle está en la política de privacidad de la propia app (Ajustes → Privacidad).

## Instalarla

Abre https://incipit.jgalilea.workers.dev y usa «Instalar aplicación» (Chrome, Edge y Android) o «Compartir → Añadir a
pantalla de inicio» (iPhone y iPad).

Versiones mínimas que exige el código: **Safari / iOS 17.5, Firefox 124 y Chrome / Edge 123**.

## Desarrollo

Requiere Node 24 (`.nvmrc`).

```sh
npm ci
cp .dev.vars.example .dev.vars   # el secreto de Turnstile en local
npm run dev                      # servidor de desarrollo, con la API y una base D1 local
npm run typecheck                # TypeScript estricto
npm test                         # pruebas de lógica y del Worker, y el presupuesto de CPU (Vitest)
npm run build                    # build de producción (falla si el JS inicial pasa de 120 KB gzip)
npm run e2e                      # extremo a extremo con Playwright, sobre la build (no necesita .dev.vars)
```

Antes de `npm run e2e`, una vez: `npx playwright install chromium firefox webkit`. En local, si Firefox o WebKit no están
o no arrancan, su recorrido se salta con un aviso. Si tu entorno cambia `XDG_CACHE_HOME` (como el OpenCode de Flatpak),
Playwright no encuentra Firefox ni WebKit: define `PLAYWRIGHT_BROWSERS_PATH=$HOME/.cache/ms-playwright`.

**Hecho con:** React 19, TypeScript, Vite, Dexie (IndexedDB), un service worker propio con Workbox y un Worker de
Cloudflare con D1 y Workers AI.

| Carpeta | Qué hay |
|---|---|
| `src/` | La app |
| `worker/` | La API (`/api/*`): cuentas, sincronización, traducción y respaldo de Wikidata |
| `tests/e2e/` | Pruebas de Playwright con un Open Library simulado |
| `herramientas/` | Scripts de investigación y pruebas de los bocetos ([léeme](herramientas/README.md)) |
| `docs/v2/` | Decisiones, plan por fases y análisis ([léeme](docs/v2/README.md)) |

## Publicación

Cada push a `main` lo publica Workers Builds de Cloudflare, que antes pasa los tipos y las pruebas de lógica. GitHub Actions
([`pruebas.yml`](.github/workflows/pruebas.yml)) pasa además las de navegador (Chromium, Firefox y WebKit). Los detalles,
en [docs/v2/README.md](docs/v2/README.md).

## Errores y sugerencias

En las [incidencias del repositorio](https://github.com/jgalilea/incipit/issues).

## Licencia

Copyright © 2026 Javier Galilea.

Incipit es software libre con la licencia [GNU AGPL 3.0](LICENSE) (solo esa versión). Puedes usarlo, estudiarlo, modificarlo
y compartirlo. Si distribuyes una versión modificada, o la ofreces como servicio web, tienes que publicar su código con la
misma licencia y conservar los avisos de autoría. Se ofrece sin ninguna garantía.

La tipografía Inter Tight tiene su propia licencia, [SIL Open Font 1.1](src/assets/fonts/LICENSE-OFL.txt). Las portadas,
sinopsis y demás datos de los libros son de sus dueños y no forman parte de este repositorio.
