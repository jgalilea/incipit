# Incipit 2.0 — Decisiones

Lo decidido hasta ahora, ordenado por tema. Las respuestas originales, ronda a ronda, están en [requisitos.md](requisitos.md);
el porqué de cada decisión, en [analisis.md](analisis.md); las tareas, en [plan.md](plan.md).
Los bocetos de referencia están en `bocetos/` (la propuesta final es `e-propuesta.html`).

> Antes de cambiar una decisión de este archivo, pregúntaselo al usuario.

## Producto

- Diario de lecturas personal en español. **Sin sistema social**: ni comentarios ni puntuaciones públicas.
- Interfaz **solo en español**, con los textos centralizados por si algún día se traduce.
- Gratis mientras se pueda (Cloudflare en el plan gratuito).

## Arquitectura

- **Primero local, sincronización opcional.** IndexedDB (Dexie) es la copia principal y la interfaz nunca espera a la red.
- **Todo en Cloudflare:** un Worker sirve la PWA y, en la fase 3, la API (`/api/sync`, `/api/auth`). D1 para los datos de
  las cuentas. (`/api/libros` y `/api/portada` se descartaron el 22-12-2026: no hacen falta.)
- **Dirección:** **https://incipit.jgalilea.workers.dev** (sin dominio propio por ahora). Se despliega con el CLI `cf`.
- **Cuentas:** clave anónima con QR (también sirve de recuperación) y passkeys. Sin email hasta que haya dominio propio, porque enviar correo gratis lo exige.
- **El Worker solo reenvía las peticiones y guarda las respuestas en caché**, porque el plan gratuito da 10 ms de CPU por petición. Emparejamientos, estadísticas e imágenes exportadas se calculan en el navegador.
- No hay proxies públicos. (~~La clave de Google Books vive como secreto del Worker~~: descartado el 28-12-2026.)
- Interfaz con React + TypeScript + Vite (se reaprovecha la v1).
- **Código:** los identificadores (variables, funciones, tipos, archivos) en **inglés**, como en la v1; los comentarios, la
  interfaz y los commits, en español. Los nombres del dominio se traducen: obra → `work`, edición → `edition`,
  lectura → `reading` (decidido el 21-12-2026).
- **La app 2.0 sustituye a `src/` en la rama `v2`:** estructura nueva desde cero, portando a mano lo útil de la v1 (que sigue
  intacta en `main` y en `v1.0.0`).
- **Orden de trabajo:** base local → resumen anual y exportaciones → cuentas y sincronización.
- **Repositorio:** el mismo. **`main` es la 2.0**, unida con un merge explícito («Incipit 2.0: sustituye a la v1») para
  que el historial muestre el cambio completo. La v1 queda archivada en la etiqueta `v1.0.0` y en la rama `v1`; GitHub
  Pages deja de actualizarse y sigue sirviendo la última v1. Para pasar los datos de la v1: exportar el JSON e importarlo
  (decidido el 21-12-2026).
- **Despliegue:** Workers Builds conectado al repositorio. Cada push a `main` ejecuta `npm run build` y ~~`npx wrangler deploy`~~
  **`npx cf deploy --prebuilt`** (cambiado el 24-12-2026, al unir la fase 3: el Worker tiene código y la build va a
  `.cloudflare/output/`; Wrangler se configuraba solo como sitio estático).

## Diseño

- **Estética suiza** (boceto B): blanco y negro, rejilla, Inter Tight y un solo color de acento.
- De C se toman los **estantes en lista** y el **aviso del resumen anual**.
- **Tema:** claro, oscuro y automático. Por defecto, automático.
- **Color de acento** a elegir en Ajustes entre 8 fijos: azul (por defecto), rojo, naranja, amarillo, verde, violeta, rosa y negro (que en oscuro pasa a blanco). Cada uno define el texto que va encima y su versión legible como texto, en claro y en oscuro.
- **Libros sin portada:** portada tipográfica propia.

## Seguimiento

- **Estados:** Leyendo, Pendiente, Leído y Abandonado.
- **Puntuación:** una por libro, actualizable, en escala interna de 1 a 10 (0 = sin puntuar).
  - Se ve como un **subrayado** geométrico del color de acento, con una palabra para cada valor (de «Un suplicio» a «Imprescindible»).
  - **Se puede quitar** con un botón aparte del control.
- **Lecturas:** cada vez que se lee un libro, con inicio, fin y resultado (terminada, abandonada o en curso).
  - **Leyendo** abre una lectura con fecha de hoy. Si el libro ya estaba leído es una relectura; si estaba abandonado, se retoma.
  - **Leído** y **Abandonado** cierran la lectura abierta con fecha de hoy.
  - **Pendiente** descarta la lectura en curso.
  - Las lecturas se pueden editar y eliminar, y todo cambio se puede **deshacer**.
  - Solo puede haber una lectura abierta a la vez.
- **Progreso:** opcional y sin fricción. Va en **%** por defecto (configurable en Ajustes y por libro).
  - Se edita desde «Leyendo ahora» sin abrir el libro: arrastrar, ±5 % o escribir la cifra.
  - «Lo terminé» pasa el libro a Leídos y pide la puntuación en la misma fila.
- **Días de lectura:** se cuentan el primero y el último (empezar y acabar el mismo día = 1 día).

## Resumen anual (y exportaciones)

- **Datos:** libros (en grande), favorito al lado, todas las portadas a color, páginas por mes, páginas, nota media, países y relecturas. El nombre de la app y el año quedan en segundo plano.
- **Páginas por mes:** las páginas de cada lectura se reparten a partes iguales entre sus días. Si hay progreso registrado, se usa ese ritmo. Si falta la fecha de inicio, todas las páginas van al mes en que se terminó. El **mejor mes** sale de esta línea.
- Cada lectura cuenta en el año en que **termina**. Las terminadas sin fecha cuentan solo en «Siempre» (25-12-2026):
  libros, páginas, nota media, favorito, países, portadas y géneros, pero no las barras por mes o año, y se dice cuántas
  son. Sin ninguna fecha, «Siempre» no tiene meses ni calendario.
- **Favorito:** el de nota más alta. Si hay empate, lo elige el usuario.
- **Mosaico:** todas las portadas, al mayor tamaño que quepa. Si sobra espacio, se reparte arriba y abajo.
- **Formatos:** 9:16, 4:5 y 1:1. Se generan al **doble de la resolución de las redes** (2160 px de ancho) y con la portada en el tamaño adecuado para que aguanten el zoom. La imagen no depende del tema de la app.
- **Aviso en Biblioteca:** solo del 1 de diciembre al 15 de enero. El resto del año, el resumen sigue en la pestaña Resumen.
- **Periodos** (decidido el 22-12-2026, boceto F, variante A): control segmentado Año · Mes · Estación · Fechas · Siempre,
  con flechas ‹ › para ir al anterior y dos campos de fecha para «Fechas». Con periodos largos, las barras van por año.
  La imagen se exporta del periodo elegido.
- **Estación en vez de verano** (pedido por el usuario el 22-12-2026): primavera, verano, otoño e invierno, por meses
  completos: marzo–mayo, junio–agosto, septiembre–noviembre y diciembre–febrero («Invierno 2025–26»). Las flechas pasan
  de una estación a la anterior o la siguiente.
- **Ficha previa de Buscar** (22-12-2026): cuando llega la edición en español, la portada y el título cambian con un
  fundido y una línea explica qué edición se guardará. Al añadir, el detalle **no se cierra**: los botones se cambian
  por «✓ Añadido a Leído» con «Abrir ficha» y «Deshacer».
- **Sin zoom** (pedido por el usuario el 22-12-2026, para que parezca una app nativa): `maximum-scale=1,
  user-scalable=no` y sin zoom por doble toque. Los textos ya tienen buen tamaño y se respeta el tamaño de letra del
  sistema.
- **Orden en Buscar** (22-12-2026): Relevancia (la de Open Library, por defecto) · Año · Saga · A–Z. Si lo que buscas es
  el nombre de una saga, se ordena solo por tomo. La saga se busca para todos los resultados antes de abrirlos: primero
  por enlace directo y, para los que falten, por título y autor (dos consultas a Wikidata en total). **Si se busca una
  saga, se completa** con los tomos que Open Library no devuelve (su ficha no lleva el nombre de la saga, como «El ritmo
  de la guerra»): la lista de tomos sale de Wikidata, con su título en español y sin repetir números que ya estén.
- **País de cada autor en el resumen** (23-12-2026, el usuario eligió «donde nació»): **uno por autor**, el país en
  el que está hoy su lugar de nacimiento (Asimov → Rusia, Tolkien → Sudáfrica); si Wikidata no lo tiene, su
  nacionalidad actual. Nunca estados desaparecidos. Antes se sumaban todas las nacionalidades: con la biblioteca real
  salían 20 «países» (un autor irlandés aportaba cinco); ahora, 13. Los libros ya completados se repasan una vez.
- **Elegir la edición en Buscar antes de añadir** (23-12-2026): «Cambiar edición» en el detalle del resultado, con la
  misma lista que en la ficha. La cabecera y los datos pasan a ser los de la elegida, se puede volver a la automática y,
  al añadir, se guarda fijada (como al cambiarla en la ficha).
- **Autor y saga enlazados también en el detalle de los resultados de Buscar** (23-12-2026). Buscar guarda lo que se
  escribe en la dirección, así que «atrás» vuelve a la búsqueda anterior (también al volver de una ficha).
- **Libros repetidos** (23-12-2026, confirmado tras la auditoría): si dos libros acaban emparejados con la misma obra de
  Open Library, se funden solos en uno (lecturas, notas y datos juntos). Una obra es un libro: leerlo en otro idioma es
  otra lectura del mismo libro. Evita duplicados al importar.
- **Quitar un libro sin entrar a editarlo** (23-12-2026): botón «Quitar de la biblioteca» al final de la ficha; se
  quita al momento, con «Deshacer» en el aviso (sin pregunta de confirmación).
- **Vista de cuadrícula en los estantes** (23-12-2026): botón a la derecha de los órdenes para pasar de lista a
  cuadrícula (solo portadas, con la nota en una esquina si la tiene). Se recuerda en el dispositivo.
- **Orden por nota en los estantes** (23-12-2026): de mayor a menor por defecto, reversible; sin nota, al final.
- **Selector de periodo de altura fija** (23-12-2026): año, mes, estación, fechas y «siempre» ocupan lo mismo, para que
  lo de abajo no se mueva al cambiar; «Siempre» muestra desde cuándo cuenta.
- **Órdenes reversibles** (22-12-2026, en Buscar y en los estantes): tocar otra vez el orden activo lo invierte, con una
  flecha ↑/↓ que indica el sentido. Lo que no tiene el dato (año, saga) va siempre al final. La relevancia no se invierte.
- **Autor y saga enlazados** en la ficha (22-12-2026): al tocarlos se busca por ese término.
- **Libros por revisar** (22-12-2026, el usuario eligió «las dos cosas»): se marcan en la app los **dudosos** de la
  importación (sin revisar) y los que tienen **datos incompletos** (sin páginas o sin portada), cada uno con su aviso, y
  la Biblioteca lleva a «Revisar».
- **Ediciones de otros países de habla hispana:** se eligen en Ajustes (hecho en la fase 4; ver más abajo).
- **Compartir a otras apps** (Instagram, Reddit…): ya lo hace el botón «Compartir» con la Web Share API, que abre el
  menú del sistema. Solo existe en HTTPS, así que en la copia local por IP no aparece; se prueba al desplegar.
- **Plantillas de la imagen** (decidido el 22-12-2026, boceto F): la E y tres más: **tipográfica** (cartel sin portadas),
  **muro de portadas** (a sangre, con una placa del acento; corregido el 22-12-2026 a petición del usuario: salen
  **todos** los libros y la placa no tapa ninguno; y el 23-12-2026: **sin recortar ninguna portada**, todas con su forma
  2:3 y tan grandes como quepan; lo que sobra es la placa del acento, con la cifra en el hueco más grande) y **calendario** (los meses con sus portadas y páginas).
- **Técnica de la imagen** (decidido el 22-12-2026 tras la prueba): canvas 2D. Satori + resvg pesaban 1,8 MB comprimidos;
  canvas, 5 KB, nítido a 2160 px.
- **Sin Worker de portadas** (decidido el 22-12-2026): las portadas de Open Library tienen CORS y se dibujan en el canvas
  sin proxy. El despliegue sigue siendo solo de archivos. Se recuperaría con muchos usuarios o para esconder la clave de
  Google Books.

## Cuentas y sincronización (fase 3)

Decidido con el usuario el 23-12-2026. El diseño técnico está en [sincronizacion.md](sincronizacion.md).

- **Clave de la cuenta:** 26 caracteres sin letras que se confundan, en grupos de 4 («K7QF-2M9X-HB4T-…»). Es la cuenta y
  la forma de recuperarla. El servidor solo guarda su hash.
- **Vincular otro dispositivo:** con un **lector de QR dentro de la app** (en iPhone, los enlaces abren Safari y no la app
  instalada), escribiendo el código o la clave, o con passkey. El QR lleva un código de un solo uso que caduca a los
  10 minutos (detalle técnico: así una foto de la pantalla no da acceso para siempre).
- **Si el dispositivo que se vincula ya tiene libros, se juntan** con los de la cuenta; los de la misma obra se funden
  solos. No se pierde nada.
- **Gana el último cambio de cada campo** (antes, «de cada registro»): si en el móvil cambias la nota y en el ordenador
  las notas del mismo libro, se conservan los dos cambios.
- **Boceto G** (`bocetos/g-sincronizar.html`), revisado por el usuario el 23-12-2026:
  - **La interfaz no habla de «cuenta»** (pedido por el usuario: «crear cuenta» suena a usuario, email y contraseña). Se
    dice «Activar la sincronización», «Ya sincronizo otro dispositivo», «Clave», «Dejar de sincronizar» y «Borrar mis
    datos del servidor». Por dentro sigue habiendo una cuenta anónima.
  - **Estado en la Biblioteca, siempre y discreto:** bajo la fecha, un cuadrado y una palabra («Sincronizado»,
    «Sincronizando», «Sin conexión», «Desvinculado»). Solo si la sincronización está activada o se acaba de perder.
  - **Desvincular este dispositivo** ofrece dos salidas: dejar los libros en él o borrarlos de él.
  - Confirmaciones en el sitio (sin ventanas emergentes), como en Buscar.
- **El enlace del QR (`/vincular#código`) pide confirmación** antes de vincular (23-12-2026, tras la revisión
  independiente; pendiente de que el usuario lo vea): un enlace así lo puede mandar cualquiera y, sin preguntar, subía la
  biblioteca a la cuenta de otro. El lector de QR de la app no pregunta.
- **«Borrar los datos de este dispositivo»** (decidido con el usuario el 23-12-2026): en Ajustes → Tus datos, aparte de
  la sincronización. Deja la app como recién instalada (libros, lecturas, notas, ajustes y cachés), con confirmación en el
  sitio y un enlace para exportar antes. Si la sincronización está activa, antes desvincula el dispositivo: el servidor y
  los otros dispositivos no cambian (necesita conexión para eso). No hay «borrar en todos los dispositivos»: para eso
  están «Borrar mis datos del servidor» y este botón.
- **Los datos sincronizados, en la Unión Europea** (decidido por el usuario el 23-12-2026): la base D1 `incipit` se creó
  con jurisdicción UE. Lo dice la política de privacidad.

## Catálogo y ediciones

- Fuentes: Open Library, ~~Google Books~~ (descartado el 28-12-2026), Wikipedia ES y Wikidata. Se cruzan por ISBN y se guardan en caché.
- **Cada libro apunta a una obra y muestra su edición principal**, elegida automáticamente. Las reglas, por orden:
  1. En el idioma en que se leyó (por defecto, español).
  2. De España (ISBN 978-84), configurable en Ajustes.
  3. En papel, no ebook ni audio.
  4. La edición normal: se penalizan las ilustradas, gráficas, bilingües, estuches y packs.
  5. Con portada válida.
  6. Con ISBN-13 y número de páginas.
- Si el usuario **fija una edición**, la app nunca la vuelve a cambiar.
- **La app se presenta a Wikidata** con la cabecera `Api-User-Agent: Incipit/2.0 (https://github.com/jgalilea/incipit)`
  (decidido con el usuario el 23-12-2026), como pide la política de Wikimedia (https://w.wiki/4wJS). Motivo: Wikimedia
  bloqueó el Brave del ordenador del usuario (403, «Automated SPARQL traffic… is not permitted»), seguramente por el pico
  de consultas del fallo de la fecha de corte; otro navegador del mismo equipo seguía funcionando. Identificarse no lo
  levantó al momento. Si Wikidata no responde, Buscar lo dice, usa la saga de los libros guardados y no insiste. No se
  escribió a Wikimedia (decisión del usuario).
- **Plan B de Wikidata: a través del servidor si rechaza al navegador** (decidido con el usuario el 23-12-2026). Los
  catálogos se siguen consultando desde el navegador de cada uno; solo si Wikidata lo rechaza (403/429, o sin respuesta
  legible), lo que pide el usuario (Buscar, la ficha previa) va por `POST /api/wikidata` y se recuerda una hora (mientras,
  no se insiste desde el navegador). Lo de fondo (completar la biblioteca) nunca va por el servidor: confirmado con el
  usuario el 24-12-2026 («no queremos que bloqueen el servidor»); un navegador rechazado deja sus libros pendientes
  hasta que Wikidata lo vuelva a aceptar, y el servidor ni acepta las consultas que solo hace lo de fondo. No cuentan
  como rechazo un tiempo agotado (Wikidata va lenta) ni lo que el navegador corta al recargar la página. El servidor no es un
  intermediario abierto: recibe el tipo de consulta y sus datos y la arma con las mismas funciones que la app
  (`src/catalog/sparql.ts`), con 60 consultas por minuto y por IP, se presenta con el contacto de la app en el
  User-Agent y no guarda ni registra lo consultado (lo dice la página de privacidad). Además, 600 consultas por minuto
  entre todos y caché de un día en Cloudflare para las repetidas (segunda revisión independiente, 24-12-2026; esa caché
  no actúa en workers.dev, solo con dominio propio: visto el 25-12-2026).
- **Wikidata, lo menos posible** (pedido por el usuario el 24-12-2026: «trata de limitar esto al máximo; si es necesario,
  pon un mensaje en la app mientras se usa Wikidata y va lenta»):
  - Completar la biblioteca pregunta de 20 en 20 libros: una consulta para los que Wikidata enlaza con Open Library y,
    para los demás, una con las obras de sus autores y otra con los datos de las encontradas por título (desde el
    24-12-2026; antes, dos por libro). Un libro detrás de otro, como mucho una consulta de fondo cada 3 s, y si Wikidata
    no responde o rechaza al navegador la pasada se para (y no vuelve a preguntar desde el navegador durante esa hora).
    Un libro que no se pudo completar se reintenta como mucho una vez al día. Una biblioteca de 300 libros: unas 45
    consultas en unos 3 minutos (antes del 24-12-2026, unas 650, varias por segundo).
  - Vincular otro dispositivo no le pide nada a Wikidata: los libros llegan completados (prueba de extremo a extremo).
  - Buscar pide las sagas 0,8 s después de los resultados, y no las pide si se sigue escribiendo.
  - Avisos: en la Biblioteca, «Completando N libros con Wikidata… Va despacio a propósito» (desde 5 libros); en Buscar,
    «Buscando las sagas en Wikidata, que va lenta…» si tardan más de 3 s.
- **Nombres de autor en alfabeto latino, sin traducirlos** (decidido con el usuario el 23-12-2026: «quiero romanizar los
  nombres pero no traducirlos al español; Leo Tolstoy se quedaría así»). Open Library da a muchos autores en su alfabeto
  («Лев Толстой», «村上春樹»): se cambian por su nombre de Wikidata multilingüe o en inglés («Leo Tolstoy», «Haruki
  Murakami») o, si no lo tiene, por el nombre personal de su ficha. Los que ya están en alfabeto latino no se tocan.
- Si una sinopsis no está en español, se muestra como es, con un botón «Traducir»: el traductor del navegador si lo hay y,
  si no, Workers AI, y la traducción se guarda en el dispositivo (ver «Fase 4»).

## Fase 5: alcance (26-12-2026)

Decidido con el usuario; tareas en [plan.md](plan.md).

- **Cómics y manga, fuera** de Incipit: ya hay otras apps. **Email con enlace mágico, fuera.**
- ~~**Nada se publica sin pasar las pruebas**, con GitHub Actions, que prueba y, si todo pasa, publica (opción A)~~.
  **Cambiado el 28-12-2026 (usuario, opción B):** sigue publicando Workers Builds, que antes pasa los tipos y las pruebas de
  lógica. Las de navegador se pasan en GitHub, pero no impiden publicar.
- **Licencia: AGPL-3.0** (usuario, 28-12-2026), a nombre de Javier Galilea. Quien publique una versión modificada, también como
  web, tiene que compartir su código. No prohíbe cobrar; se descartaron MIT y PolyForm Noncommercial.
- **Google Books, descartado** (usuario, 28-12-2026: «si la ganancia es tan poca y está tan limitada, elimina google books»).
  Aporta sinopsis nuevas a unos 30 de 221 libros y sus condiciones no dejan guardarlas ([analisis.md](analisis.md) §9).
- **Recordatorio discreto de copia de seguridad.**
- El README del repositorio se rehace al final de la fase.

## Recordatorio de copia de seguridad (fase 5)

Boceto I (`bocetos/i-recordatorio-copia.html`), opción A: aviso en la Biblioteca, debajo de «Leyendo ahora», y la fecha de la
última copia en Ajustes. El usuario pidió además «Activar la sincronización» (26-12-2026).

- **Sale** solo si este dispositivo no sincroniza, con 10 libros o más, 30 días desde la última copia en JSON (o, sin ninguna,
  desde que hay libros aquí) y, si hubo copia, con algún cambio desde entonces.
- **Botones:** «Guardar copia», «Activar la sincronización» (si se vuelve sin activarla, el aviso sigue) y «Ahora no» (30 días).
  La confirmación ocupa el mismo recuadro, para que nada se mueva, hasta salir de la pantalla.

Decidido al construir (revisable):

- «Desde que hay libros aquí» es la primera vez que la Biblioteca los ve en este dispositivo, no el `addedAt` (los de Goodreads
  son de hace años). Quien ya usaba la app empieza a contar al abrir esta versión.
- **Cambios:** libros y lecturas, borrados incluidos; no los ajustes. Lo que escriben las tareas automáticas no cuenta.
- **Cuentan como copia** todas las descargas en JSON (Ajustes, antes de borrar, la pantalla de error y el aviso); el CSV no.
  Restaurar una copia en un dispositivo **sin libros** también, con la fecha en que se hizo; juntarla con libros que ya había, no.
  No se puede saber si el usuario canceló la descarga en el navegador.
- Las fechas son de cada dispositivo (no se sincronizan), se borran con «Borrar los datos» y, si el reloj se atrasa, las que
  queden en el futuro pasan a ser de ahora.

## Navegadores (fase 5)

- Versiones mínimas que exige el código: **Safari/iOS 17.5, Firefox 124 y Chrome/Edge 123** (`light-dark()`,
  `AbortSignal.any`).
- El almacenamiento persistente se pide solo cuando ya hay libros: Firefox lo pregunta con un aviso.
- ~~Un fallo del recorrido básico en Firefox o WebKit impide publicar (usuario, 26-12-2026)~~: con la opción B
  (28-12-2026), GitHub avisa pero ya está publicado. En local, el que no arranque se
  salta con un aviso.

## Fase 5: decidido al construir (27-12-2026)

Unida a `main` el 27-12-2026 (con permiso del usuario). Lo marcado «usuario» se decidió al aprobar el plan (requisitos.md, ronda 22); el resto se
puede revisar.

- **Publicar:** Workers Builds, con las pruebas de lógica delante (usuario, 28-12-2026). GitHub solo prueba, sin secretos.
- **CPU del Worker:** 6 ms en local; en GitHub el límite se escala con una carga de referencia medida en la misma máquina,
  y nunca baja de 6.
- **Velocidad:** la obra y sus ediciones se piden a la vez; volver a una búsqueda reciente no la repite (20 búsquedas, 10
  minutos, en memoria); el primer resultado se adelanta tras 0,8 s (usuario), aunque gasta peticiones si no se abre; de las
  ediciones se guardan solo los campos que se usan; los «Leídos» van por tandas. La imagen se dibuja como antes: reducir
  al descodificar la hacía más lenta ([analisis.md](analisis.md) §13).
- **Listas virtualizadas: no** (usuario, 27-12-2026). Se quedan las tandas y `content-visibility`.
- **Cada libro sube con sus lecturas** (usuario, 27-12-2026), en la misma petición, para que otro dispositivo que
  sincronice a media subida no pase un «Leyendo» a «Pendiente» ([sincronizacion.md](sincronizacion.md) §4).
- **Registros borrados:** no se purgan (podrían resucitar libros en otro dispositivo).
- **«Cambiar edición»** vacía lo que la nueva edición no tiene.
- **Sin espacio en la cuenta:** se sigue bajando y lo local queda pendiente.
- **Ediciones mezcladas:** los datos de la edición llevan el mismo reloj y al fundir gana un lado entero
  ([sincronizacion.md](sincronizacion.md) §3). No se cambia la fusión ni el Worker.
- **`npm audit`:** `overrides` de `glob` solo para `workbox-build`; 0 avisos.

## Fase 4: géneros, estadísticas, escáner, país y traducción (25-12-2026)

Decidido con el usuario sobre el boceto H (`bocetos/h-fase-4.html`), salvo lo marcado como decidido al construir
(revisable). Medidas en [analisis.md](analisis.md) §12. Unida a `main` el 25-12-2026.

### Géneros
- **18 géneros en español** (usuario): Fantasía, Ciencia ficción, Terror, Policiaca, Thriller, Histórica, Romántica,
  Aventuras, Humor, Narrativa, Poesía y teatro, Cómic y manga (ficción); Ensayo, Historia, Biografía y memorias,
  Divulgación (no ficción); Juvenil e Infantil (público). Hasta tres por libro y el primero es el principal; Juvenil e
  Infantil nunca van delante de otro.
- **Fuentes:** Wikidata (consulta aparte, solo de fondo; el servidor la rechaza), BNE (655 y 653) y temas de Open Library.
  Si no dan nada, el género principal de la saga cuando dos tomos coinciden.
- **Solo para los libros que se añadan o importen desde ahora** (usuario: ahora no tiene biblioteca): no hay pasada por los
  ya completados. Un libro antiguo recibe géneros si se le ponen a mano o cambia de obra o de edición automática.
- Los puestos a mano no los cambia nada automático; «Volver a los automáticos» los busca otra vez.
- Si falla una fuente se guardan los de las demás y el libro queda pendiente para añadir los que faltan (como mucho una
  vez al día); vacío por un fallo no se guarda ni hereda el de la saga (revisión independiente, 25-12-2026). La cola trabaja en
  tandas de 50 para pedirlos en una consulta; el filtro de estantes encuentra cualquiera de los tres géneros y el Resumen
  cuenta solo el principal.

### Estadísticas
- Pestaña dentro del Resumen, con el mismo periodo: géneros y ficción/no ficción, longitud, ritmo, notas, autores,
  décadas de primera publicación, abandonados y pendientes (a hoy). Tocar una barra lista sus libros.
- Comparar con el año, mes o estación anterior; no con «Fechas» ni «Siempre».
- Al construir: se cuentan libros distintos (el ritmo, lecturas con inicio y fin); un libro cuyo principal es Juvenil o
  Infantil no es ficción ni no ficción; cinco autores; las décadas anteriores a 1950, juntas; barras horizontales.
- **Sin** estado de ánimo, gráficos propios ni idioma.

### Imagen, explorar y escáner
- **Quinta plantilla, «Géneros»** (usuario): sobre el acento, «Sobre todo, …» y los libros por género. Solo con dos géneros
  o más en el periodo; las otras cuatro no cambian.
- **Explorar por temática** en Buscar cuando no hay nada escrito: los más leídos en español según Open Library, filtrados
  por las reglas de género. El tema va en la dirección.
- **Escáner de ISBN** (botón en Buscar): ya en la biblioteca → su ficha; en Open Library → ficha previa con la edición
  escaneada, que se guarda **fijada** (usuario); si no, alta con los datos de la BNE (solo ISBN de España); y si tampoco,
  alta a mano con el ISBN. Un fallo de red no es «no está». `BarcodeDetector` y, si no, `@zxing/library` (usuario).

### País de las ediciones y datos escritos a mano
- España, México, Argentina, Colombia, Chile, Perú, Uruguay, Venezuela y Ecuador (Ajustes). Los 979-13 son de España; la
  BNE solo se consulta con ISBN de España. El campo es `country` (el antiguo `editionCountry` no se usa: una versión vieja
  lo pisaba con «ES»).
- Al cambiarlo: **«Solo los nuevos»** o **«También los que tengo»** (en segundo plano, reanudable; no toca las ediciones
  fijadas, los leídos en su idioma original, los libros sin obra ni los datos escritos a mano; sin consultas a Wikidata).
- **Lo que el usuario escribe no lo cambia nada automático** (una marca por dato: título, autores, páginas, editorial, año,
  ISBN): ni completar, ni emparejar, ni unificar sagas, ni «También los que tengo». Elegir la edición («Cambiar edición»,
  «Volver a la automática») u otra obra en Revisar sí lo sustituye. Lo editado antes de esta versión no tiene marca
  (decidido al construir: la app no puede saberlo).

### Lo automático no pisa al usuario (revisión independiente, 25-12-2026)
- Lo que escriben las tareas automáticas lleva un **reloj débil** (el anterior del campo más uno): lo que el usuario haga
  en cualquier dispositivo gana al sincronizar, se hiciera cuando se hiciera. Entre dos escrituras automáticas ya no
  manda la hora (ver [sincronizacion.md](sincronizacion.md) §3).
- Al cambiar un libro de edición al unificar una saga o al cambiar de país, los datos de la anterior (páginas, ISBN,
  editorial, año) que la nueva no tiene se quitan.

- Confirmar un dato que ya estaba también cuenta: fijar la edición que se ve, o dejar la saga sin número, gana a lo
  automático de otro dispositivo. Al fundir libros repetidos se quedan, enteras, la saga puesta a mano y la edición fijada
  (segunda revisión, 25-12-2026).
- De los ajustes se guarda solo lo elegido.

### Traducir
- Botón en las sinopsis de Open Library que no estén en español (ficha y ficha previa), con «Ver el original» y la etiqueta
  «Traducción automática». Primero el traductor del navegador; si no, el servidor (usuario: con aviso si se pasa el límite).
- El servidor recibe el **id de la obra, nunca texto**; modelo `gemma-4-26b-a4b-it`; 10 por minuto y por IP y 60 en
  total. La traducción se guarda en el dispositivo (no se sincroniza). Si el texto no es claramente español, se ofrece
  traducir. **No hay caché compartida:** `caches.default` solo
  funciona con dominio propio y la app está en workers.dev; el código queda para cuando lo haya. Una sinopsis que el
  detector da por española no llega a la IA.

## Importación desde Goodreads

- **Solo el CSV oficial.** El RSS desaparece.
- **Se trae:**
  - la nota (×2);
  - el estado (los estantes tipo «abandonados» o «dnf» pasan a Abandonado);
  - la fecha de lectura y la de alta;
  - el número de relecturas, que se convierte en lecturas;
  - el año original;
  - el formato, que sirve para saber si la edición de Goodreads es un ebook y buscar la de papel;
  - **la reseña y las notas privadas**, a las notas de Incipit, separadas y marcadas como importadas.
- **Idioma: español si existe.** La edición de Goodreads **no** sirve para saber en qué idioma se leyó, porque suele ser la que Goodreads pone por defecto al añadir el libro. En la biblioteca real de prueba, el 55 % estaba en inglés, francés, alemán o indonesio (Slam Dunk en tres idiomas, por ejemplo). Se usa la edición española si existe; si no, la original. En la revisión hay un interruptor por saga para pasarla al idioma original.
- **El foco son los libros, no los cómics ni el manga** (el usuario los sigue en otras apps). Al importar se detectan y **no se importan por defecto**: aparecen en una lista desmarcada para marcar los que se quieran traer. Para detectar uno hacen falta **dos indicios**: los temas de Open Library por sí solos dan falsos positivos, porque *El gran Gatsby* o *1984* tienen adaptaciones en cómic.
- **Goodreads no exporta la fecha de inicio:** las lecturas importadas solo tienen fecha de fin. Los leídos sin fecha (149 de 196 en la biblioteca de prueba) no cuentan en ningún resumen anual; desde la
  fase 4 **sí cuentan en «Siempre»** (pedido por el usuario el 25-12-2026).
- **Catálogo para la importación:** de momento, solo Open Library. ~~Google Books queda para más adelante~~ (descartado el 28-12-2026), para cubrir las ediciones españolas que faltan, las portadas y los cómics si algún día interesan. Lo que no se encuentra queda con los datos de Goodreads y portada tipográfica, en la lista de revisar.

### Reglas del emparejador (probadas con 310 libros reales)

Resultado del prototipo, solo libros: **85 % con edición española, el 94 % de ellas con portada y el 96 % de España**. Tarda unos 8,6 minutos con la caché vacía (Open Library va lenta), así que se hace en segundo plano.

1. **Obra:**
   - Primero por ISBN (`/isbn/{isbn}.json` → obra).
   - Si no, por búsqueda de título y autor con `lang=es`, comparando con el título de la obra **y** con los de sus ediciones en español (*El imperio final* frente a *The Final Empire*).
   - Se usa el año original para desempatar.
2. **Autor:**
   - Se compara por apellido, también con los **nombres alternativos** del autor en Open Library (Достоевский, 刘慈欣…).
   - Si la obra no tiene autor enlazado y se llegó por ISBN, el ISBN basta.
3. **Idioma de cada edición:**
   - El que marque Open Library; si no lo marca (muy habitual), se deduce del ISBN (978-84 España; 978-950/987/607… América) y del título.
   - **Ojo con el catalán, el euskera y el gallego, que también usan 978-84.** Hay que detectar sus sellos (Columna, labutxaca, Edicions 62, Empúries, Proa…) y su léxico.
4. **Ediciones:** se piden **paginadas** (algunas obras tienen más de 1.000). Las especiales (ilustradas, gráficas, bilingües, estuches, packs) penalizan, y también **CreateSpace e «Independently published»** (ediciones «Spanish Edition» de Amazon de dudosa legalidad).
5. **Títulos:** se limpian los bilingües («La espada rota / The Broken Sword») y los «(Spanish Edition)».
6. **Sagas:** todos los tomos con la misma editorial, eligiendo la que más tomos cubre, pero **solo entre ediciones casi tan buenas** como la elegida (sin perder país, portada ni formato). Si el nombre lleva el sello entre paréntesis, manda el sello («Penguin Random House (Nova)» → Nova).
7. **Confianza:**
   - **Alta:** por ISBN o con título exacto, y el autor coincide.
   - **Media:** título parecido.
   - **Baja:** el autor no coincide.

   Las de confianza media y baja, y las no encontradas, van a «Revisar».
- **Proceso:**
  1. La biblioteca aparece al momento con los datos de Goodreads.
  2. El emparejamiento sigue en segundo plano, con progreso.
  3. Cada emparejamiento recibe un grado de confianza.
  4. Resumen final: bien, para revisar y sin encontrar.
  5. Pantalla para revisar los dudosos.
- Dos entradas de Goodreads de la misma obra se funden en un libro con las dos lecturas.
- Reimportar no duplica nada.

## Decidido al construir la fase 1 (21-12-2026, revisable)

Detalles de implementación que no cambian ninguna decisión anterior. Se pueden revisar.

- **Cómics y manga:** los dos indicios salen del CSV, antes de buscar nada: editorial de cómic o manga, formato, estante
  del usuario y título con «Vol. n» (salvo sagas de novela). Con la biblioteca real detecta 74 de los 89 del prototipo sin
  ningún falso positivo; los 15 restantes los marcaba el prototipo solo por los temas de Open Library, que es justo el
  error que había que evitar.
- **Lecturas importadas:** la lectura en curso se reconoce por su resultado, no por no tener fecha de fin, porque las
  relecturas de Goodreads son lecturas terminadas sin ninguna fecha.
- **Sin edición española:** se muestra la del idioma original y el libro queda con idioma «original» (23 libros de la
  biblioteca real).
- **Revisar:** «Está bien» / «No es este» para los dudosos y «Dejarlo así» / «Buscarlo» para los no encontrados.
- **Icono de la app:** la «I» de Inter Tight en blanco sobre el azul del acento, con el subrayado de la puntuación
  (`herramientas/iconos/generar.mjs`).
- **Texto terciario:** #767676 en claro y #8a8a8a en oscuro, en vez de los grises del boceto (#9b9b9b y #6f6f6f), que no
  llegaban al contraste AA.
- **Estantes:** la puntuación se muestra con la cifra subrayada en el color de acento (el subrayado en miniatura no se
  entendía).
- **Presupuesto de JS al arrancar: 120 KB gzip** (decidido con el usuario; el plan decía 100). La build falla si se pasa.
- **Escritorio** (desde 900 px): la barra de pestañas pasa a una columna fija a la izquierda; la Biblioteca va en dos
  columnas (leyendo y estantes / leídos del año), la Ficha con la portada y los datos fijos a la izquierda, y los estantes
  en dos columnas. El móvil sigue siendo la referencia.
- **Buscar:** tocar un resultado abre una ficha previa (portada y datos de la edición que se guardará, páginas, primera
  publicación, número de ediciones y sinopsis) antes de los botones para añadir.
- **Velocidad:** los datos de la biblioteca se cargan una vez y quedan en vivo, y las pantallas se precargan cuando la app
  está quieta. Cambiar de pantalla tarda 50-100 ms con la CPU de un móvil medio (antes, ~850 ms la primera vez).
- **Portadas:** se guardan en la caché del service worker (no en IndexedDB, que es para datos), pedidas con CORS para que
  no cuenten como respuestas opacas (~7 MB cada una en el cupo de Chrome), y se descargan por adelantado en segundo plano
  (primero Leyendo y Leídos). Medido en producción el 21-12-2026: Open Library tarda 9-12 s por portada la primera vez y
  la caché las sirve en ~40 ms. El proxy `/api/portada` de la fase 2 acelerará también la primera descarga.
- **Portada mientras carga:** se ve la portada tipográfica (título y autor) hasta que llega la imagen, que aparece con un
  fundido corto solo si ha tardado. En la ficha, la grande (L) lleva debajo la mediana (M), ya en caché. Todas las listas
  usan la M (la S, de 36 px, se veía borrosa en el móvil).
- **Transición de la portada** (decidido con el usuario el 21-12-2026): al abrir un libro su portada vuela de la lista a la
  ficha y vuelve al ir atrás (API de transiciones de vista, 250 ms, sin rebotes). Solo se mueve la portada; el resto de
  la pantalla cambia al instante. Sin soporte o con «reducir movimiento», cambio instantáneo.
- **Wikidata y BNE** (decidido con el usuario el 22-12-2026, medido en analisis.md §9). Tras emparejar con Open Library,
  cada libro se completa en segundo plano:
  - **Wikidata:** saga y número (con el nombre en español si existe; si solo está en inglés, se queda la de Goodreads), país
    del autor, título en español y artículo de la Wikipedia en español. De varias sagas, la concreta (no el «universo»).
  - **Wikipedia en español:** su resumen es la sinopsis principal, con la fuente enlazada (CC BY-SA); la de Open Library
    queda a un toque.
  - **BNE:** título y páginas de las ediciones de España. El título solo se acepta si la mayoría de sus palabras están en
    algún título conocido del libro (a veces el ISBN apunta a otro libro).
  - La saga escrita a mano no la cambia nadie. Si una fuente falla por la red, se reintenta en otra pasada.
  - **Open Library, respaldo de la saga** (decidido con el usuario el 24-12-2026, tras proponer él «Open Library siempre y
    Wikidata de respaldo»; medido en analisis.md §9). Open Library ya es la fuente de título, autores, ediciones,
    portadas, año, ISBN y editorial; Wikidata solo completa. En las sagas se queda **Wikidata primero**: el campo «series»
    de Open Library mezcla sagas con colecciones de editorial y como fuente principal acertaba menos de lo que fallaba.
    Si Wikidata ya respondió y no trae saga, vale la de las ediciones de Open Library que repitan al menos dos (con
    número ≤ 20, sin colecciones), con `seriesSource: openlibrary`; si trae la saga sin número, el número de Open
    Library si es la misma saga en alguna de sus etiquetas. La de Goodreads o la del usuario no se tocan, y una de Open
    Library la sustituye después la de Wikidata aunque esté solo en inglés. Ninguna consulta nueva a Wikidata, y casi
    nunca a Open Library: las ediciones suelen estar guardadas desde el emparejado (solo la primera página); si no
    (copias importadas, libros sincronizados, caché de más de 30 días), se pide esa página. Solo para los libros que se completen desde ahora; los ya
    completados no se repasan, ni siquiera con una pasada solo de Open Library (confirmado con el usuario el 24-12-2026:
    «no hagas pasada a ninguna librería»).
  - **Sinopsis: español primero** (confirmado con el usuario el 24-12-2026): el resumen de la Wikipedia en español si
    existe; si no, la descripción de Open Library (casi siempre en inglés).
- **Seguridad:** CSP estricta sin scripts de terceros (el único script en línea, el del tema, va por hash), generada en
  cada build en el `_headers` de los recursos estáticos (`.cloudflare/output/v1/workers/default/assets/_headers`). Desde
  la fase 3 permite además Turnstile (`script-src` y `frame-src` de `challenges.cloudflare.com`) y la cámara de la propia
  app (`Permissions-Policy: camera=(self)`) para el lector de QR.
