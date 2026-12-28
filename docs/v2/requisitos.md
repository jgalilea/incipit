# Incipit 2.0 — Requisitos y registro de respuestas

Lo que se pidió y lo que se respondió en cada ronda (20 y 21 de diciembre de 2026). Las decisiones que salen de aquí están
ordenadas por tema en [decisiones.md](decisiones.md); este archivo es la fuente original, por si hay que volver a ella.

## Petición original

> Quiero construir la alternativa a Goodreads en español.
>
> **Problemas de Goodreads**
> - Se ve feo y antiguo.
> - Es lento y no muy ágil de usar.
> - Es de Amazon.
>
> **Problemas de las alternativas**
> - El soporte para español es muy pobre o casi nulo.
> - Todas tienen sistema social.
>
> **Lo que quiero**
> - Una PWA alojada en GitHub o Cloudflare (para poder usar bases de datos). Todo gratuito, al menos hasta que haya muchos usuarios.
> - Sin sistema social: ni comentarios ni puntuaciones públicas.
> - Puntuación y notas personales.
> - Un *wrapped* del año, o desde el momento en que se pida.
> - Exportar las lecturas a redes sociales con distintas opciones (año, mes, verano…). Las exportaciones tienen que ser llamativas.
> - El idioma predominante tiene que ser el español, salvo que no se encuentre.
> - Uso de APIs externas.
> - Seguimiento de libros: leídos, leyendo, pendientes y cancelados.
> - Muy minimalista y enfocado al seguimiento personal de libros.
> - Estética minimalista, enfocada al seguimiento de libros y a la gestión de la biblioteca.
> - Una app optimizada, rápida, fluida y segura.
>
> Tengo una app en GitHub que se llama Incipit, pero no ha alcanzado lo que pido. Estoy pensando en sacar Incipit 1.0 o 2.0 con
> todo esto. Antes de hacer nada, haz un análisis de lo que pido y de cómo se puede conseguir: qué tecnologías y decisiones hay
> que tomar. Pregúntame todo lo que consideres.

## Ronda 1 — Arquitectura y producto

| Pregunta | Respuesta |
|---|---|
| ¿Cómo se guardan los datos? | Primero en local, con sincronización opcional |
| Métodos de inicio de sesión | Passkeys, clave anónima con QR y email con enlace mágico |
| Dominio | Gratis en workers.dev |
| ¿Hay más usuarios de la v1? | Solo yo, o casi nadie |
| Sinopsis que solo existen en inglés | Mostrarlas en inglés con opción de traducirlas |
| Detalle del seguimiento | Relecturas y progreso. **El progreso es opcional y no debe añadir fricción si no lo quieres usar** |
| Escala de puntuación | «Algo similar pero más innovador: libros en vez de estrellas o algo así, con la escala interna del 1 al 10 aunque visualmente se represente de otra manera» |
| «Gestión de la biblioteca» | Estados, filtros y orden |
| Formatos del *wrapped* | Imágenes estáticas |
| Identidad visual | Rediseño completo |
| Idioma de la interfaz | Solo español |
| ¿Qué va primero tras la base? | El *wrapped*, antes que la sincronización |
| Código | El mismo repositorio, reutilizando la v1 |

## Ronda 2 — Ajustes tras el análisis

| Pregunta | Respuesta |
|---|---|
| El email gratis exige un dominio propio | Sin email por ahora |
| ¿Tienes cuenta de Cloudflare? | Sí (**falta decir el subdominio de workers.dev**) |
| Direcciones visuales | «Muéstrame un ejemplo de cada una para decidir» |
| Referencias | Letterboxd, Things y las apps de Apple, Spotify Wrapped |
| Metáfora de la puntuación | «Había pensado en los lomos que se llenan, pero el marcapáginas también me gusta. Dame alguna idea más relacionada con los libros. Si me lo muestras visualmente, mejor» |
| Siguiente paso | Bocetos HTML primero |

## Ronda 3 — Opinión sobre los bocetos A-D

- Me gusta la estética de **B (suizo)**.
- De **C (suave)**, los estantes y el aviso de «*wrapped* disponible».
- Puntuación: «el subrayado, creo».
- En el *wrapped* deben salir: número de libros, número de páginas, nota media, mejor mes, libro favorito, número de países y relecturas. **El nombre de la app y el año no deben tener demasiado protagonismo.**
- Me gusta la línea de meses de B, pero no sé cómo se calcula.

## Ronda 4 — Opinión sobre la propuesta E

- Las páginas leídas por mes se reparten a partes iguales entre los días que tardas en leer el libro.
- **El % de lectura tiene que ser sencillo de editar sin entrar al libro, para que sea algo rápido.**
- El aviso de «*wrapped* disponible» solo debe aparecer a final de año.
- En el *wrapped* tienen que verse todas las portadas, no solo la del libro mejor puntuado.
- Para aprovechar el hueco junto al número total de libros se puede mostrar el favorito. El mes más leído no hace falta abajo, porque ya está la línea de meses.

## Ronda 5 — Más opinión sobre la propuesta E

- Por defecto, el progreso irá en %.
- Una vez puntuado un libro, la puntuación se tiene que poder quitar, por si se puso sin querer.
- Tiene que haber (en Ajustes, seguramente) una opción para cambiar el color de acento por otro de una lista fija.
- No se ven las opciones de 4:5 y 1:1 del *wrapped*.
- Cuando hay muchos libros, las portadas del *wrapped* se ven pequeñas: tienen que tener buena calidad para verse al hacer zoom.
- ¿Cómo funcionan las lecturas en la ficha del libro?

## Ronda 6 — Puntuación, colores, tema e importación

| Pregunta | Respuesta |
|---|---|
| ¿Una puntuación por libro o una por lectura? | **Una puntuación que se pueda actualizar** |
| ¿Valen los 8 colores? | Sí |
| ¿Modo oscuro? | Claro, oscuro y automático. **Por defecto, automático** |

Además:

> Hay que trabajar en la importación de Goodreads. Hay que traer los datos que nos importan. A veces se importan mal porque es
> otra edición, un ebook o algo así. Siempre hay que buscar la edición «principal», salvo que el usuario marque una edición en
> concreto. ¿Ahora qué se usa? ¿Open Library?

## Ronda 7 — Importación de Goodreads

| Pregunta | Respuesta |
|---|---|
| Libros que en Goodreads están en otro idioma | Respetar el idioma en que se leyó (**cambiada en la ronda 8**) |
| País de las ediciones en español | España |
| Reseñas y notas privadas de Goodreads | Las dos, a las notas privadas de Incipit |
| RSS de Goodreads | Fuera. Solo CSV |
| ¿Probamos con tu biblioteca real? | Sí (CSV en `datos/goodreads_library_export.csv`, fuera de git) |

## Ronda 8 — Tras probar con la biblioteca real

| Pregunta | Respuesta |
|---|---|
| Idioma (la edición de Goodreads no indica en qué idioma se leyó) | **Español si existe**. Si no, el original. Interruptor por saga en la revisión |
| ¿Google Books para lo que falta? | «El manga y el cómic no son lo principal; para eso ya uso otras apps. **Aquí se da importancia a los libros.** El resto se puede dejar para el futuro, si me apetece» |

## Ronda 10 — Fase 3: cuentas y sincronización (23-12-2026)

| Pregunta | Respuesta |
|---|---|
| Formato de la clave anónima | Grupos de letras (26 caracteres sin letras que se confundan) |
| Vincular otro dispositivo (en iPhone, el enlace del QR abre Safari y no la app instalada) | Lector de QR en la app, además de escribir la clave o usar passkey |
| Si el dispositivo que se vincula ya tiene libros | Se juntan con los de la cuenta |
| «Gana el último cambio de cada registro» pierde uno de dos cambios hechos a la vez | Por campo: gana el último cambio de cada dato |

## Ronda 11 — Tras probar la fase 3 en el móvil (23-12-2026)

- Botón para borrar los datos del dispositivo, aparte de la sincronización: **«Sí, hazlo así»** (en Ajustes → Tus datos;
  si sincroniza, desvincula antes).
- Capacidad del plan gratuito: «Por ahora sirve más que de sobra». Repartir las cuentas en varias bases: se analiza;
  todavía no merece la pena.
- «Toda petición de más de 10 ms habría que partirla en lotes (debería estar testeado)» y «añade mensajes de error por
  fallo de límite de sincro».
- ¿Qué estadísticas avanzadas tiene StoryGraph? ¿Hay datos de géneros? «Podríamos hacer un wrapped de los géneros o añadir
  ese dato a los que ya existen. Estas dos cosas, en su fase correspondiente o, si no hay, créala» → **fase 5**.
- Probó la sincronización con dos dispositivos: «ha ido bien, ha unido ambas bibliotecas. Lo único es que me ha parecido
  que hay que actualizar para ver los cambios». Y en escritorio, un ajuste visual (captura: el enlace de privacidad, al
  lado del botón de borrar).
- «La sincro yo la he probado con dos dispositivos viendo ambos a la vez, que no es lo habitual: lo normal es hacer cambios
  en uno y visitar el otro al rato». «Cubre toda la sincronización con tests». «Lanza un revisor independiente sin
  contexto para comprobar que todo está ok».

## Ronda 12 — Sagas y autores en el ordenador (23-12-2026)

- «En desktop, al pulsar sobre la saga de un libro no se abre el buscador por sagas.»
- «En desktop, cuando hago una búsqueda no parece que se carguen las sagas al esperar.»
- «He agregado el libro en desktop, que no salen las sagas, y ya no se muestra; pero si hago la búsqueda en el móvil sí que
  sale la saga en la lista de la búsqueda, pero no en el detalle.»
- «Hay nombres de autores extranjeros que no se traducen» (captura: «Лев Толстой» en Buscar). Preguntado qué hacer:
  **«Quiero romanizar los nombres pero no traducirlos al español; Leo Tolstoy se quedaría así.»**

## Ronda 13 — Siguen sin salir las sagas en el ordenador (23-12-2026, noche)

- «He vuelto a clicar en la saga de un libro guardado y sigue sin hacer la búsqueda por saga. En la búsqueda siguen sin
  aparecer las sagas. En desktop.»
- Identificar la app ante Wikimedia: **«Sí, con el repositorio»**. ¿Escribir a bot-traffic@wikimedia.org? **«No hace
  falta.»**
- «Ahora me sale el mensaje de que Wikidata no funciona.» **«Implementa el plan B.»** «Explícame mejor el motivo del
  bloqueo, qué lo causa, si hemos implementado algo para que no pase y si es posible que vuelva a pasar.»

## Ronda 14 — Limitar Wikidata (24-12-2026)

- «Sí, trata de limitar esto al máximo. Si es necesario, pon un mensaje en la app mientras se usa Wikidata y va lenta.»
- «¿Se quitará el bloqueo?»

## Ronda 15 — Segunda revisión (24-12-2026)

- «Vuelve a lanzar un revisor externo y corrige y mejora lo que encuentre.»

## Ronda 16 — No ser bloqueados (24-12-2026)

- «¿Podemos hacer más cosas para no ser bloqueados? Entiendo que bloquea por IP de cliente, así que no es tan
  problemático para la web general como para el usuario final.»
- «Lo más demandante para Wikidata son las importaciones y las sincronizaciones iniciales: ¿podemos mejorar su
  eficiencia?» «¿Hay alternativas o plan C a Wikidata?» «Crea tests e2e.»
- «En realidad deberíamos usar Open Library siempre y Wikidata como respaldo para los datos que no vengan en Open
  Library o que sean incorrectos o incompletos.» Medido con su biblioteca, eligió: sagas de Wikidata primero con Open
  Library de respaldo, y sinopsis en español primero.
- ¿Completar los libros por el servidor si Wikidata bloquea al navegador? «No, no debería ir por servidor, no queremos
  que bloqueen el servidor.»
- ¿Repasar los libros ya completados con el respaldo de Open Library? «No hagas pasada a ninguna librería.»

## Ronda 17 — Reorganizar las fases que quedan (25-12-2026)

- «Vamos a reestructurar las dos fases que quedan. La siguiente debe tener el escáner de ISBN, estadísticas avanzadas,
  temáticas/géneros, ediciones de países de habla hispana, traducir sinopsis. Última fase: rendimiento, arreglos y resto
  de cosas.»

## Ronda 18 — Fase 4: preguntas antes de construir (25-12-2026)

Petición: «trabaja en la fase 4». Antes de construir se le preguntó por las dudas abiertas, con el boceto H
(`bocetos/h-fase-4.html`): (1) repasar los libros que ya hay; (2) Workers AI de respaldo para traducir; (3) la
dependencia `@zxing/library` para el escáner; (4) guardar fijada la edición escaneada; (5) los 18 géneros y las pantallas
del boceto. Sus respuestas, literales:

> - leidos sin fecha si deben salir en siempre
> 1. ahora no tengo biblioteca, asi que no hay que hacer nada. El csv es solo de ejmplo
> 2. Si, wi se pasa el limite mostrar mensaje
> 3. Ok
> 5. Si

> 4. Sí, fijada
> Apruebo, empieza

## Ronda 19 — Fase 4: cierre (25-12-2026)

- ¿Unir a `main` y desplegar? **«Súbelo.»**
- ¿Proteger ya el cupo diario de traducciones? **«Déjalo así de momento, pero apunta la posible limitación en las
  traducciones.»** (apuntada en [plan.md](plan.md), «Pendiente de decidir»)
- ¿Filtrar las novelas para adultos también en los demás temas de Explorar (hoy, solo en Juvenil e Infantil)? **«Déjalo
  así.»**

## Ronda 20 — Tras probar la fase 4 en el móvil (26-12-2026)

- «En la vista detalle de la búsqueda y en la biblioteca no aparecen las temática/género, ¿es correcto, no deberían
  aparecer?» (captura: la ficha previa de «Viento y verdad»). En los estantes faltaba respecto al boceto H; en la ficha
  previa no estaba previsto. Añadido en las dos y en «Leyendo ahora».
- «El escáner funciona.»

## Ronda 21 — Repaso de la fase 5 (26-12-2026)

- La fase 4: «Funciona todo.»
- Listas virtualizadas: «lo investigaremos». Arreglos del uso diario: «es cuestión de tiempo». Google Books: «hay que
  investigarlo, igual opción de que cada usuario ponga su clave». Cómics y manga: «no, ya hay apps para eso
  (MyAnimeList, AniList…)». Enlace mágico: «no».
- Pruebas antes de publicar: «debería pasar por las actions de GitHub». Recordatorio de copia: «sí, hay que añadir el
  recordatorio discreto». Probar en iPhone y Firefox: «ok». README: «al acabar la fase 5».
- «Hay que optimizar y mejorar todo en la fase 5. Velocidades, cargas, datos, llamadas…»
- Los fallos menores conocidos: «hay que analizarlos y trabajar en ello».
- ¿Cómo se conectan GitHub Actions y Cloudflare? «Quiero la A [GitHub prueba y publica], pero no hagas nada ahora, solo
  deja todo en el plan de la fase 5.»

## Ronda 22 — El plan de la fase 5 (26-12-2026)

La petición, literal: «@plan-build-review fase 5». Sus respuestas al plan (lo que va entre corchetes aclara a qué
respondía):

> 1. A pero ademas de guardar copia y ahora no ah ría que poner iniciar sincronizacion, eso también evita la perdida
> 2. Si adelantalo, eso mejorara la experiencia de usuario
> 3. Ok, si [un fallo del recorrido básico en Firefox o WebKit impide publicar]

Y para terminar: «Plan aprobado».

Sobre los dos puntos que quedaban sin decidir (27-12-2026; las listas virtualizadas y subir cada libro con sus lecturas):

> 1. No virtualices
> 2. Si, arreglalo, cada libro deberia subirse en suestante correspondiente

## Ronda 23 — Quién publica (28-12-2026)

- Tras explicarle el token de Cloudflare: «consideras que es necesario o un paso extra que lo complica todo?». Se le dieron tres
  opciones: (A) token y que publique GitHub; (B) que Workers Builds pase los tipos y las pruebas de lógica antes de
  publicar; (C) dejarlo como estaba. Eligió: «voy a optar por la B».
- Google Books, con la medida delante. Primero, una clave en el servidor: «vale, hacemos la B». Al ver que la ganancia eran unos
  30 libros y que Google no deja guardar las sinopsis: «Si la ganancia es tan poca y esta tan limitada elimina google books».
- Licencia: «quiero una licencia que obligue a mantenerse gratis como incipit». Con las opciones delante: «AGPL-3.0 quiero
  usar, pon esa».

## Ronda 9 — Cierre de la sesión

| Pregunta | Respuesta |
|---|---|
| Cómics y manga al importar | **No importarlos por defecto.** Se muestran en una lista desmarcada para elegir |
| ¿Empezamos la fase 1? | «Voy a abrir el chat desde el directorio de Incipit. Crea los planes, las fases y todas las decisiones que hemos tomado en ese directorio. No quiero perder ningún dato ni información, así que muévelo todo ahí para poder retomarlo desde allí» |
