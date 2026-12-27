# Incipit 2.0 — Análisis

Análisis de partida y lo que se comprobó durante la definición (20 y 21 de diciembre de 2026). Explica el **porqué** de las
decisiones de [decisiones.md](decisiones.md).

## 1. Punto de partida: Incipit v1

La v1 está en `main`, etiquetada `v1.0.0` y publicada en <https://jgalilea.github.io/incipit/> (GitHub Pages). La forman 56
commits y unas 5.800 líneas en React 18, Vite y TypeScript.

**Lo que se aprovecha:**
- Los 4 estados, la puntuación y las notas (`src/types.ts`).
- La búsqueda en Open Library que prefiere ediciones en español (`src/lib/openLibrary.ts`).
- El analizador del CSV de Goodreads (`src/lib/goodreads.ts`).
- El service worker hecho a mano (`public/sw.js`), con dos lecciones que no hay que perder:
  - todos los `cache.match` usan `ignoreVary` (los servidores mandan `Vary: Accept-Encoding` y sin eso nunca hay acierto);
  - las respuestas redirigidas se reescriben antes de guardarlas (`Cache.put` las rechaza, y las portadas de Open Library siempre redirigen a archive.org).
- El parseo de fechas de Goodreads anclado a mediodía UTC, para que no se desplacen un día.

**Lo que impedía llegar a lo pedido:**

| Limitación | Consecuencia |
|---|---|
| Todo en `localStorage` (unos 5 MB, síncrono) | No hay sincronización; si se borra el navegador, se pierde todo |
| Google Books exige una clave propia por usuario | Casi todo el mundo usa Open Library, con sinopsis en inglés |
| RSS de Goodreads a través de proxies CORS públicos | Un tercero ve los datos y puede alterarlos, y los proxies fallan |
| Sin relecturas, géneros normalizados ni estadísticas | No hay base para un resumen anual |
| GitHub Pages no ejecuta código de servidor | No hay dónde poner una base de datos ni esconder claves |

**Cómo importaba de Goodreads la v1, y por qué fallaba:**
- Usaba Open Library por defecto; Google Books solo con clave propia.
- Traía título, autor, ISBN, nota, estante, fecha de lectura, fecha de alta, páginas y año. **No traía** el número de relecturas, las notas, la reseña ni el formato.
- «Buscar portadas y fichas» buscaba por ISBN o por título y autor, y **se quedaba con el primer resultado sin comprobar nada**.
- **La portada era la de la obra (a menudo en inglés)**, no la de la edición española.
- Las ediciones Kindle no tienen ISBN, así que se buscaban a ciegas.

## 2. Arquitectura: primero local, todo en Cloudflare

```
 Navegador (PWA)                          Cloudflare (un solo Worker)
 ┌──────────────────────────┐             ┌──────────────────────────────┐
 │ Interfaz (React)         │             │ PWA (archivos estáticos)     │
 │ IndexedDB (Dexie)  ◄─────┼── sync ────►│ /api/sync     → D1 (SQLite)  │
 │ = copia principal        │             │ /api/libros   → catálogo +   │
 │ Emparejar, estadísticas, │             │                 caché        │
 │ exportar imágenes        │             │ /api/portada  → proxy+caché  │
 │ (aquí, no en el servidor)│             │ /api/auth     → passkeys…    │
 └──────────────────────────┘             └──────────────────────────────┘
```

- **Velocidad:** la interfaz lee siempre de IndexedDB y no espera a la red.
- **Sin conexión:** funciona entera, salvo buscar libros nuevos.
- **Coste:** el servidor solo se usa para catálogo, portadas y sincronización.
- **Un solo origen:** sin CORS y con cookies `HttpOnly` sencillas. Además, las portadas pasan por nuestro proxy, y **eso es imprescindible para dibujarlas en las imágenes exportadas**: un canvas con imágenes de otro dominio sin CORS no se puede exportar.

### Plan gratuito de Cloudflare (comprobado el 20-12-2026 en la documentación oficial)

| Recurso | Gratis | Qué implica |
|---|---|---|
| Peticiones al Worker | 100.000 al día | Los archivos estáticos no cuentan |
| CPU del Worker | **10 ms por petición** | No se pueden generar imágenes ni hacer cálculos pesados en el servidor. El Worker solo reenvía y guarda en caché |
| Subpeticiones | 50 por petición | Hay que agrupar las consultas al catálogo |
| D1, lecturas | 5 M de filas al día | De sobra con índices |
| D1, escrituras | 100.000 filas al día | El límite real; con sincronización por lotes da para miles de usuarios activos |
| D1, almacenamiento | 5 GB | Una biblioteca de 1.000 libros ocupa menos de 1 MB |
| Envío de email | **Solo a direcciones verificadas** | Los enlaces mágicos no son gratis. Con el plan de pago (5 $/mes) son 3.000 al mes. Resend también exige dominio verificado |

Cuando haga falta: Workers Paid, 5 $/mes.

## 3. Fuentes de datos de libros

| Fuente | Aporta | Problema |
|---|---|---|
| **Open Library** | Abierta, con CORS, sin clave; obras con sus ediciones; portadas | Muchas ediciones españolas sin idioma marcado; obras partidas en varias; poco manga y cómic en español; lenta (unos 1,7 s por libro con 4 en paralelo) |
| **Google Books** | La mejor cobertura de ediciones españolas, sinopsis en español | **Sin clave responde 429** (cuota diaria a cero; comprobado el 20-12-2026). Con clave, 1.000 consultas al día por defecto. Pide atribución |
| Wikipedia ES | Resúmenes en español de obras conocidas | Solo obras notables |
| Wikidata | Título en español, saga y orden, **país del autor** (para el resumen), género | Pobre en novedades |
| BNE (datos.bne.es) | Catálogo oficial español | Fiabilidad y velocidad sin comprobar |

**Tamaños de las portadas de Open Library** (comprobado): S = 36 px de ancho, **M = 180 px**, **L ≈ 300 px**.

`incipit.pages.dev` ya está ocupado.

## 4. Prueba de Open Library con 8 obras conocidas (20-12-2026)

Con títulos como los que exporta Goodreads (con la saga entre paréntesis, alguno en inglés), Open Library **identifica bien la
obra en los 8 casos**, y todas tienen ediciones en español con portada. El problema es **elegir** la edición. Una ordenación
sencilla fallaba así:

- *Sapiens* → «Una historia gráfica» (la adaptación en cómic).
- *El problema de los tres cuerpos* → «Edición ilustrada / The Three-Body Problem».
- *Cien años de soledad* y *Harry Potter* → ediciones de EE. UU. y México en vez de la española.

Además, la búsqueda directa de la v1 devolvía *Cien años de soledad* con portada en alemán o en inglés, y *El nombre del viento*
con una imagen que no era una portada. De ahí salen las reglas de la edición principal (en [decisiones.md](decisiones.md)).

## 5. Prueba con una biblioteca real de Goodreads (21-12-2026)

Exportación real de 310 libros (196 leídos, 113 pendientes, 1 leyendo). Los datos personales y los resultados libro a libro
están en `datos/importacion-goodreads/`, fuera de git. Las herramientas, en `herramientas/importacion-goodreads/`.

**Cómo es una exportación real:**
- 42 libros sin ISBN, y no solo Kindle: también 21 en papel.
- **El 55 % de las ediciones están en otro idioma** (inglés, francés, alemán, indonesio), aunque se leyeran en español. Es la edición que Goodreads asigna por defecto.
- 155 títulos llevan la saga entre paréntesis.
- Solo 25 libros tienen nota.
- 149 de 196 leídos no tienen fecha.
- No hay reseñas ni notas.
- Goodreads **no exporta la fecha de inicio**.

**Resultados del emparejador:**

| | Primera pasada | Con correcciones | Solo libros (sin 89 cómics/manga) |
|---|---|---|---|
| Con edición española | 182 de 310 (59 %) | 238 de 310 (77 %) | **187 de 221 (85 %)** |
| …con portada | — | 215 (90 %) | 176 (94 %) |
| …de España | — | 194 (82 %) | 179 (96 %) |
| Sin edición española en Open Library | 97 | 44 | 22 |
| Sin encontrar | 28 | 28 | 12 |

**Correcciones que más mejoraron el resultado** (todas en las reglas de [decisiones.md](decisiones.md)):
1. Deducir el idioma de la edición por el ISBN cuando Open Library no lo marca. Es la que más ganó.
2. Comprobar el autor también por sus nombres alternativos.
3. Comparar con los títulos de las ediciones españolas y no solo con el de la obra.
4. Pedir las ediciones paginadas, porque Dune daba error con más de 1.000.
5. Unificar la editorial de cada saga sin empeorar ningún tomo.

**Lo que falta:**
- **Libros sin traducir o sin publicar:** lo correcto es quedarse en el idioma original.
- **Ediciones españolas que Open Library no tiene:** Google Books, en el futuro.
- **Autoediciones y obras de fans:** revisión manual.
- **Cómics y manga en español,** muy mal cubiertos por Open Library. Quedan fuera del foco.

**Problemas detectados que hay que resolver al construir:**
- **Las ediciones en catalán, euskera y gallego también tienen ISBN 978-84.** Se eligió una edición en catalán para *Inferno* (Columna) y para *Origen* (labutxaca).
- **Las ediciones «Spanish Edition» de CreateSpace** (autoedición en Amazon de dudosa legalidad) se colaban como principales, como en *Casino Royale*.
- **Títulos bilingües** («La espada rota / The Broken Sword»).
- **La detección de cómics solo por los temas de Open Library da falsos positivos** (*El gran Gatsby*, *1984*, *El hobbit*), porque mezcla los temas de las adaptaciones.

## 6. Seguridad y privacidad

- CSP estricta, ningún script de terceros, sin analítica invasiva (Cloudflare Web Analytics sin cookies, o nada).
- Sesiones en cookie `HttpOnly; Secure; SameSite=Lax`. Toda consulta a D1 filtra por usuario con sentencias preparadas.
- Límite de peticiones en el Worker y Turnstile al crear cuenta.
- Las claves de las APIs solo como secretos del Worker. Sin proxies públicos.
- La clave anónima es aleatoria y larga: basta con SHA-256 para comprobarla, que cabe en los 10 ms de CPU.
- RGPD: exportar todo, borrar la cuenta de verdad, política de privacidad breve. Sin email casi no hay datos personales.
- **En el repositorio no entra ningún dato personal** (está en `datos/`, ignorado por git).

## 7. Riesgos

- **Cambiar de dominio hace perder los datos locales** (van ligados al origen), y las passkeys quedan atadas a `*.workers.dev`. Si algún día se compra un dominio, se pasará con la sincronización y registrando passkeys nuevas.
- **iOS borra el almacenamiento** de las webs no instaladas tras 7 días sin uso: hay que animar a instalar la PWA y a activar la sincronización.
- **La cuota de Google Books** (1.000 consultas al día) se agotaría con importaciones grandes si se usa como fuente principal: solo como respaldo y con caché.
- **Open Library es lenta:** importar 300 libros lleva varios minutos la primera vez.

## 8. La fase 1 con la biblioteca real (21-12-2026)

El emparejador de la app (`src/catalog/`, portado del prototipo) con la misma exportación de 310 libros, solo libros
(221, sin cómics ni manga). Se ejecuta con `REAL_MATCH=1 npx vitest run src/catalog/real-match.test.ts`; el detalle libro
a libro queda en `datos/importacion-goodreads/resultado-3-app.json` (fuera de git).

| | Prototipo | App |
|---|---|---|
| Misma obra que el prototipo | — | 209 de 209 encontradas |
| Sin encontrar | 12 | 12 |
| Con edición española | 187 | 187 |
| …con portada | 176 | 175 |
| …de España | 179 | 178 |
| En catalán (error) | 1 | **0** |
| Autoediciones de Amazon | 2 | 4 (ver abajo) |
| En el idioma original (sin traducción) | — | 23 |
| Confianza alta / media / baja | — | 168 / 30 / 11 |

- **Autoediciones:** en los 4 casos no hay alternativa. En uno, las 7 ediciones españolas son de CreateSpace; en otro, la
  única. Los otros dos son obras autoeditadas en su idioma original, que antes se quedaban sin edición.
- **Cómics y manga** detectados solo con el CSV: 74 de los 89 del prototipo, sin falsos positivos (ver
  [decisiones.md](decisiones.md)).
- **Las dos diferencias restantes** no son fallos. En una, el prototipo cambió la edición al unificar la editorial de la
  saga, un paso que la app también hace (en la cola), pero esta prueba no. En la otra, el prototipo eligió una edición
  «especial» porque tenía portada; la app se queda con la edición normal, que va antes en el orden de las reglas.
- La primera pasada marcó como gallega *Entre dos fuegos* por la palabra «dos», que también es castellana. Se quitaron del
  léxico gallego y vasco las palabras que existen en castellano (do, dos, das, da) y se añadieron pruebas.

**Calidad de la build** (21-12-2026, local):
- Lighthouse en móvil: rendimiento 99, accesibilidad 100, buenas prácticas 100, SEO 100.
- axe (WCAG 2.2 AA) sin errores en las pantallas principales, en claro y oscuro, con el acento azul y el amarillo.
- JavaScript al arrancar: 112 KB gzip (React 19 ~62 KB, Dexie ~30 KB, la app ~20 KB). El resto se carga bajo demanda y el
  service worker lo precarga para que funcione sin conexión.

## 9. Investigación de fuentes además de Open Library (22-12-2026)

Medido con la biblioteca real (solo libros, sin cómics). Herramientas en `herramientas/fuentes/`; resultados libro a libro
en `datos/fuentes/` (fuera de git). Solo se envían ids de Open Library e ISBN.

### Wikidata (`herramientas/fuentes/wikidata.mjs`)

Consultable desde el navegador (CORS) con SPARQL. Se llega a la obra por su «Open Library ID» (P648) y, si no lo tiene,
por el autor (Open Library guarda a menudo su id de Wikidata) y el título.

| De 209 obras emparejadas | |
|---|---|
| En Wikidata | **171 (82 %)**: 105 por enlace directo, 66 por autor y título |
| Título en español | 152 |
| Artículo en la Wikipedia en español (resumen en español) | **127** |
| País del autor (lo necesita el resumen anual) | 171 |
| Saga | **118** (Goodreads tenía 144; 14 solo en Wikidata) |
| …con número de tomo | 100 |
| …con el nombre de la saga en español | 95 («Crónica del asesino de reyes», «El legado», «Leyendas de los Otori»); **99** contando la etiqueta multilingüe (ver abajo) |
| Varias sagas a la vez (saga y universo, como Cosmere) | 9: hay que quedarse con la más concreta |

**Corrección del 23-12-2026 (países):** «país del autor» salía de todas sus nacionalidades (P27), con estados
desaparecidos: 20 países con esta biblioteca, cinco de ellos de un solo autor irlandés. Ahora es uno por autor, el país
actual de su lugar de nacimiento (P19 → P17, sin P576) o, si falta, su nacionalidad actual: **13 países** para 69
autores (1 sin país).

**Corrección del 22-12-2026:** desde 2025 Wikidata guarda muchos nombres una sola vez como etiqueta «multilingüe»
(`mul`) en vez de repetirlos en cada idioma. La saga «Harry Potter» solo tiene esa, y la app la descartaba (pedía `es` y
`en`): en Buscar no salía ninguna saga de Harry Potter. Ahora se usa español, multilingüe e inglés, por ese orden. Con
esta biblioteca: 99 sagas con nombre en español o multilingüe (antes 95) y las 118 con algún nombre.

Una muestra revisada a mano de las encontradas por autor y título: todas correctas. Algunas sagas solo tienen nombre en
inglés («The Expanse») y la numeración puede diferir de Goodreads (#0.5 frente a #1).

### BNE (`herramientas/fuentes/bne.mjs`)

`datos.bne.es` ya no deja consultar (403). El catálogo nuevo tiene **SRU** por ISBN (`catalogo.bne.es/view/sru/34BNE_INST`),
con CORS y respuesta en MARC.

| De 178 ediciones de España elegidas | |
|---|---|
| En la BNE | **155 (87 %)** |
| Con páginas | 121 (26 que Open Library no tenía; 17 con más de 10 de diferencia) |
| Título distinto del de Open Library | 16: casi siempre acierta la BNE («El principito» frente a «Principito», «Jurassic Park» frente a «Parque Jurásico»); en 2 el ISBN parece de otro libro |
| Con resumen | 7 (no sirve para sinopsis) |
| Portadas | no tiene |

Sus «series» (campo 490) son colecciones de la editorial (Bestseller, Biblioteca Michael Crichton), no sagas.

### Google Books

Sin clave responde 429 (cuota a cero), igual que el 20-12-2026. **Pendiente de medir con una clave propia.**

**Fase 5.** `herramientas/fuentes/google-books.mjs` mide qué aportaría sobre Open Library (ediciones en español, portadas,
páginas y sinopsis en español). **No se ha ejecutado contra Google** (no hay clave): solo contra un servidor falso, así que
no hay ninguna cifra.

- **Desde el navegador se puede:** `www.googleapis.com/books/v1` responde con CORS a cualquier origen (comprobado el
  26-12-2026 sobre una respuesta 429) y el *preflight* admite la clave en la cabecera `X-Goog-Api-Key` (27-12-2026). Así que
  es técnicamente posible que la app llame con la clave de cada usuario.
- **Sin saber:** cuánto aporta; si con una clave válida las respuestas y las miniaturas de portada se pueden usar igual
  desde la app (las miniaturas salen de `books.google.com`: CORS y caché sin comprobar, y habría que añadirlo a la CSP);
  cómo restringir una clave que vive en el navegador; cuánto le cuesta a un usuario sacarla; las condiciones de atribución
  y enlace que Google exige al mostrar sus datos ([branding](https://developers.google.com/books/branding)) y si permiten
  guardarlos en la biblioteca; y la cuota real (1.000 consultas al día, según lo comprobado en §3).

### Otras

- **ISBNdb:** de pago. **Hardcover:** API abierta pero centrada en libros en inglés. **Casa del Libro, Todostuslibros:** sin
  API pública. Descartadas por ahora.


### Alternativas a Wikidata para las sagas (24-12-2026, pregunta del usuario)

Tras el bloqueo de Wikimedia al Brave del usuario («tráfico SPARQL automático»):
- **La API normal de Wikidata (MediaWiki), en vez de SPARQL:** probada. Una búsqueda `haswbstatement:P648=…|P648=…`
  encuentra varias obras por su id de Open Library a la vez, `wbgetentities` trae saga y tomo, título en español y
  artículo de la Wikipedia, y admite peticiones del navegador con `Api-User-Agent`. Pero devuelve todas las
  propiedades de cada elemento (156 KB para 4 obras) y el país del autor pide tres viajes más (autor → lugar → país):
  del orden de MB por cada 20 libros, frente a decenas de KB de una consulta SPARQL. Descartado mientras el volumen
  de SPARQL sea tan bajo como ahora.
- **Open Library (campo `series` de las ediciones):** medido con la biblioteca real (respuestas en caché). De 140
  libros de saga según Goodreads, Open Library trae esa saga en 71 (51 %), otra cosa en 26 (colecciones de la
  editorial, o el nombre en otro idioma) y nada en 43. Útil como apoyo, no como sustituto.
  - **Como fuente principal** (pregunta del usuario: «usar Open Library siempre y Wikidata de respaldo»), tomando la
    primera serie con número que no se repita en libros de otros autores: de los 140 libros de saga acierta 31, pone
    otra saga o una colección en 48 y nada en 61; y de los 135 sin saga, se la inventa a 40. Con reglas más estrictas
    (sin colecciones, tomo ≤ 20, la misma saga con otro número en otro libro del autor): 35 bien, 28 mal, 36 inventadas.
    Descartado: el usuario eligió Wikidata primero y Open Library de respaldo.
  - **Como respaldo** (lo que hace la app desde el 24-12-2026, `src/catalog/olSeries.ts`, medido con su código): solo
    vale una saga con número de tomo (≤ 20), que no sea una colección y que repitan al menos dos ediciones de la obra.
    De las 163 obras sin saga en Wikidata (42 con saga en Goodreads), pone 6 bien (2 con el nombre en inglés: «Empire
    of the Vampire», «Earthsea Cycle») y 1 colección, «Ave fénix», que se añadió a la lista de colecciones. De las 20
    con saga de Wikidata sin número, completa el número de 5, solo si Open Library nombra la misma saga en alguna de
    sus etiquetas («Tales of the Otori» = «Leyendas de los Otori»); con otra saga (Cosmere frente a Mistborn), no.
    Medido otra vez tras la tercera revisión (empates, comparación por igualdad, más colecciones): 6 bien, ninguna
    inventada y 5 números completados.
- **Goodreads:** la exportación ya trae la saga en el título (`seriesSource: goodreads`), pero solo al importar.
- **BNE (campos 490/830 del MARC):** sin medir. Suele traer la colección de la editorial más que la saga.
- **Google Books:** pendiente de clave (ver arriba). **ISFDB:** solo ciencia ficción y fantasía.
- **País del autor:** sin alternativa razonable a Wikidata.

## 10. Auditoría de código, seguridad y rendimiento (23-12-2026)

Revisión de todo `src/` (con un subagente de solo lectura) más mediciones propias. Sin XSS (el Markdown se convierte en
elementos de React; no hay `innerHTML`), sin datos personales hacia fuera (solo título, autor, ISBN e ids), CSP estricta y
cero vulnerabilidades en las dependencias que llegan al navegador (4 moderadas en herramientas de compilación).

**Arreglado:**
- *Pérdida de datos:* varias escrituras (cambio de estado, editar, unificar sagas, idioma por saga) guardaban una copia
  del libro leída antes y pisaban lo escrito mientras tanto por el usuario o las tareas de fondo. Ahora releen dentro de
  la transacción (pruebas que fallan con el código anterior). Notas y progreso se guardan también al ocultarse la app,
  con un apunte síncrono que se aplica al volver a abrirla.
- *Datos de fuera:* copias JSON (v2 y v1) validadas campo a campo; ids comprobados antes de ir a una URL o a SPARQL;
  solo https y solo los sitios permitidos; CSV exportado protegido contra fórmulas; números del CSV de Goodreads
  acotados.
- *Robustez:* pantalla de error en vez de en blanco (con «Guardar una copia de mis datos»); router que aguanta
  direcciones mal codificadas; avisos donde antes se fallaba en silencio (imagen del resumen, importación, deshacer).
- *Red y almacenamiento:* peticiones iguales compartidas, máximo por sitio, `Retry-After`; caché de respuestas recortada
  a 30 días; portadas L en caché aparte; recorte del service worker cada 50 escrituras; una portada lenta ya no queda
  marcada como mala para siempre.
- *Rendimiento:* con 1.000 libros y la CPU 4× más lenta, el estante pasa de 1,1 s a 0,6 s (listas por tandas),
  reordenar de 0,84 a 0,33 s; «atrás» vuelve al mismo sitio en listas largas; el estante recuerda orden y filtro.
- *Emparejamiento:* el título canónico se compara limpio (2 de 310 ediciones cambian con la biblioteca real: «Dios
  emperador de Dune» gana portada) y «original» en obras escritas en español elige el español.

**Pruebas:** de 139 a 293 unitarias y de 33 a 38 de extremo a extremo (más una de rendimiento con 1.000 libros). La
cobertura de la lógica pasa del 24 % al 100 % de líneas en emparejamiento, ediciones, enriquecimiento, Wikidata e
importación; las pantallas se prueban de punta a punta con Playwright.

## 11. Capacidad de la sincronización en el plan gratuito (23-12-2026)

Pedido por el usuario tras probar la fase 3. **Sin sincronizar no hay límite:** la app son archivos estáticos (no
cuentan en las peticiones del Worker) y los catálogos se consultan desde el navegador de cada uno. Los límites solo
afectan a quien activa la sincronización.

**Medido, no supuesto:**
- Tamaño de los registros con la exportación real de Goodreads (310 libros y 199 lecturas), ya emparejados y completados
  y con sus relojes por campo: **1,4 KB por libro** y **0,35 KB por lectura** (1,1 KB con 20 marcas de progreso). La
  biblioteca entera ocupa ~490 KB.
- Filas escritas en la D1 de producción con las pruebas del usuario: activar con 13 registros costó ~59 filas, es
  decir, **~4 por registro nuevo** (la fila, sus dos índices y el contador de bytes de la cuenta) y ~3 por registro que
  cambia.
- CPU del Worker por petición (V8, sin contar la base de datos, que no es CPU): un cambio normal, **0,3 ms**; bajar 500
  registros a otro dispositivo, 3 ms; subir 100 KB nuevos, 3–5 ms; fundir 70 libros que cambiaron en los dos lados, 6–8
  ms. Con lotes de 200 KB, fundir llegaba a **15 ms** y se pasaba de los 10 ms del plan gratuito: desde ahora los lotes
  son de 100 KB y, si el servidor falla con un lote, el cliente lo parte. (Después, 64 KB en el cliente y 96 KB y 150
  registros como mucho en el servidor: ver «Límites de la plataforma» en sincronizacion.md.)

**Cuotas del plan gratuito** (documentación de Cloudflare, 23-12-2026): 100.000 peticiones al día y 10 ms de CPU por
petición en el Worker; en D1, 5 millones de filas leídas y 100.000 escritas al día, 500 MB por base de datos y 5 GB en
total (10 bases). Al pasar un límite diario, D1 da error a todos hasta las 00:00 UTC.

**Supuestos:** 0,65 lecturas por libro (como en la biblioteca real) y una lectura media de 0,5 KB; ~25 % más en D1 por
índices y páginas. Un usuario activo hace ~40 peticiones al día (abrir la app, volver a ella, cada cambio, cada minuto
mientras la usa y cada 5 minutos si solo está a la vista) y escribe ~15 filas (2–3 avances de progreso, a veces un libro nuevo o terminado, y la sesión renovada).

| Biblioteca | Registros | Ocupa en D1 | Cuentas que caben (500 MB) | Activar cuesta | Altas al día (solo eso) |
|---|---|---|---|---|---|
| 50 libros | ~85 | ~0,1 MB | ~5.000 | ~350 filas | ~285 |
| 300 libros (como la del usuario) | ~500 | ~0,65 MB | **~770** | ~2.000 filas | ~50 |
| 1.000 libros | ~1.650 | ~2,1 MB | ~240 | ~6.600 filas | ~15 |
| 3.000 libros | ~4.950 | ~6,5 MB | ~75 | ~20.000 filas | ~5 |

Uso diario, que no depende tanto del tamaño:
- **Peticiones:** 100.000 / 40 ≈ **2.500 usuarios activos al día** (1.000 si usan mucho la app).
- **Filas escritas:** 100.000 / 15 ≈ **6.600 activos al día**.
- **Filas leídas:** ~10 por sincronización más, de vez en cuando, contar la biblioteca entera (al abrir «Sincronizar» o
  añadir un libro nuevo): ~9.000 activos al día con 300 libros, ~1.000 con 3.000. Lo que más lee es el QR a la vista:
  consulta la cuenta cada 4 s y cada consulta cuenta todos los registros (con 300 libros, ~75.000 filas por QR abierto 10
  minutos). Se puede abaratar con un contador en `users`, como el de bytes.
- Importar Goodreads con la sincronización activa cuesta ~13 filas por libro (alta más las pasadas del emparejamiento y
  del enriquecimiento): ~4.000 filas por una biblioteca de 300.

**Conclusión:** en el plan gratuito, lo que limita es **el espacio** (una sola base de 500 MB): unas **770 cuentas con
bibliotecas como la del usuario**, ~5.000 con bibliotecas pequeñas. El uso diario aguanta miles de usuarios activos antes
de ser un problema. El riesgo real son las **avalanchas de altas** (unas 50 al día con 300 libros): si se pasara de las
100.000 filas escritas, la sincronización fallaría para todos hasta medianoche UTC. Si algún día crece: un tope diario de
altas, repartir las cuentas en varias bases (×10 en el plan gratuito) o el plan de pago (5 $/mes: 5 GB incluidos, unas
7.700 cuentas de 300 libros, 0,75 $ por GB más; 10.000 cuentas así costarían ~6 $/mes).

Límite por cuenta: 20.000 registros y 20 MB, es decir, unos **12.000 libros** como mucho.

**Repartir las cuentas en varias bases (23-12-2026, pregunta del usuario).** Viable y bastante robusto, porque los datos
de cada cuenta no se cruzan con los de otra: cada cuenta vive entera en una base y las bases no dependen entre sí. Lo
delicado es saber a qué base ir. Hay que llevar la base dentro de los identificadores (la sesión, el id de usuario que
devuelven las passkeys, el código de vinculación) y, para entrar con la clave, que no lleva nada, buscarla en las 10
bases a la vez (10 lecturas indexadas) o en una tabla índice pequeña. Son unas 200 líneas, sus pruebas y 10 bases que
crear. **Pero solo multiplica el espacio** (×10, hasta los 5 GB por cuenta de Cloudflare): las filas leídas y escritas
al día son por cuenta de Cloudflare, no por base, así que el riesgo de las avalanchas de altas sigue igual. **No merece la
pena todavía:** con 0,65 MB por biblioteca de 300 libros, hacen falta ~400 cuentas así para llegar a la mitad de la base.
Conviene vigilar el tamaño de la base y decidir al llegar a ~250 MB entre esto y el plan de pago (5 $/mes, 10 GB por base
y límites diarios mucho mayores), que es más sencillo.

**Cómo sobreviven otras apps de lecturas** (búsqueda del 23-12-2026; lo que no es de fuente oficial, marcado):
- **The StoryGraph:** gratis con una suscripción opcional, *Plus* (4,99 $/mes o 49,99 $/año en la App Store de EE. UU.):
  estadísticas avanzadas, más recomendaciones, votar el plan de trabajo y soporte prioritario. Su fundadora eligió
  suscripciones y no anuncios para no depender de anunciantes, y en su boletín cuenta que muchos pagan sobre todo «para
  apoyar». Que no tiene financiación externa lo dice un blog de terceros.
- **Hardcover:** gratis, con una suscripción opcional de *Supporter* (4,99 $/mes o 49,99 $/año en EE. UU.; 5,99 €/59,99 €
  en Europa). Que el equipo es pequeño y sin capital riesgo lo dice un blog de terceros.
- **BookWyrm:** software libre y federado. Cada servidor lo mantiene su comunidad con donaciones (Patreon, Open
  Collective); sin anuncios ni inversores.
- De Literal y Oku no encontré información fiable.

Tienen red social, recomendaciones y catálogo propio en sus servidores, y eso cuesta mucho más. Incipit guarda los datos
en el dispositivo y el servidor solo sincroniza, así que el coste se queda cerca de cero mientras sea pequeña. Si
creciera, las salidas habituales son una suscripción o un botón de apoyo voluntario. Es una decisión de producto, sin
tomar.

## 12. Fase 4: medidas (25-12-2026)

### Géneros con la biblioteca real (209 libros, sin cómics)

| Fuente | Con datos | Con género tras las reglas |
|---|---|---|
| Wikidata (propiedad «género», P136) | 157 | 156 |
| Open Library (temas de la obra) | 153 | 125 |
| BNE (campos 655 y 653) | 72 | 69 |
| Las tres | 189 | **179 (86 %)** |

Wikidata y Open Library coinciden en el género principal en 92 de 115 (medido con las reglas de prueba). Las reglas
definitivas (`src/catalog/genreRules.ts`) dan **179 de 209 (85,6 %)**: `REAL_GENRES=1 npx vitest run
src/catalog/genres-real.test.ts`, con los datos que recoge `herramientas/fuentes/generos.mjs`. La cifra es de las reglas
solas: en la app además se descartan las materias de la BNE cuando su título es de otro libro y se hereda el género de la
saga. Fallos vistos: *La compañía negra* sale ciencia ficción; quedan tomos sin género en sagas con el resto etiquetado
(La Torre Oscura, Geralt, Otori). Google Books no se ha medido (sin clave).

### Explorar por temática, contra Open Library de verdad

Los temas de Open Library los pone cualquiera: sin filtrar, en ciencia ficción salían primero *Harry Potter* y *Juego de
tronos*, en cómic *El arte de la guerra* y en juvenil una novela erótica para adultos. Cada resultado pasa además por las
reglas de género con sus temas (`src/catalog/themes.ts`). Cuántos quedan de los primeros 40:

| Tema | Quedan | Tema | Quedan |
|---|---|---|---|
| Fantasía | 26 | Narrativa | 24 de 80 |
| Ciencia ficción | 23 | Poesía y teatro | 21 |
| Terror (`horror tales`) | 40 | Cómic y manga | 30 |
| Policiaca | 36 | Ensayo | 30 |
| Thriller | 23 | Historia | 14 |
| Histórica | 20 | Biografía y memorias | 25 |
| Romántica | 24 | Divulgación | 22 |
| Aventuras | 31 | Juvenil | 30 |
| Humor | 24 | Infantil | 12 |

Por eso se piden de 40 en 40 y, si quedan menos de 12, hasta tres páginas por toque. Ajustes que salieron de mirar los
casos: cómic exige que al menos el 7,5 % de los temas sean de cómic (fuera *Hamlet* o *Cumbres borrascosas*, con alguna
adaptación); historia usa temas más estrechos y admite una señal de ficción; divulgación exige un tema de ciencia y quita
biografías; juvenil e infantil, dos temas de ese público y ninguna señal de adultos. Sigue pasando: *Haunting Adeline*
(novela explícita para adultos) sale en Fantasía, Romántica y Thriller, porque las señales de adultos solo filtran Juvenil
e Infantil.

### Modelos para traducir sinopsis (8 sinopsis públicas, con la cuenta del usuario)

| Modelo | Resultado | Neuronas por sinopsis | Tiempo |
|---|---|---|---|
| `@cf/meta/m2m100-1.2b` | Corta a las 200 palabras-token (todas las largas) y comete errores graves (inventa nombres) | 11–18 | 6–10 s |
| **`@cf/google/gemma-4-26b-a4b-it`** (elegido) | Completas y bien traducidas | 7–14 (~10) | 4–10 s |

Con 10.000 neuronas al día gratis para toda la cuenta, unas 1.000 traducciones al día. Se manda como mucho 3.000 letras
(1.000 en chino o japonés), cortadas al final de una frase: con el tope de 1.500 palabras-token de respuesta sobra (unas
900 en lo medido). La CPU del Worker al traducir, sin contar la IA: ~1 ms con una ficha de obra de 200 KB.

### El arranque de la app

El JS al arrancar estaba en 119,7 de 120 KB. Los textos que solo usan pantallas que se cargan aparte salieron de
`strings.ts` a módulos propios (360 textos comprobados idénticos): quedó en 115,7 KB, y al acabar la fase en 116 KB. ZXing
va aparte (14 KB comprimidos) y solo se carga al escanear.

## 13. Fase 5: medidas antes de optimizar (26-12-2026)

Con el código de la app en `3d59e5e`, en el equipo de desarrollo (i5-12450H). Datos sintéticos (`tests/e2e/biblioteca.ts`),
sin salir a la red. Los resultados en crudo están en `datos/medidas/antes/` (fuera de git). Para repetirlo igual después:

```sh
npm run build && MEDIR=despues npx playwright test medidas        # pantallas y llamadas (~11 min)
MEDIR=despues npx vitest run src/sync/medidas.test.ts             # sincronización y D1
```

**Método.** Pantallas: CPU ×4, mediana de 3 vueltas recargando la app; el tiempo se mide dentro de la página, de la acción
al fotograma que enseña el resultado. Las portadas, ya descargadas (JPEG sintéticos de ~11 KB en la caché del service
worker). Llamadas: cada petición de fuera tarda 400 ms y las respuestas tienen un tamaño parecido al real. El equipo no
está aislado: diferencias de menos del 10 % no dicen nada, y algún caso baila más (abajo).

### Pantallas (ms)

El estante «Leídos» tiene 214, 712, 2.136 y 3.560 libros. «Estante entero» es después de bajar hasta el final.

| Acción | 300 | 1.000 | 3.000 | 5.000 |
|---|---:|---:|---:|---:|
| Arranque en frío (Biblioteca) | 300 | 405 | 1.262 | 1.928 |
| Abrir «Leídos» | 95 | 102 | 134 | 160 |
| Filtrar / ordenar / cuadrícula (primera tanda) | 13–57 | 25–63 | 37–75 | 43–80 |
| Estante entero: bajar hasta el final | 234 | 1.062 | 5.111 | 10.868 |
| Estante entero: la tanda más lenta | 129 | 222 | 408 | **579** |
| Estante entero: pasar a lista | 99 | 307 | **930** | **1.844** |
| Estante entero: abrir un libro | 142 | 293 | **836** | **1.518** |
| Estante entero: volver atrás | 155 | 453 | **1.481** | **2.194** |
| Estante entero: filtrar | 18 | 44 | 132 | 248 |
| Resumen (año) | 73 | 103 | 182 | 273 |
| Resumen «Siempre» | 133 | 283 | **830** | **1.421** |
| Estadísticas «Siempre» | 59 | 113 | 314 | **516** |
| Biblioteca (volver) | 67 | 136 | 359 | **617** |
| **Imagen «Completa» 9:16** | 645 | 1.237 | 3.249 | 5.253 |
| Imagen «Muro» | 542 | 688 | 2.625 | 4.838 |
| Imagen «Tipográfica» (sin portadas) | 183 | 227 | 354 | 465 |

En negrita, más de 500 ms. Bailan el arranque (1.187–1.944 ms con 5.000) y el «Muro» de 5.000 (3.037–5.111 ms). Los
5.000 libros no rompen nada. Con 3.000 libros y el estante cargado entero hay acciones de más de 500 ms, el umbral puesto
para plantear las listas virtualizadas.

### Memoria y disco

| | 300 | 1.000 | 3.000 | 5.000 |
|---|---:|---:|---:|---:|
| Memoria JS / nodos al arrancar | 6 MB / 2.077 | 8 MB / 6.165 | 14 MB / 17.805 | 19 MB / 29.419 |
| Memoria JS / nodos con el estante entero | 8 MB / 6.365 | 14 MB / 21.245 | 31 MB / 64.039 | 47 MB / 106.621 |
| IndexedDB | 0,5 MB | 1,6 MB | 4,6 MB | 7,6 MB |
| Cachés (armazón y portadas M) | 10 MB | 20 MB | 39 MB | 58 MB |

Con 5.000 libros hay 3.333 portadas, más de las 3.000 que admite la caché (aquí se meten directamente, sin recortar).

### En qué se va la imagen «Completa» (ms)

| Parte | 300 | 1.000 | 3.000 | 5.000 |
|---|---:|---:|---:|---:|
| Cargar las portadas | 233 | 532 | 1.476 | 2.239 |
| Dibujar | 17 | 350 | 1.263 | 1.989 |
| Pintar lo pendiente | 175 | 121 | 40 | 109 |
| Crear el PNG | 204 | 194 | 415 | 876 |
| Referencia: cargar las mismas portadas sin la app | 83 | 300 | 935 | 1.582 |
| Referencia: dibujarlas (descodificando al dibujar) | 274 | 540 | 1.409 | 2.251 |
| Referencia: solo descodificarlas, fuera del hilo principal | 41 | 99 | 294 | 316 |

- Casi todo son las **portadas**: cargarlas y dibujarlas es el 70–85 % desde 1.000 libros. El PNG, un 15 %.
- Dibujar es caro porque cada imagen se descodifica y se reduce en el hilo principal (la referencia de solo descodificar,
  que va fuera, es de 4 a 7 veces más rápida). Apunta a `createImageBitmap` al tamaño final.
- Cargarlas tarda más en la app que sueltas. El JavaScript de toda la creación (React incluido, que repinta el Resumen con
  cada portada) es un 10–13 %.
- **Los ~9 s de `large-library.spec.ts` (y el 9,1 s del plan) son sobre todo de la prueba:** allí cada portada se pide a la
  red simulada, sin caché. Con las portadas ya descargadas, con 1.000 libros son 1,2 s. En un móvil sin ellas, lo que
  tarde Open Library.

### Llamadas por recorrido

Retraso fijo de 400 ms. «En cadena»: peticiones que van una detrás de otra en la serie más larga. «Ya pedidas»: direcciones
que se habían pedido en un recorrido anterior.

| Recorrido | Peticiones | En cadena | Ya pedidas | Bajado | Se ve en |
|---|---:|---:|---:|---:|---:|
| Buscar «dune» | 3 | 3 | 0 | 2 KB | 1,6 s |
| Abrir el detalle | 9 | 6 | 0 | 194 KB | 1,9 s |
| Añadir como «Leído» | 1 | 1 | 1 | 0 | 0,2 s |
| Abrir la ficha del añadido | 2 | 1 | 1 | 0 | 0,1 s |
| Volver atrás a la búsqueda | 2 | 2 | 2 | 2 KB | 1,3 s |
| Importar el CSV de ejemplo | 25 | 12 | 0 | 589 KB | 3,4 s (todo, 8,8 s) |

- En el detalle: obra → autor → ediciones → portada → saga… una detrás de otra. Las ediciones son 188 de los 194 KB, y
  casi todo lo guardado (192 de 194 KB).
- Volver atrás repite la búsqueda y la consulta a Wikidata.
- Buscar incluye los 0,45 s de espera al escribir. El tamaño de la búsqueda no refleja aquí el ahorro de `subject`: el
  catálogo simulado tiene una sola obra para «dune».

### Sincronización y D1

Con el motor y el Worker de verdad y el D1 simulado. Las filas son las que cambia cada sentencia (con los *triggers*), no las
que factura D1, que cuenta además los índices.

| | Libros | Peticiones | Viajes a D1 | Filas escritas | Sube | Baja |
|---|---:|---:|---:|---:|---:|---:|
| Activar | 300 | 6 | 28 | 1.180 | 272 KB | 0 |
| | 1.000 | 18 | 88 | 3.922 | 908 KB | 1 KB |
| | 3.000 | 51 | 253 | 11.755 | 2,7 MB | 2 KB |
| | 5.000 | 83 | 413 | 19.591 | 4,6 MB | 3 KB |
| Un cambio | cualquiera | 1 | 4 | 3 | 0,8 KB | 0 |
| Sin cambios | cualquiera | 1 | 2 | 0 | 0 | 0 |
| Vincular otro | 1.000 | 6 | 20 | 405 | 148 KB | 976 KB |
| | 5.000 | 22 | 82 | 2.020 | 744 KB | 4,9 MB |

- Activar con 5.000 libros son 83 peticiones, cerca del límite de 120 por minuto y usuario.
- **Encontrado al medir:** un dispositivo vacío que se vincula no debería subir nada, y sube. La bajada va por páginas de
  500 registros y los libros llegan antes que sus lecturas: los que están «Leyendo» pasan un momento a «Pendiente», eso se
  sube, y al llegar la lectura vuelven a «Leyendo» y se sube otra vez. Acaba bien, pero gasta subidas y escrituras y, si
  la vinculación se corta a medias, el «Pendiente» llega a los demás dispositivos hasta que se termine. **Arreglado** en la
  fase 5 (27-12-2026): los libros se revisan al acabar la bajada (`sincronizacion.md` §4).

### Después de optimizar (27-12-2026)

Mismo método y mismo equipo (resultados en crudo en `datos/medidas/despues/`). Un cambio en la herramienta, obligado por las
tandas: el arranque espera a la primera tanda de «Leídos» del año, no a todas sus portadas.

**Qué se ha hecho**

- **Buscar:** la obra y sus ediciones se piden a la vez; las portadas candidatas, por parejas (gana la misma); el primer
  resultado se adelanta tras 0,8 s; las 20 últimas búsquedas (y sus sagas) quedan 10 minutos en memoria; la búsqueda ya no
  pide `subject`.
- **Ediciones guardadas:** solo los campos que usa la app. Con las 156 de «Dune» de verdad: 153 → 47 KB (−70 %), y todo lo
  que se calcula con ellas sale igual.
- **Listas:** «Leídos» del Resumen y de la Biblioteca, por tandas; en el estante, las filas fuera de la pantalla no se
  maquetan (`content-visibility`) y no se repintan (`memo`).
- **Portadas por adelantado:** como mucho las 3.000 que caben, por prioridad.
- **Imagen:** el aviso de progreso se actualiza como mucho diez veces por segundo. El dibujo es el de antes (abajo).

**Pantallas (ms, antes → después)**

| Acción | 300 | 1.000 | 3.000 | 5.000 |
|---|---:|---:|---:|---:|
| Arranque en frío (Biblioteca) | 300 → 301 | 405 → 468 (*) | 1.262 → 777 | 1.928 → 1.115 |
| Abrir «Leídos» | 95 → 89 | 102 → 95 | 134 → 118 | 160 → 150 |
| Estante entero: bajar hasta el final | 234 → 149 | 1.062 → 598 | 5.111 → 2.746 | 10.868 → 5.978 |
| Estante entero: la tanda más lenta | 129 → 86 | 222 → 127 | 408 → 232 | 579 → 391 |
| Estante entero: pasar a lista | 99 → 56 | 307 → 146 | 930 → 422 | 1.844 → **764** |
| Estante entero: abrir un libro | 142 → 108 | 293 → 171 | 836 → 382 | 1.518 → **674** |
| Estante entero: volver atrás | 155 → 98 | 453 → 202 | 1.481 → **519** | 2.194 → **862** |
| Resumen «Siempre» | 133 → 86 | 283 → 134 | 830 → 299 | 1.421 → 480 |
| Estadísticas «Siempre» | 59 → 60 | 113 → 103 | 314 → 233 | 516 → 373 |
| Biblioteca (volver) | 67 → 62 | 136 → 137 | 359 → 275 | 617 → 417 |
| Imagen «Completa» 9:16 | 645 → 590 | 1.237 → 1.117 | 3.249 → 2.754 | 5.253 → 4.308 |
| Imagen «Muro» | 542 → 493 | 688 → 1.198 (*) | 2.625 → 2.388 | 4.838 → 2.695 |
| Imagen «Tipográfica» | 183 → 174 | 227 → 285 (*) | 354 → 214 | 465 → 232 |

En negrita, lo que sigue por encima de 500 ms. Filtrar, ordenar, cambiar de vista con la primera tanda y las barras de
Estadísticas quedan como estaban (diferencias de pocos ms).

(*) **Repetido aparte**, con la build de antes y la de después alternadas (7 vueltas, dos veces, 1.000 libros), porque salían
peor y bailaban mucho: arranque 408 y 397 → 397 y 394 (igual); «Completa» 1.167 y 1.170 → 995 y 1.008 (−14 %);
«Tipográfica» 220 y 219 → 179 y 172; «Muro» 668 y 853 → 730 y 737. **El «Muro» es lo único que queda algo peor:** unos
70 ms sobre los ~665 ms habituales de antes (+10 %; +7 % frente a lo apuntado arriba). La build de antes tiene además
vueltas de 850 a 1.300 ms.

**Memoria:** con «Siempre» en el Resumen, los nodos bajan de 16.373 a 3.017 (1.000 libros) y de 81.008 a 8.780 (5.000), y la
memoria JS de 33 a 18 MB (5.000). El disco no cambia.

**Imagen: lo que se probó y se descartó.** Descodificar las portadas ya reducidas con `createImageBitmap` dejaba el dibujo en
el hilo principal casi en nada, pero en la app la imagen **tardaba más**: «Muro» 638 → 1.667 ms con 1.000 libros y 2.556 →
4.127 ms con 3.000, y «Completa» igual; ninguna calidad de reducción ni límite de descodificaciones lo arreglaba. Además, al
tamaño justo las portadas salían más borrosas (había que descodificar al doble). Un experimento suelto, sin la app, no lo
había enseñado. Se quitó. Quedaría dibujar en un *worker* (`OffscreenCanvas`, con las fuentes cargadas allí): no se ha
probado.

**Llamadas (mismo catálogo simulado, 400 ms por petición)**

| Recorrido | Peticiones | En cadena | Bajado | Se ve en |
|---|---:|---:|---:|---:|
| Buscar «dune» | 3 → 5 | 3 → 3 | 2 → 193 KB | 1,6 → 1,7 s |
| Abrir el detalle | 9 → 8 | 6 → 5 | 194 → 2 KB | 1,9 → 1,4 s |
| Volver atrás a la búsqueda | 2 → 0 | 2 → 0 | 2 → 0 KB | 1,3 → 0,8 s |
| Importar el CSV de ejemplo | 25 → 26 | 12 → 12 | 589 → 586 KB | 3,4 → 3,4 s |

- Las dos peticiones de más al buscar son el primer resultado adelantado: **si no se abre, esos datos se gastan en balde**
  (las ediciones de «Dune», ~150 KB). El detalle se midió con el adelanto ya terminado, que es su mejor caso.
- La petición de más al importar (y en el detalle) es la segunda portada candidata, que se comprueba a la vez que la primera.
- Lo guardado tras añadir un libro: 194 → 38 KB (las ediciones, 192 → 36 KB con los campos de relleno del simulado).
- **Sincronización y D1:** sin cambios.

**Listas virtualizadas** (3.000 libros, el estante entero cargado, CPU ×4; medido con un guion aparte, una tanda de 3)

| Acción | Solo tandas (antes) | + `content-visibility` (ahora) | Ventana (prototipo tirado) |
|---|---:|---:|---:|
| Pasar a lista | 1.031 ms | 393 ms | ~25 ms |
| Abrir un libro | 830 ms | 381 ms | ~190 ms |
| Volver atrás | 1.430 ms | 511 ms | ~200 ms |

**Recomendación: no virtualizar.** La ventana solo se nota con miles de libros y el estante bajado hasta el final (gana
200–350 ms), y cuesta una dependencia o código propio para las dos columnas del escritorio, la cuadrícula, volver al mismo
sitio y la transición de la portada, además de perder «buscar en la página» y que los lectores de pantalla vean la lista
entera. Con `content-visibility`, 3.000 libros quedan en unos 500 ms o menos; con 5.000, entre 670 y 860 ms. El prototipo
era solo de una columna y no se comprobó nada de lo anterior. **Decidido por el usuario (27-12-2026): no virtualizar.**

**Subir cada libro con sus lecturas** (27-12-2026, después de lo de arriba; `sincronizacion.md` §4): activar pasa de 6, 18,
51 y 83 peticiones a 5, 15, 41 y 67 (300, 1.000, 3.000 y 5.000 libros). En el simulador, preparar los lotes de 5.000
libros tarda ~0,2 s en total (antes ~0,13 s) y activar, ~2,3 s (antes ~2,2 s).

Visto de paso, y sin tocar: en un estante muy bajado, al volver atrás la portada no vuela de vuelta a su fila (igual antes y
después).

**Registros borrados:** un libro borrado ocupa unos 840 bytes (más sus notas) y cada lectura borrada unos 230: alrededor de
1 MB por cada mil libros borrados. **No se purgan**: podrían resucitar libros en otro dispositivo.
