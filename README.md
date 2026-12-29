<div align="center">
  <img src="public/icon-192.png" alt="Icono de Incipit" width="88">
  <h1>Incipit</h1>
  <p><strong>Tu diario de lecturas, en español y sin red social.</strong></p>
  <p>Qué lees, qué tienes pendiente, qué has terminado y qué has dejado a medias.</p>
  <p>
    <a href="https://github.com/jgalilea/incipit/actions/workflows/pruebas.yml"><img alt="Pruebas" src="https://github.com/jgalilea/incipit/actions/workflows/pruebas.yml/badge.svg"></a>
    <a href="LICENSE"><img alt="Licencia AGPL-3.0" src="https://img.shields.io/github/license/jgalilea/incipit?label=licencia"></a>
  </p>
  <p>
    <a href="https://incipit.jgalilea.workers.dev"><strong>Abrir Incipit →</strong></a> ·
    <a href="#empezar">Empezar</a> ·
    <a href="#qué-hace">Qué hace</a> ·
    <a href="#tus-datos">Tus datos</a> ·
    <a href="#desarrollo">Desarrollo</a>
  </p>
  <br>
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/capturas/escritorio-oscuro.png"><img src="docs/capturas/escritorio-claro.png" alt="La Biblioteca en el ordenador: dos lecturas en curso con su progreso, el aviso del resumen del año, los cuatro estantes y las portadas de lo leído en 2026" width="900"></picture>
  <p><sub>Capturas reales de la app con libros, autores y portadas inventados.</sub></p>
</div>

## Por qué

*Incipit* son las primeras palabras de un texto. Esta app nació como alternativa a Goodreads para quien lee en español y solo quiere
llevar su cuenta:

- **La edición que has leído, no la inglesa.** Busca primero la edición en español de tu país, en papel y con su portada.
- **Sin público.** No hay seguidores, comentarios ni notas de otros. Tampoco anuncios ni analítica.
- **Sin registro.** Abres la web y empiezas. Ni email ni contraseña, tampoco para sincronizar.
- **Funciona sin conexión.** Tu biblioteca vive en tu dispositivo; internet solo hace falta para buscar libros, completar sus
  datos y sincronizar.
- **Te puedes ir cuando quieras.** Exporta tu biblioteca entera en JSON o en CSV.
- **Traes lo que ya tienes.** Importa tu biblioteca de Goodreads desde su CSV oficial.

## Empezar

1. Abre **[incipit.jgalilea.workers.dev](https://incipit.jgalilea.workers.dev)**.
2. Instálala si quieres tenerla como una app más: «Instalar aplicación» en Chrome, Edge y Android, o «Compartir → Añadir a
   pantalla de inicio» en iPhone y iPad.
3. Busca un libro, escanea su código de barras o importa tu biblioteca.

**Si vienes de Goodreads:** entra en [goodreads.com/review/import](https://www.goodreads.com/review/import), pulsa «Export Library»
y abre ese archivo en Incipit desde «Ajustes → Importar de Goodreads». La biblioteca aparece al momento y cada libro se busca en el
catálogo en segundo plano. Al final puedes revisar los dudosos y elegir el idioma de cada saga. Los cómics y el manga se detectan y
no se importan salvo que los marques.

Hace falta un navegador reciente: **Safari / iOS 17.5, Firefox 124 o Chrome / Edge 123**, como mínimo.

## Qué hace

<div align="center">
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/capturas/estante-oscuro.png"><img src="docs/capturas/estante-claro.png" alt="El estante de leídos, con filtro por género y orden por fecha, título, autor, saga o nota" width="270"></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/capturas/ficha-oscuro.png"><img src="docs/capturas/ficha-claro.png" alt="La ficha de un libro: datos, géneros, estado, puntuación de 9, «Excelente», y dos lecturas con sus fechas" width="270"></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/capturas/estadisticas-oscuro.png"><img src="docs/capturas/estadisticas-claro.png" alt="Las estadísticas de 2026: libros por género y la opción de comparar con el año anterior" width="270"></picture>
</div>

### Llevar la cuenta

- **Progreso sin abrir el libro:** en % o en páginas, desde la propia Biblioteca.
- **Puntuación del 1 al 10**, cada una con su palabra: de «Un suplicio» a «Imprescindible».
- **Relecturas:** cada lectura guarda sus fechas, y las puedes corregir.
- **Notas privadas, géneros y sagas**, con los demás tomos a mano.
- **Deshacer** en los cambios de estado, las lecturas y al quitar un libro.

### Añadir libros

- **Buscar** en Open Library y elegir otra edición si la propuesta no es la tuya. Las ediciones pueden ser de España, México,
  Argentina, Colombia, Chile, Perú, Uruguay, Venezuela o Ecuador.
- **Escanear el ISBN** con la cámara.
- **Explorar por temática**, si no sabes qué leer.
- **A mano**, para lo que no esté en el catálogo.

La saga, los géneros, el país del autor y la sinopsis en español se completan solos cuando existen. Lo que escribes tú no se
pisa. Si una sinopsis está en otro idioma, se puede traducir: con el traductor del navegador o, si no tiene, con la IA del
servidor, que tiene un límite diario.

### Mirar atrás

Resumen y estadísticas por año, mes, estación, entre dos fechas o desde siempre: géneros, páginas, ritmo, notas, autores, países y
comparación con el periodo anterior. Y una imagen para compartir, si te apetece, en cinco plantillas y tres formatos (9:16, 4:5 y
1:1):

<div align="center">
  <img src="docs/capturas/imagen-completa.png" alt="Plantilla «Completa»: 22 libros leídos, el favorito, todas las portadas, páginas por mes y datos del año" width="230">
  <img src="docs/capturas/imagen-muro.png" alt="Plantilla «Muro»: todas las portadas del año a sangre y la cifra de libros" width="230">
  <img src="docs/capturas/imagen-calendario.png" alt="Plantilla «Calendario»: las portadas y páginas de cada mes" width="230">
</div>

### A tu manera

Tema claro, oscuro o automático, ocho colores de acento y estantes en lista o en cuadrícula.

## Tus datos

| | Dónde están |
|---|---|
| **Sin sincronizar** (como empieza) | Solo en tu dispositivo. Si borras los datos del navegador se pierden, así que un aviso discreto te recuerda guardar una copia |
| **Con la sincronización activada** | Tus libros, lecturas, notas y ajustes, además, en el servidor de Incipit (Cloudflare D1, restringido a la Unión Europea), **sin cifrado de extremo a extremo**. Los puedes borrar desde la app |

- **Sincronizar no pide datos personales.** La app te da una clave de 26 caracteres, que también sirve para recuperar la
  biblioteca. Otro dispositivo se vincula con esa clave, un código QR o una passkey.
- **A los catálogos** (Open Library, Wikidata, Wikipedia y la Biblioteca Nacional de España) solo va lo necesario para encontrar
  cada libro: título, autor, ISBN e identificadores. Las portadas vienen de Open Library.

El detalle está en la propia app: «Ajustes → Privacidad».

## Desarrollo

React 19, TypeScript, Vite, Dexie (IndexedDB) y un service worker propio con Workbox. El servidor es un Worker de Cloudflare con D1 y
Workers AI. Hace falta Node 24.

```sh
git clone https://github.com/jgalilea/incipit.git
cd incipit
npm ci
cp .dev.vars.example .dev.vars   # el secreto de Turnstile en local
npm run dev                      # la app y la API, con una base de datos local
```

| Comando | Qué hace |
|---|---|
| `npm run typecheck` | TypeScript estricto |
| `npm test` | Pruebas de lógica y del servidor, y su presupuesto de CPU |
| `npm run build` | Build de producción; falla si el JavaScript inicial pasa de 120 KB comprimido |
| `npm run e2e` | Pruebas de extremo a extremo sobre la build |

Antes de `npm run e2e`, una vez: `npx playwright install chromium firefox webkit`. En local, si Firefox o WebKit no arrancan, su
recorrido se salta con un aviso.

<details>
<summary>Si Playwright no encuentra los navegadores</summary>

Pasa cuando el entorno cambia `XDG_CACHE_HOME`, como el OpenCode de Flatpak. Define
`PLAYWRIGHT_BROWSERS_PATH=$HOME/.cache/ms-playwright`.

</details>

| Carpeta | Qué hay |
|---|---|
| `src/` | La app |
| `worker/` | La API (`/api/*`): cuentas anónimas, sincronización, traducción y respaldo de Wikidata |
| `tests/e2e/` | Pruebas de Playwright, con un Open Library simulado |
| `herramientas/` | Guiones de investigación y pruebas de los bocetos ([léeme](herramientas/README.md)) |
| `docs/v2/` | Decisiones, plan por fases, análisis y diseño de la sincronización ([léeme](docs/v2/README.md)) |

**Publicación:** cada push a `main` lo publica Cloudflare si pasan los tipos y las pruebas de lógica. GitHub Actions pasa además las
de navegador en Chromium, Firefox y WebKit ([detalles](docs/v2/README.md#publicar)).

**La v1** está archivada en la etiqueta [`v1.0.0`](https://github.com/jgalilea/incipit/tree/v1.0.0) y en la rama
[`v1`](https://github.com/jgalilea/incipit/tree/v1). Su copia en JSON se puede importar en esta versión.

## Errores y sugerencias

En las [incidencias del repositorio](https://github.com/jgalilea/incipit/issues).

## Licencia

Copyright © 2026 Javier Galilea.

Incipit es software libre con la licencia [GNU AGPL 3.0](LICENSE) (solo esa versión). Puedes usarlo, estudiarlo, modificarlo
y compartirlo. Si distribuyes una versión modificada, o la ofreces como servicio web, tienes que publicar su código con la
misma licencia y conservar los avisos de autoría. Se ofrece sin ninguna garantía.

La tipografía Inter Tight tiene su propia licencia, [SIL Open Font 1.1](src/assets/fonts/LICENSE-OFL.txt). Las portadas,
sinopsis y demás datos de los libros son de sus dueños y no forman parte de este repositorio.
