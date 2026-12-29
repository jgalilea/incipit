# Incipit 2.0 — Plan por fases

Las tareas se marcan `[x]` al terminarlas. El orden lo decidió el usuario: **base local → resumen anual y exportaciones →
cuentas y sincronización** (el resumen antes que la sincronización). Qué se decidió y por qué está en
[decisiones.md](decisiones.md) y [analisis.md](analisis.md).

---

## Fase 0 — Definición ✅

- [x] Análisis de lo pedido, la v1, Cloudflare y las fuentes de datos ([analisis.md](analisis.md)).
- [x] Tres rondas de preguntas y respuestas ([requisitos.md](requisitos.md)).
- [x] Etiqueta `v1.0.0` en `main` y rama `v2` (en local, **sin subir**).
- [x] Bocetos A-D y página de puntuación; propuesta final E (`bocetos/e-propuesta.html`).
- [x] Pruebas automáticas de los bocetos (`herramientas/bocetos/`).
- [x] Prototipo del emparejador de Goodreads, probado con una biblioteca real de 310 libros (`herramientas/importacion-goodreads/`).
- [x] Documentación: decisiones, análisis, requisitos y este plan.

---

## Fase 1 — Base local: la app usable a diario en el móvil

**Terminada cuando:** el usuario importa su CSV real de Goodreads, revisa los dudosos y usa la app a diario, instalada en el
móvil, sin conexión y en claro y oscuro.

### 1.1 Proyecto
- [x] Antes de empezar, decidir con el usuario si los identificadores del código siguen en inglés como en la v1 (comentarios, interfaz y commits en español en cualquier caso). **En inglés.**
- [x] Reorganizar la rama `v2`: Vite + React 19 + TypeScript estricto. Se reutiliza de la v1 lo indicado en [analisis.md](analisis.md) §1.
- [x] Vitest para la lógica y Playwright para las pruebas de extremo a extremo. Las pruebas de los bocetos sirven de referencia.
- [x] PWA con `vite-plugin-pwa` en modo `injectManifest`, conservando las lecciones del service worker de la v1 (`ignoreVary` y respuestas redirigidas).
- [x] Fuentes alojadas por nosotros (Inter Tight). Nada de Google Fonts ni CDN.
- [x] Presupuesto: ~~menos de 100 KB~~ **120 KB** de JS (gzip) al arrancar (decidido con el usuario el 21-12-2026: React 19
  y Dexie ya suman ~92). La build falla si se pasa (`scripts/bundle-budget.ts`). Hoy: 108,7 KiB. Lo pesado, bajo demanda.

### 1.2 Sistema de diseño (referencia: `bocetos/e-propuesta.html`)
- [x] Variables de diseño: claro, oscuro y los 8 acentos con sus tres variantes (relleno, texto encima, acento como texto), en claro y en oscuro.
- [x] Tema Auto (sigue `prefers-color-scheme`), Claro y Oscuro. **Por defecto, Auto. Sin parpadeo al cargar.**
- [x] Componentes:
  - secciones numeradas con filete;
  - filas de estante;
  - control segmentado;
  - botones;
  - aviso con «Deshacer»;
  - portada con portada tipográfica de respaldo;
  - mosaico de portadas;
  - barra de pestañas.
- [x] Puntuación con subrayado geométrico: deslizante accesible (teclado, `aria-valuetext`) con botón «Quitar» fuera del control. Se puede portar de `bocetos/comun/puntuacion.js`.

### 1.3 Datos locales (preparados para sincronizar)
- [x] Esquema en Dexie:
  - `obras` y `ediciones`: caché del catálogo;
  - `libros`: la entrada del usuario con `obraId`, `edicionId` y `edicionFijada`, estado, `nota` 0-10, notas, `unidadProgreso`, origen, `goodreadsId`;
  - `lecturas`: `libroId`, inicio, fin, resultado y progreso;
  - `ajustes`.
- [x] Identificadores UUID, `actualizado` y marca de borrado en cada registro, para poder sincronizar en la fase 3.
- [x] Migraciones versionadas.

### 1.4 Lógica (con pruebas unitarias)
- [x] Reglas de estado y lecturas: abrir, relectura, retomar, cerrar, descartar y deducir el estado tras editar. Solo una lectura abierta. Deshacer.
- [x] Progreso: en % por defecto, por libro, ±5 % / ±10 páginas; «Lo terminé».
- [x] Puntuación 0-10 con su palabra: de «Un suplicio» a «Imprescindible».
- [x] Días de lectura: se cuentan el primero y el último.

### 1.5 Pantallas
- [x] **Biblioteca:** «Leyendo ahora» con el editor rápido de progreso, estantes en lista y leídos del año.
- [x] **Estante:** lista con filtro y orden (título, autor, saga, fecha).
- [x] **Ficha:** datos, estado, puntuación, lecturas (editar, eliminar, deshacer), notas, sinopsis y «Cambiar edición».
- [x] **Buscar:** catálogo en español, añadir a un estado y alta manual.
- [x] **Ajustes:** acento, tema, progreso por defecto, país de las ediciones (España), importar, exportar copia y acerca de.
- [x] **Resumen:** pantalla provisional (se completa en la fase 2).

### 1.6 Catálogo (desde el navegador, directo a Open Library, que tiene CORS)
- [x] Búsqueda en español (`lang=es`), ficha de la obra y ediciones paginadas.
- [x] **Edición principal** con las reglas de [decisiones.md](decisiones.md). Se puede portar de `herramientas/importacion-goodreads/emparejar.cjs`, añadiendo lo que quedó pendiente:
  - detectar catalán, euskera y gallego;
  - penalizar CreateSpace e «Independently published»;
  - limpiar los títulos bilingües y los «(Spanish Edition)».
- [x] Portadas validadas (que existan y tengan proporción de portada) y caché en IndexedDB. La comprobación se guarda en IndexedDB; las imágenes, en la caché del service worker.

### 1.7 Importación de Goodreads
- [x] Analizar el CSV y convertir los campos (ver [decisiones.md](decisiones.md)). Las reseñas y notas privadas van a las notas, marcadas como importadas.
- [x] La biblioteca aparece **al momento** con los datos de Goodreads. El emparejamiento sigue en segundo plano: en cola, reanudable si se cierra la app, con progreso y con la app usable mientras tanto.
- [x] **Cómics y manga:** se detectan (con dos indicios) y aparecen en una lista **desmarcada**: no se importan salvo que se marquen.
- [x] Al acabar, resumen (bien / para revisar / sin encontrar) y pantalla **Revisar**:
  - confianza media y baja;
  - no encontrados (se quedan con los datos de Goodreads y portada tipográfica);
  - **idioma por saga** (español por defecto; interruptor para el original).
- [x] Fundir las entradas duplicadas de una misma obra en un libro con varias lecturas. Reimportar no duplica nada.
- [x] Probar con `datos/goodreads_library_export.csv`, comparando con `datos/importacion-goodreads/resultado-2-corregido.json` (resultados en [analisis.md](analisis.md) §8).

### 1.8 Copias
- [x] Importar el JSON exportado desde la v1 (la migración del único usuario).
- [x] Exportar una copia propia en JSON (completa) y en CSV.

### 1.9 Despliegue y calidad
- [x] **Pedir al usuario el subdominio de workers.dev** y desplegar los archivos estáticos en un Worker. La v1 sigue en GitHub Pages hasta el lanzamiento.
  Desplegado el 21-12-2026 en **https://incipit.jgalilea.workers.dev** con `npm run deploy` (`cf deploy ./dist`, configuración en
  `cloudflare.config.ts`). Sustituyó a una build antigua de la v1 que había en ese Worker. Comprobado en la URL real: CSP y
  cabeceras, rutas internas, búsqueda en Open Library real con portadas, service worker y uso sin conexión, sin errores.
- [x] Lighthouse 95 o más, accesibilidad (teclado, lectores de pantalla, contraste en los 8 acentos y los dos temas) y pruebas de extremo a extremo de los flujos principales.
  Lighthouse en móvil (build local): rendimiento 99, accesibilidad 100, buenas prácticas 100, SEO 100. axe sin errores en claro y oscuro, con el acento azul y el amarillo.

---

## Investigación pendiente — Fuentes de datos además de Open Library

Pedido por el usuario el 21-12-2026, antes de la fase 2. Open Library tiene datos de la comunidad con errores (*Jurassic
Park*: la ficha de la edición de Debolsillo dice «Parque Jurásico» y su portada, «Jurassic Park») y sinopsis casi siempre
en inglés. Hay que medir, con la biblioteca real y el mismo método que la prueba de Open Library
(`src/catalog/real-match.test.ts`), qué aporta cada fuente:

- [x] **Google Books** (medido y descartado el 28-12-2026, `analisis.md` §9): ediciones españolas, portadas y, sobre todo,
  **sinopsis en español**. Medir cobertura y calidad, y el consumo frente a la cuota de 1.000 consultas al día. La clave
  iría como secreto del Worker. Si compensa, adelantar a la fase 2 el respaldo previsto (hoy, en la fase 5).
- [x] **BNE** (datos.bne.es): catálogo oficial español. Fiabilidad, velocidad, CORS y qué datos da (títulos y editoriales
  de las ediciones españolas; sin portadas ni sinopsis).
- [x] **Wikidata y Wikipedia en español:** título en español, saga y orden, país del autor (lo necesita el resumen) y
  resúmenes en español de las obras conocidas.
- [x] **Otras:** ISBNdb (de pago), Hardcover (API abierta, centrada en inglés) y las librerías (Casa del Libro,
  Todostuslibros), que no tienen API pública utilizable. Descartar o confirmar.
- [x] **Saga y número de tomo** (pedido por el usuario el 21-12-2026; hecho con Wikidata, ver «Saga en la app»). Hoy solo la tienen los libros importados de
  Goodreads (que la lleva en el título, a menudo en inglés: «Mistborn») y los que se editan a mano; los añadidos desde
  Buscar no la traen, porque Open Library no tiene un dato fiable de saga (su campo `series` es una etiqueta de la
  comunidad, casi siempre en inglés y con pocos tomos). Medir con la biblioteca real qué fuente da saga, número y nombre
  en español: Wikidata (saga y número de tomo), Google Books, BNE. **Medido:** Wikidata da saga en 118 de 209 obras (100 con
  número, 95 con nombre en español); la BNE no tiene sagas. Resultados en [analisis.md](analisis.md) §9.
- [x] Con los resultados, decidir con el usuario qué fuentes se combinan, en qué orden y en qué fase. **Decidido el
  22-12-2026: Wikidata y BNE ya; Google Books, cuando haya clave y se mida.**
- [x] **Wikidata y BNE en la app** (`src/catalog/wikidata.ts`, `bne.ts`, `enrich.ts`, `enrichQueue.ts`): al emparejar o
  añadir, y en segundo plano para los libros que ya había.

### Saga en la app (después de la investigación)

- [x] Rellenar la saga y el número al añadir o emparejar un libro, con la fuente que resulte mejor, y pasar al español
  el nombre de la saga que viene de Goodreads cuando exista. (Wikidata; la saga escrita a mano no se toca.)
- [x] En la **lista de resultados de Buscar** (pedido el 22-12-2026): una sola consulta a Wikidata por los ids de Open
  Library de todos los resultados; la saga aparece bajo el autor al llegar, sin frenar la lista.
- [x] Mostrarla en más sitios: «Leyendo ahora», la ficha previa de Buscar y la ficha («Otros libros de la saga», con los
  tomos que tenga el usuario y su estado). Hoy solo sale en la ficha y en los estantes (con orden por saga).

---

## Fase 2 — Resumen anual y exportaciones ✅

**Terminada cuando:** el usuario genera y comparte su resumen de 2026 en 9:16, 4:5 y 1:1 desde el móvil, y se ve nítido al
hacer zoom.

- [x] ~~**Worker de Cloudflare** (`/api/portada`, `/api/libros`)~~: **descartado el 22-12-2026.** Las portadas de Open
  Library tienen CORS y se dibujan en el canvas sin proxy.
- [x] **Estadísticas** (con pruebas, `src/lib/stats.ts`):
  - libros y páginas;
  - nota media;
  - **páginas por mes** repartidas entre los días de cada lectura (usando el progreso si lo hay; sin inicio, todo al mes del fin), y el mejor mes sacado de esa línea;
  - favorito (si hay empate, lo elige el usuario);
  - relecturas;
  - **países de los autores** (Wikidata, con caché).
- [x] **Periodos:** año, mes, estación (antes «verano»; por meses completos), rango libre y «desde siempre». La lógica
  está hecha y probada. **Selector: variante A del boceto F (segmentado con flechas).**
- [x] **Pantalla Resumen** y **aviso en Biblioteca** solo del 1 de diciembre al 15 de enero (del 1 al 15 de enero, el
  Resumen se abre con el año recién terminado).
- [x] **Exportación** en 9:16, 4:5 y 1:1 (plantilla E, `src/export/render.ts`):
  - a **2160 px** de ancho;
  - portada M o L según el tamaño real de cada una;
  - mosaico con todas las portadas y el espacio sobrante centrado;
  - la imagen no depende del tema de la app.
  - Técnica: Satori + resvg en el navegador, o canvas 2D (decidirlo con una prueba de calidad y de peso). **Prueba hecha
    el 22-12-2026:** Satori + resvg pesan 1,8 MB comprimidos; canvas 2D, 5 KB, nítido a 2160 px y 4 s como mucho por
    imagen con 120 portadas reales (`tests/e2e/export-samples.spec.ts`). **Confirmado: canvas 2D.**
- [x] Compartir con la Web Share API (archivo) en el móvil; descargar en el ordenador.
- [x] **Ajustes pedidos al probar en el móvil (22-12-2026):** estaciones en vez de verano; sin zoom; Buscar más suave
  (fundido al llegar la edición, confirmación en el sitio sin saltos, estante visible tras añadir); orden de resultados
  (relevancia, año, saga, A–Z; por tomo si se busca una saga); saga también en la lista (y heredada por obras repetidas);
  autor y saga de la ficha enlazados a Buscar; marcas de **dudosos** y **datos incompletos** con aviso en la Biblioteca,
  etiqueta en los estantes, aviso en la ficha y apartado en Revisar.
- [x] **Más ajustes (23-12-2026):** elegir la edición en Buscar antes de añadir; buscar una saga la completa con los
  tomos que Open Library no devuelve; saga de los resultados antes de abrirlos; órdenes reversibles; autor y saga
  enlazados también en los resultados; «×» para cerrar el detalle y las ediciones; estantes con orden por nota, vista
  de cuadrícula y filas iguales; **países: uno por autor, donde nació** (antes todas las nacionalidades); tipográfica
  sin hueco y favorito completo; «págs.» en el calendario; muro con todos los libros; selector de periodo de altura fija.
- [x] **Cierre de la fase (23-12-2026):** desplegada en producción; el usuario generó su resumen desde el móvil y lo
  compartió con el botón «Compartir» (menú del sistema) sin problemas.
- [x] Más plantillas llamativas: **las tres del boceto F** (tipográfica, muro de portadas y calendario), elegidas el
  22-12-2026.

---

## Fase 3 — Cuentas y sincronización

**Terminada cuando:** el usuario vincula su móvil y otro dispositivo, los cambios viajan solos entre los dos y puede
desvincular y borrar la cuenta. Diseño técnico en [sincronizacion.md](sincronizacion.md). Trabajo en la rama `fase-3`.

- [x] Decisiones de producto (23-12-2026): clave en grupos de letras, lector de QR en la app, juntar bibliotecas al
  vincular y fusión por campo ([decisiones.md](decisiones.md)).
- [x] **Boceto G** (`bocetos/g-sincronizar.html`): crear cuenta, clave, QR, vincular, passkeys, dispositivos, desvincular,
  borrar la cuenta y estado de la sincronización. Validado con el usuario el 23-12-2026 con cambios: sin hablar de
  «cuenta» («Activar la sincronización»), marca discreta en la Biblioteca y desvincular dejando o borrando los libros.
- [x] Cuenta con **clave anónima** (aleatoria y larga, con QR para vincular otro dispositivo; también sirve de recuperación) y **passkeys**. Sin email.
  El QR lleva un código de un solo uso (10 minutos); la app lo lee con su propio lector (BarcodeDetector o jsQR).
- [x] D1: esquema de sincronización con cambios incrementales (cursor del servidor) y ~~gana el último cambio de cada registro~~ **gana el último cambio de cada campo**, con marcas de borrado.
- [x] Relojes por campo y registros pendientes en local (Dexie v2) y motor de sincronización en segundo plano.
- [x] Sesiones en cookie `HttpOnly`, límite de peticiones, Turnstile al crear cuenta, toda consulta filtrada por usuario.
  Además: cuotas por cuenta (20.000 registros y 20 MB), retos de passkey de un uso y borrado completo.
- [x] Ajustes → «Sincronizar dispositivos»: crear o vincular cuenta, ver la clave o el QR, cerrar sesión y **borrar la cuenta de verdad**. Política de privacidad.
- [x] Pruebas: fusión, motor y Worker en Node; de extremo a extremo con dos dispositivos sobre el Worker de verdad.
  410 pruebas de lógica (78 del Worker, 13 del motor con dos dispositivos) y 43 de extremo a extremo (cuatro de
  sincronización: QR y código, clave, passkey con el autenticador virtual, enlace /vincular y lector de QR con una
  cámara simulada; axe en las pantallas nuevas).
- [x] Despliegue: el Worker pasa a tener código (plugin de Cloudflare para Vite), base D1 y secreto de Turnstile.
  Desplegado a mano desde la rama `fase-3` el 23-12-2026, con permiso del usuario (D1 en la UE). Pasos en [README.md](README.md).
- [x] Tras probar en el móvil (23-12-2026): estado de la sincronización, varias pestañas, lotes que caben en 10 ms de CPU
  (con prueba del peor caso), mensajes de los límites del servidor y **«Borrar los datos de este dispositivo»**.
- [x] Probado con dos dispositivos de verdad (23-12-2026): juntó las dos bibliotecas. Arreglado después: los cambios del
  otro llegan sin recargar (al volver a la ventana y cada minuto con foco) y, en escritorio, el enlace de privacidad que
  se colaba junto al botón de borrar.
- [x] Pruebas de toda la sincronización y **revisión independiente** (23-12-2026): lo encontrado y arreglado, en
  [sincronizacion.md](sincronizacion.md) («Revisión independiente»).
- [x] Sagas y autores, tras probar en el ordenador (23-12-2026):
  - Al tocar la saga no salía la búsqueda por saga, las sagas de Buscar no llegaban y un libro añadido se quedó sin saga.
    La causa: la fecha de corte para repasar libros (`ENRICH_FIX`) estaba en el futuro, así que cada apertura de la app
    repasaba la biblioteca entera contra Wikidata (en el ordenador, recién vinculado y sin caché, cientos de consultas) y
    ocupaba sus dos huecos. Arreglado, y lo de fondo deja siempre un hueco libre a lo que pide el usuario y espera tras
    un 429. Además, al añadir desde Buscar se guarda la saga que decía la lista, y los libros que llegan de otro
    dispositivo sin completar se completan aquí al cabo de un minuto.
  - Autores en otro alfabeto, romanizados sin traducir (ver [decisiones.md](decisiones.md)): en la lista, la ficha previa,
    al añadir y al emparejar, y una vez en los libros que ya los tenían así.
- [x] Seguían sin salir las sagas en el ordenador (23-12-2026, noche): la causa era otra. Wikimedia bloqueaba el Brave
  del ordenador (403 de «tráfico automático», que el navegador ve como un error de CORS). La app ahora se identifica
  (`Api-User-Agent`), avisa en Buscar cuando Wikidata no responde, usa la saga de los libros guardados y no insiste
  mientras el sitio rechaza (lo de fondo para un minuto; lo del usuario, un reintento).
- [x] **Plan B de Wikidata** (23-12-2026, pedido por el usuario): si Wikidata rechaza al navegador, lo que pide el
  usuario va a través del servidor (ver [decisiones.md](decisiones.md)).
- [x] **Wikidata, lo menos posible** (24-12-2026, pedido por el usuario): de 20 en 20 al completar, una consulta de fondo
  cada 3 s como mucho, sagas de Buscar al dejar de escribir y avisos cuando va lenta (ver [decisiones.md](decisiones.md)).
- [x] **Segunda revisión independiente** (24-12-2026): un fallo crítico (lo recortado al recibir hacía que la
  sincronización no acabara) y varios medios, arreglados con sus pruebas (ver [sincronizacion.md](sincronizacion.md)).
- [x] **Wikidata, más eficiente** (24-12-2026): las obras sin enlace también van agrupadas al completar; pruebas de
  extremo a extremo de lo que se pide a Wikidata (completar, vincular, navegador rechazado) y de la nota con salto de
  línea. Alternativas medidas en [analisis.md](analisis.md) §9.
- [x] **Saga de Open Library de respaldo** (24-12-2026): si Wikidata no tiene la saga (o su número), la de las ediciones
  de Open Library que repitan al menos dos (`src/catalog/olSeries.ts`). Pruebas de lógica y de extremo a extremo.
- [x] **Tercera revisión independiente** (24-12-2026): dos fallos altos de agrupar Wikidata (libros completados para
  siempre sin datos si Open Library fallaba o si la lista de un autor prolífico llegaba al tope), tres medios (textos
  de Open Library que bloqueaban la app, nombres con tilde recortados, rechazo sin CORS repetido) y varios bajos,
  arreglados con sus pruebas (ver [sincronizacion.md](sincronizacion.md) §8).
- [x] Unir `fase-3` con `main` y cambiar el comando de Workers Builds a `npx cf deploy --prebuilt` (24-12-2026).
- [ ] Que el usuario vincule su móvil con otro dispositivo y lo use (condición de «terminada»): ya lo usa con el móvil y el
  ordenador; falta que pruebe a desvincular un dispositivo y a borrar los datos de sincronización.

---

## Fase 4 — Escáner, géneros, estadísticas, ediciones hispanas y traducción ✅

Reorganizada con el usuario el 25-12-2026: junta lo que antes estaba repartido entre la fase 4 («cuando apetezca») y
la fase 5 (géneros y estadísticas, pedida el 23-12-2026). Los géneros van antes que las estadísticas, el resumen y las
temáticas, porque los necesitan. Decisiones en [decisiones.md](decisiones.md) «Fase 4»; boceto `bocetos/h-fase-4.html`.
**Construida, probada y unida a `main` el 25-12-2026** (con permiso del usuario); la despliega Workers Builds.

**Terminada cuando:** el usuario añade un libro escaneando su ISBN con el móvil, cada libro tiene sus géneros en español
(automáticos y corregibles a mano), el resumen y las estadísticas los usan y él las ve en el móvil, puede elegir otro
país de habla hispana para las ediciones y traducir una sinopsis.

### 4.1 Datos de géneros
- [x] Medir con la biblioteca real qué da cada fuente (`analisis.md` §12). Google Books, sin medir (sin clave).
- [x] 18 géneros en español, hasta tres por libro (con boceto, aprobado).
- [x] Reglas de cada fuente a esa lista, con pruebas (85,6 % de la biblioteca real).
- [x] Guardarlos en el libro (se sincronizan) y cambiarlos a mano en la ficha; nada automático los toca.
- ~~Completar en segundo plano los libros que ya hay~~: no (el usuario no tiene biblioteca ahora). Solo los que se añadan
  o importen desde ahora.

### 4.2 Géneros y temáticas en la app
- [x] Mostrarlos en la ficha y filtrar los estantes.
- [x] También en la ficha previa de Buscar (hasta tres) y, el principal, en las filas de los estantes y en «Leyendo
  ahora» (26-12-2026, pedido por el usuario al probarlo).
- [x] En el resumen, y plantilla de imagen «Géneros».
- [x] Explorar por temática en Buscar.

### 4.3 Estadísticas avanzadas
- [x] Boceto y decisión de qué entra; pestaña dentro del Resumen (`src/lib/insights.ts`), con comparación y pruebas.

### 4.4 Escáner de ISBN
- [x] Escáner en Buscar, con respaldo sin `BarcodeDetector` y sus salidas (biblioteca, Open Library, BNE, a mano).
- [x] Probado por el usuario con su móvil (26-12-2026): funciona.

### 4.5 Ediciones de otros países de habla hispana
- [x] País en Ajustes, «También los que tengo» y los datos escritos a mano protegidos.

### 4.6 Traducir sinopsis
- [x] Traductor del navegador o Workers AI, con límites y privacidad (sin caché compartida: ver «Pendiente de decidir»).
- [x] Probada en producción: por el servidor (25-12-2026) y por el usuario en su móvil, con Brave (26-12-2026).

### Cierre
- [x] **Revisión independiente** (25-12-2026): un fallo alto (lo automático de un dispositivo pisaba lo escrito en otro),
  cuatro medios y tres bajos, arreglados con sus pruebas (ver [sincronizacion.md](sincronizacion.md) §8).
- [x] **Segunda revisión independiente** (25-12-2026), sobre todo el cambio: un fallo alto (las marcas de lo escrito a
  mano se perdían al fundir), cuatro medios y dos bajos, arreglados con sus pruebas (ídem §8).
- [x] Unir `fase-4` con `main` y desplegar (25-12-2026, con permiso del usuario).
- [x] El usuario lo ha probado todo en su móvil (26-12-2026: «Funciona todo»): **fase 4 terminada**.

---

## Fase 5 — Rendimiento, arreglos y resto

Repasada con el usuario el 26-12-2026 (requisitos.md, ronda 21). Al acabarla, la 2.0 se da por completa.

**Terminada cuando:** nada se publica sin pasar las pruebas, las mejoras de velocidad están medidas (antes y después), los
fallos conocidos están resueltos o decididos, la app está probada en Safari y Firefox y el README está al día.

**Estado (27-12-2026):** construida y unida a `main` (con permiso del usuario). **No está terminada:** queda lo sin
marcar.

### 5.1 Pruebas antes de publicar
Decidido el 28-12-2026: **publica Workers Builds, y antes pasa los tipos y las pruebas de lógica** en su comando de build;
GitHub Actions pasa todas, sin publicar. Sustituye a la opción A del 26-12-2026 (GitHub prueba y publica), que exigía un
token de Cloudflare en GitHub.
- [x] Flujo de GitHub Actions en cada push a `main` (`.github/workflows/pruebas.yml`): tipos, pruebas, build y extremo a
  extremo en Chromium, Firefox y WebKit. Pasó entero el 27-12-2026 (`f096fc2`).
- [x] Usuario: cambiar el comando de build de Workers Builds (28-12-2026; [README.md](README.md), «Publicar»).
- [x] Comprobado el 28-12-2026 que publica con el comando nuevo y que una prueba que falla lo impide.
- [x] AGENTS.md y `docs/v2/` al día.

### 5.2 Medir (antes de tocar nada)
Hecho el 26-12-2026 (en [analisis.md](analisis.md) §13).
- [x] Punto de partida con 300, 1.000, 3.000 y 5.000 libros y la CPU frenada: arranque, estantes, Resumen, Estadísticas e
  imagen; memoria y espacio en disco. Hoy, con 1.000: Biblioteca 0,8 s, estante 0,65 s, imagen 8,8 s.
- [x] Llamadas de cada recorrido (buscar, abrir el detalle, añadir, importar): cuántas, cuáles se repiten, cuáles
  esperan a otra y cuántos datos bajan.
- [x] Peticiones y filas de D1 por sincronización.

### 5.3 Optimizar
Hecho el 27-12-2026 (antes y después, en [analisis.md](analisis.md) §13).
- [x] Buscar y el detalle (hoy, varios segundos): adelantar, pedir en paralelo, pedir menos.
- [x] La imagen para compartir y las portadas (reducir al descodificar la hacía más lenta: descartado; mejora por las
  tandas, salvo «Muro» con 1.000 libros, +7–10 %).
- [x] Datos guardados: caché de respuestas, portadas y registros borrados (no se purgan).
- [x] **Listas virtualizadas: investigar** si compensan frente a las tandas de ahora (`src/ui/useIncremental.ts`), con lo
  medido en 5.2. Recomendación: no virtualizar. **Decidido por el usuario (27-12-2026): no se virtualiza.**

### 5.4 Fallos conocidos: analizarlos y resolverlos
- [x] Etiqueta de accesibilidad de las portadas sin imagen de «Leídos» en el Resumen (`label-content-name-mismatch`).
- [x] «Cambiar edición» a una sin páginas conserva las de la anterior.
- [x] Con la cuota de la cuenta llena se para toda la sincronización, también bajar.
- [x] Datos de dos ediciones mezclados si dos dispositivos completan el mismo libro sin sincronizarse.
- [x] 4 avisos moderados de `npm audit` en herramientas de la build (ninguno llega al navegador).
- [x] **Encontrado al medir** (`analisis.md` §13): un dispositivo vacío que se vinculaba a una biblioteca de más de 500
  registros pasaba los «Leyendo» a «Pendiente» y lo subía. Ahora revisa los libros al acabar la bajada.
- [x] Lo mismo **mientras otro dispositivo sube un lote grande** (decidido por el usuario el 27-12-2026): cada libro sube en
  la misma petición que sus lecturas. Lo que queda, en `sincronizacion.md` §4.

### 5.5 Otros navegadores
- [x] Pruebas automáticas en Firefox y WebKit (perfil de iPhone): el recorrido básico, escrito para local y para el flujo de
  GitHub. En local pasa en Chromium y Firefox.
- [x] Primera ejecución en WebKit (27-12-2026): el recorrido pasa. En GitHub falló solo el espía de la prueba (WebKit vuelve a
  crear `navigator.storage`); la app no tenía ningún fallo. En el equipo del usuario WebKit solo arranca con bibliotecas de
  Ubuntu extraídas aparte.
- [x] Firefox ya no pide almacenamiento persistente en la primera visita (solo cuando hay libros).
- [ ] Usuario: prueba real en iPhone y Firefox (cámara, passkeys, app instalada, compartir): lista en
  [README.md](README.md).

### 5.6 Recordatorio de copia de seguridad
- [x] Discreto, si no se sincroniza y hace tiempo que no se exporta. Con boceto antes (`bocetos/i-recordatorio-copia.html`,
  opción A). Reglas en [decisiones.md](decisiones.md).

### 5.7 Google Books: investigar
- [x] Medido el 28-12-2026 con una clave del usuario y **descartado**: unos 30 de 221 libros ganarían sinopsis y sus
  condiciones no permiten guardarla ([analisis.md](analisis.md) §9).

### 5.8 Arreglos del uso diario y cierre
- [ ] Lo que salga con el uso.
- [x] README del repositorio (27-12-2026): sincronización, escáner, géneros, estadísticas, dónde están los datos,
  navegadores y comandos comprobados, con capturas de datos inventados.

**Descartado** (26-12-2026): cómics y manga (ya hay apps para eso) y el email con enlace mágico.

---

## Pendiente de decidir o de recibir del usuario

- Fase 5, del usuario: prueba real en iPhone y Firefox (5.5).
- ~~Fase 5: listas virtualizadas (5.3)~~: decidido el 27-12-2026, no se hacen.
- ~~Fase 5: subir cada libro junto con sus lecturas (5.4)~~: decidido el 27-12-2026 y hecho.
- **Limitación conocida de las traducciones** (el usuario decidió el 25-12-2026 dejarlo así de momento): hoy cada dispositivo gasta cupo de IA por la misma
  sinopsis, porque `caches.default` solo funciona con dominio propio y la app está en workers.dev. La caché de las
  consultas a Wikidata por el servidor tiene la misma limitación. Además, **cualquiera puede agotar la cuota del día en
  unos 100 minutos desde una sola dirección** (10 por minuto, unas 1.000 traducciones al día, y la misma obra gasta cada
  vez). No cuesta dinero: hasta las 00:00 UTC nadie puede traducir por el servidor y la app lo dice. Si llega a pasar,
  las opciones son una caché compartida en D1 y un tope diario por dirección.
- ~~Dos escrituras automáticas del mismo libro podían mezclar datos de dos ediciones~~: resuelto en la fase 5, en la rama
  `fase-5` (5.4; límites en [sincronizacion.md](sincronizacion.md) §3).
- Subir y desplegar: siempre preguntando antes (un push a `main` es producción: Workers Builds lo despliega).
- Cierre de la fase 1: que el usuario confirme que usa a diario la app instalada con su biblioteca real.

---

## Futuro, por investigar (sin decidir)

- **Dominio propio** en vez de `workers.dev` (29-12-2026). Plan completo en [mudanza-dominio.md](mudanza-dominio.md). Mejor antes de
  enseñar la app a desconocidos: los datos de cada navegador van ligados a la dirección.
- **Durable Objects en vez de D1 para la sincronización** (apuntado por el usuario el 28-12-2026). Un objeto por cuenta, con su
  propia base SQLite. Hoy no hace falta: el dispositivo es la copia principal y la fusión por campo no depende del orden.
  - **Qué aportaría:** cambios al instante entre dispositivos abiertos (WebSockets), escrituras de una cuenta en cola sin
    reintentos y espacio por cuenta, en vez de los 500 MB de una sola base (unas 770 cuentas de 300 libros,
    [analisis.md](analisis.md) §11).
  - **Cuándo mirarlo:** si se quiere tiempo real o si la base se acerca a ~250 MB (el mismo umbral que para repartir cuentas en
    varias bases o pasar al plan de pago).
  - **Qué investigar:** límites y precio actuales del plan gratuito (peticiones, duración, filas y espacio), jurisdicción de la
    UE, qué gasta un WebSocket abierto con hibernación, cómo encontrar la cuenta al entrar con clave, código o passkey (haría falta
    un índice aparte, quizá en D1) y cómo migrar las cuentas que ya hay sin cortes.
  - **Se reaprovecharía:** las reglas de fusión (`src/sync/merge.ts`) y casi todo el protocolo ([sincronizacion.md](sincronizacion.md)).
