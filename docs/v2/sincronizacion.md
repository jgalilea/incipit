# Incipit 2.0 — Diseño de la fase 3: cuentas y sincronización

Diseño técnico de la fase 3 (23-12-2026). Las decisiones de producto están en [decisiones.md](decisiones.md) («Cuentas y
sincronización»); las tareas, en [plan.md](plan.md). Si algo de aquí cambia una decisión, se pregunta antes.

## 1. Principios

- **Primero local.** IndexedDB sigue siendo la copia principal. La sincronización es opcional, va en segundo plano y la
  interfaz nunca la espera. Sin cuenta, la app funciona igual que hoy y no hace ninguna petición a `/api`.
- **Un solo Worker** sirve la PWA y la API (`/api/*`, con `runWorkerFirst`). Mismo origen: sin CORS y con cookies sencillas.
- **El Worker solo valida, funde y guarda** (10 ms de CPU por petición en el plan gratuito). Nada pesado en el servidor.
- **Sin datos personales:** ni email ni nombre. La cuenta es una clave aleatoria; el servidor solo guarda su SHA-256.

## 2. Qué se sincroniza

| Tabla local | Tipo (`kind`) | ¿Se sincroniza? |
|---|---|---|
| `books` | `book` | Sí, el registro entero (también el estado del emparejamiento y lo completado con Wikidata, para que otro dispositivo no lo repita) |
| `readings` | `reading` | Sí |
| `settings` | `settings` | Sí (acento, tema, unidad del progreso, país) |
| `works`, `editions`, `covers`, `http` | — | No: son caché del catálogo y se vuelven a pedir (las traducciones de sinopsis van con `works`) |
| `localStorage` (vista de cuadrícula, orden de los estantes) | — | No: son de cada dispositivo |

## 3. Fusión: gana el último cambio de cada campo

Decidido con el usuario el 23-12-2026 (antes era «de cada registro»).

- Cada registro sincronizable lleva `clocks`: para cada campo, la marca de tiempo (`stamp()`, milisegundos) de su último
  cambio. Un campo que se quita conserva su reloj (así viaja también el «quitar»).
- **Quién pone los relojes:** un *middleware* de Dexie (DBCore) en `books`, `readings` y `settings`. En cada escritura local
  compara con lo que había y pone `clocks[campo] = updatedAt` en los campos que cambian, y marca el registro como
  pendiente de subir (`dirty = 1`). Así no hay que tocar ninguna de las escrituras que ya existen.
- **Lo automático, con reloj débil** (25-12-2026): lo que escriben completar el libro, heredar el género de la saga, la
  cola de emparejamiento, unificar sagas y «También los que tengo» va marcado (`automatic()`, la marca no se guarda) y su
  reloj es **el anterior del campo más uno** (0 si no tenía), no la hora. Cualquier cambio del usuario, hecho con la hora
  real, gana siempre, aunque sea anterior y llegue después. `updatedAt` y `dirty` van como siempre. Al fundir gemelos,
  lo copiado que no escribió nadie (géneros automáticos, páginas) también es débil. Consecuencias **entre escrituras
  automáticas** de dos dispositivos que no se han sincronizado:
  - Gana el campo que más veces se haya escrito, no el último; a igual número, el de mayor JSON, **campo a campo**. El
    resultado es el mismo en todos, pero puede mezclar la edición de uno con las páginas del otro, o dejar el
    `match` de un intento fallido (se reintenta tres veces) junto a la edición que encontró el otro. Un valor gana a
    uno quitado (`enrichedAt`): puede quedar como completado un libro que el otro acababa de cambiar de edición.
  - Un dispositivo con la versión anterior sigue escribiendo lo automático con la hora y puede pisar al usuario.
- **Lo que decide el usuario, todo junto** (segunda revisión, 25-12-2026): confirmar un dato que ya estaba, o dejarlo
  vacío, no cambia su valor, y con un reloj viejo ganaba lo automático. Esas escrituras van marcadas (`byUser()`, no se
  guarda) con los campos que van juntos (`src/lib/groups.ts`), y todos reciben la hora, cambien o no: cada dato escrito
  con su marca; `series`, `seriesIndex` y `seriesSource`; los géneros puestos a mano; y al elegir o fijar una edición,
  `editionPinned`, `editionId`, `coverId` y título, páginas, editorial, año e ISBN con sus marcas (al elegir la obra,
  también los autores). Un reloj en un campo vacío se guarda y viaja como cualquiera. «Deshacer» devuelve la saga, y cada
  dato con su marca, enteros, o no los toca si alguien los ha escrito después.
- **Los datos de la edición, juntos** (fase 5, 27-12-2026; `src/sync/clocks.ts`): `editionId`, `workId`, `coverId`, título,
  autores, páginas, editorial, año, ISBN, idioma, año original y `enrichedAt`. Cuando algo automático cambia alguno, los
  que nadie ha decidido reciben **el mismo reloj**: la parte entera del mayor de ellos **más uno, o más 16 si cambia la
  edición o la obra**, más una fracción (0–1, en pasos de 1/4096) sacada de los valores. Al fundir gana un lado entero,
  también a igual número de escrituras (antes, «campo a campo»: lo de arriba sobre mezclar la edición ya no pasa). Los
  vacíos también entran.
  - **Por qué 16:** la edición nueva que pide el usuario (cambiar de idioma o de país) la escribe lo automático, con reloj
    débil. Tiene que ganar a la anterior aunque otro dispositivo, sin saberlo, la haya completado (hasta 15 veces). Entre
    dos ediciones con los mismos cambios, gana la completada.
  - **Qué cuenta como «sin decidir»:** un contador (< 10¹²) o un reloj dentro del primer segundo desde el alta
    (`clocks.addedAt`). Lo que ya venía al dar de alta un libro (título o páginas de Goodreads) tiene la hora del alta, no
    un contador, y lo automático le suma de uno en uno. Los campos escritos a mano (con su marca) y lo decidido después no
    entran, y ganan como siempre. En ese segundo caben unos 60 cambios de edición de un mismo libro.
  - **Lo decidido nunca cae donde llega lo automático** (27-12-2026). Todo lo que se escribe sin `automatic()` sobre un
    libro que ya existe lleva como poco **la hora del alta más 2 s**, aunque se decida a los 5 ms o en un dispositivo con
    el reloj atrasado (lo automático llega como mucho al alta más 1 s y 16). En los primeros 4 s, la hora guardada es
    `alta + 2 s + la mitad de lo pasado desde el alta`; después, la hora tal cual. Así, de dos decisiones sigue ganando la
    última. Diferencias con lo anterior en esos 4 s: dos decisiones en dispositivos distintos a 1 ms o menos pueden
    empatar; las de un dispositivo con el reloj anterior al alta empatan en «alta + 2 s» (antes, ganaba quien más
    escrituras llevara); y una decisión hecha con la versión anterior de la app pierde ante una nueva tomada hasta 2 s
    antes. Sin alta (lecturas y ajustes) no cambia nada.
  - No se junta: sin edición (ni antes ni ahora), con la edición fijada, en las escrituras con lista de campos (fundir
    gemelos), ni por cambios que no son de estos datos (un intento de emparejar, géneros o saga sin `enrichedAt`).
  - Los relojes del usuario siguen siendo enteros, y `updatedAt` también (nunca menor que un reloj). El servidor no cambia.
  - **Límites:** un dispositivo con la versión anterior sigue sumando uno campo a campo y puede mezclar (también si es él
    quien cambia de edición mientras uno nuevo la completa); lo escrito antes conserva sus relojes; dos contenidos
    distintos comparten fracción 1 de cada 4.096 veces (entonces, campo a campo). Al añadir desde Buscar, la edición
    principal la elige la app y se escribe como automática: **se junta, tarde lo que tarde**; la que elige el usuario, no.
    Lo que la versión publicada antes guardó en el primer segundo (o con el reloj atrasado) sigue contando como sin decidir.
  - Si queda un emparejado «con error» junto a una obra y una edición, al revisar lo recibido pasa a «emparejado», salvo
    que lo hubiera pedido el usuario (el reloj de `match` no es débil): ese error se queda a la vista.
- **Fusionar dos versiones** (`src/sync/merge.ts`, la misma función en el navegador y en el Worker): para cada campo gana el
  de reloj mayor; si empatan, gana el de mayor JSON (determinista y simétrico). `updatedAt` = el mayor de los relojes.
- Campos que no se funden: `id`, `clocks`, `updatedAt` (se calcula) y `dirty` (es local y no viaja).
- `deleted` es un campo más: borrar en un dispositivo y cambiar la nota en otro deja el libro borrado (el borrado es un
  cambio del campo `deleted`; deshacerlo es otro cambio, más nuevo).
- Las listas (`authors`, `progress`, `goodreadsIds`…) son un solo valor: gana la última entera.
- **Después de recibir cambios** se revisan los libros afectados, con las reglas de siempre: libros de la misma obra se
  funden (`mergeDuplicates`), solo una lectura abierta por libro y el estado se deduce de las lecturas. Las dos copias
  hacen lo mismo con los mismos datos, así que llegan al mismo resultado.
- **Migración local** (Dexie v2): los registros que ya existen reciben relojes con su `updatedAt` en todos sus campos y
  quedan como pendientes de subir.

**Campos nuevos de la fase 4** (25-12-2026; el esquema del servidor no cambia):
- `books.genres` es **un solo campo** (`{ ids, source }`): la lista y su origen se funden juntos. Los puestos a mano
  ganan a los automáticos aunque se completen después en otro dispositivo (reloj débil, arriba).
- `books.manualTitle`, `manualAuthors`, `manualPages`, `manualPublisher`, `manualYear` y `manualIsbn` (`true` o nada):
  qué datos escribió el usuario, **cada marca con su reloj** (antes, una lista que se fundía entera y perdía marcas; no
  llegó a publicarse). Y `settings.country`. `editionCountry` ya no se usa: la versión
  anterior lo guarda siempre como «ES», y con el mismo nombre pisaría el país elegido. **De los ajustes solo se guarda lo
  elegido**: los valores de siempre se ponen al leer, y lo que no viene en una copia o al sincronizar no se rellena.
- La limpieza de lo que llega de una versión anterior descarta los campos que no conoce, pero conserva sus relojes; a igual
  reloj, en la fusión gana el valor frente a vacío, así que nada se pierde en el servidor. Para recuperarlos en el
  dispositivo que los descartó, **la primera sincronización con esta versión vuelve a poner el cursor a 0** (una vez, marca
  `genresCursorReset` en `meta`; solo en los vinculados).

## 4. Protocolo: `POST /api/sync`

Una sola petición sube y baja (cursor del servidor, cambios incrementales).

```
→ { cursor: number, changes: Array<{ kind, id, data }> }       // hasta 150 registros y 96 KB
← { cursor: number, changes: Array<{ kind, id, data }>, more: boolean }   // hasta 500 registros o ~600 KB
```

En el servidor, por petición:

1. Lee de una vez los registros que llegan (`json_each` con los ids: una consulta).
2. Funde cada uno con el guardado. Si el resultado no cambia lo guardado, no escribe nada.
3. Escribe todos en un `batch` (una transacción de D1, que cuenta como una sola consulta): sube el contador del usuario y
   da a cada registro escrito un `seq` nuevo. Cada escritura es condicional (`WHERE seq = <el leído>`): si otro
   dispositivo escribió el mismo registro entre medias, no se aplica y se repite la fusión (hasta 3 veces).
4. Devuelve los registros con `seq > cursor`, salvo los que son exactamente lo que este dispositivo acaba de mandar, más
   los que mandó y cambiaron al fundirse. El cursor nuevo es el `seq` del último registro recorrido.

En el navegador (`src/sync/engine.ts`):

- Sube los registros con `dirty = 1` en lotes (150 registros y 64 KB como mucho), aplica lo que vuelve fundiéndolo con lo
  local, guarda el cursor y repite mientras haya `more` o queden pendientes.
- **Orden de subida** (fase 5, 27-12-2026, decidido por el usuario): los ajustes; después cada libro pendiente **en la misma
  petición que sus lecturas pendientes** (el servidor la escribe en una transacción); al final, las lecturas cuyo libro no
  está pendiente, está apartado o no existe. Si un libro y sus lecturas no caben ni en una petición vacía (más de 149
  lecturas, 64 KB, o un lote partido por un fallo del servidor), van **antes las lecturas**, en las peticiones que haga
  falta, y el libro al final. Activar pide menos: 5, 15, 41 y 67 peticiones con 300, 1.000, 3.000 y 5.000 libros (antes 6,
  18, 51 y 83), porque así se llenan a la vez el tope de registros y el de bytes.
- Un registro deja de estar pendiente solo si no ha cambiado mientras viajaba (mismo `updatedAt`).
- Los registros que llegan se limpian con `src/backup/sanitize.ts`, como una copia importada.
- **Los libros se revisan al acabar la bajada** (fase 5): los libros llegan antes que sus lecturas, y revisados con media
  biblioteca, los «Leyendo» pasaban a «Pendiente». Los que faltan por revisar se apuntan en `meta` (`normalizePending`)
  en la misma transacción que se guardan, así que cerrar la app a media bajada no los pierde.
  - Sigue haciendo falta aunque cada libro suba con sus lecturas: la bajada va por páginas de 500, y las cuentas subidas
    antes tienen primero los libros y después las lecturas.
  - **Lo que queda** de «Leyendo» → «Pendiente» u otro estado visto a medias, siempre con arreglo al terminar la subida:
    - un dispositivo con la versión anterior sigue subiendo primero los libros (y lo que dejó así a medias en el servidor);
    - un libro que no cabe con sus lecturas en una petición: las lecturas llegan antes. A quien no tiene el libro no le
      cambian nada; quien **ya lo tenía** ajusta su estado a esas lecturas y lo sube, normalmente al mismo que tiene el
      primero (prueba en `uploadOrder.test.ts`). No está garantizado si llega solo una parte del historial;
    - una lectura que el servidor no admite ni sola (se aparta): su libro llega sin ella;
    - si dos dispositivos escriben los mismos registros a la vez, el servidor aplica los que chocan en una segunda
      transacción.
- **Sin espacio** (`quota` o `serverFull`, fase 5): se deja de subir y se sigue bajando con el mismo cursor; lo local queda
  pendiente y el error, a la vista (no cuenta como sincronizado). Los avisos automáticos solo bajan; abrir la app o
  «Sincronizar ahora» vuelven a probar a subir. Si ni bajando responde, no se reintenta solo.
- **Cuándo:** al abrir la app, 2 s después de cada cambio, al volver a la pestaña o a la ventana (el foco), al recuperar
  la conexión, cada minuto mientras se usa (ventana con foco) y cada 5 minutos si solo está a la vista. Sin cuenta, nunca.
  Con errores, reintentos espaciados.
- **Juntar al vincular** (decidido): un dispositivo que ya tenía libros los sube y recibe los de la cuenta; los de la misma
  obra se funden solos.

## 5. Cuentas

### Clave de la cuenta (y de recuperación)

- 128 bits aleatorios generados en el servidor, mostrados como **26 caracteres en base32 de Crockford** (sin I, L, O ni U)
  en grupos de 4 con guiones: `K7QF-2M9X-HB4T-8WZC-…`. Al escribirla se aceptan minúsculas, espacios y la confusión O/0 e
  I/L/1.
- El servidor guarda `SHA-256(clave)`. Con 128 bits aleatorios no hace falta un hash lento.
- Se muestra al crear la cuenta («guárdala en tu gestor de contraseñas») y se puede volver a ver en los dispositivos que
  la conocen (se guarda en local). Un dispositivo que entró con passkey o con QR no la conoce: puede **crear una clave
  nueva**, que sustituye a la anterior.

### Vincular otro dispositivo (decidido: lector de QR en la app)

- Un dispositivo ya vinculado pide un **código de vinculación** de un solo uso que caduca a los 10 minutos: el QR lleva
  `https://incipit.jgalilea.workers.dev/vincular#<código>`, y debajo se ve el código (8 caracteres) para escribirlo.
- Así el QR nunca enseña la clave permanente: una foto de la pantalla no sirve pasados 10 minutos.
- En el dispositivo nuevo, «Vincular este dispositivo» ofrece: **escanear el QR** con la cámara dentro de la app
  (`BarcodeDetector` si existe; si no, `jsQR` cargado bajo demanda), **escribir el código o la clave**, o **entrar con
  passkey**. El enlace del QR también funciona leído con la cámara del sistema en Android (abre la app instalada), pero
  **pide confirmación** antes de canjear el código (revisión independiente, 23-12-2026): cualquiera podría mandar un
  enlace de su biblioteca y, al abrirlo, la tuya se subiría a ella. El lector de la app no pregunta: lo abre el usuario.
- Mientras se ve el QR, la app consulta cada 4 s si otro dispositivo lo usó (uno dado de alta desde que se creó el
  código, con la hora del servidor); con la pestaña oculta o el código caducado, no consulta.

### Passkeys

- Se añaden desde un dispositivo ya vinculado. Credenciales detectables (`residentKey: 'required'`), sin atestación, con
  `rpId` = el dominio de la app. Verificación en el Worker con `@simplewebauthn/server`.
- Entrar con passkey en un dispositivo nuevo no necesita escribir nada (el gestor de contraseñas la ofrece).
- Los retos se guardan en D1 y caducan a los 5 minutos; cada uno sirve una vez.

### Sesiones

- Token aleatorio en una cookie `__Host-incipit` (`HttpOnly; Secure; SameSite=Lax; Path=/`, un año, renovada al usarse).
  En D1, solo su SHA-256. En `http:` (desarrollo, pruebas y la IP de la red local para probar desde el móvil) se llama
  `incipit` y no lleva `Secure`. Todo `.dev` está en la lista de precarga HSTS: en producción nunca hay http.
- Cookie compañera `incipit_linked=1` (sin `HttpOnly`): si iOS borra los datos de la web pero la sesión sigue, la app la ve
  y vuelve a bajarlo todo sola.
- Cada sesión guarda un nombre de dispositivo («iPhone · Safari») y cuándo se usó por última vez, para la lista de
  dispositivos vinculados.

### Protección

- Toda consulta lleva `user_id` y sentencias preparadas.
- Peticiones que cambian algo: `Content-Type: application/json` obligatorio y `Origin` igual al propio.
- Límite de peticiones (binding de Rate Limiting): 10 por minuto y por IP para crear cuenta, entrar y canjear códigos; 120
  por minuto y por usuario para el resto.
- **Turnstile** al crear la cuenta (el script de Cloudflare solo se carga al pulsar «Crear cuenta»; la CSP lo permite).
- Límites de tamaño: 96 KB por petición (antes 1 MB; ver «Límites de la plataforma»), 64 KB por registro, 20.000 registros y **20 MB por cuenta** (para que una sola
  cuenta no pueda llenar los 500 MB de D1 del plan gratuito). Los bytes los lleva `users.bytes`, que mantienen exacto
  unos triggers de SQLite sobre `records`.
- Turnstile: además del token, se comprueba que el `hostname` que devuelve siteverify es el de la app. En `localhost`,
  con el secreto `local-bypass`, ni la app carga Turnstile ni el Worker lo verifica (desarrollo y pruebas).
- Borrar la cuenta borra de verdad sus registros, sesiones, passkeys y códigos. D1 guarda copias de seguridad automáticas
  7 días (Time Travel): la política de privacidad lo dice.

## 6. API

| Método y ruta | Sesión | Qué hace |
|---|---|---|
| `POST /api/account` | No | Crea la cuenta (con Turnstile). Devuelve la clave y abre sesión |
| `GET /api/account` | Sí | Fecha de alta, dispositivos y passkeys |
| `DELETE /api/account` | Sí | Borra la cuenta entera |
| `POST /api/account/key` | Sí | Crea una clave nueva (la anterior deja de valer) |
| `POST /api/login/key` | No | Entra con la clave |
| `POST /api/link` | Sí | Crea un código de vinculación (10 min, un uso) |
| `POST /api/login/link` | No | Entra con un código de vinculación |
| `POST /api/passkeys/register/options` · `POST /api/passkeys/register` | Sí | Añade una passkey |
| `POST /api/login/passkey/options` · `POST /api/login/passkey` | No | Entra con passkey |
| `DELETE /api/passkeys/:id` | Sí | Quita una passkey |
| `POST /api/logout` | Sí | Cierra la sesión de este dispositivo |
| `DELETE /api/sessions/:id` | Sí | Desvincula otro dispositivo |
| `POST /api/sync` | Sí | Sincroniza (§4) |

## 7. Esquema de D1

El Worker crea las tablas al arrancar si no existen (comprueba la versión una vez por instancia), así el despliegue sigue
siendo un solo paso.

```sql
users      (id TEXT PK, key_hash TEXT UNIQUE, created_at INT, seq INT, bytes INT)   + triggers que mantienen bytes
sessions   (id TEXT PK = sha256(token), user_id, device TEXT, created_at INT, last_seen INT)
passkeys   (id TEXT PK = credentialId, user_id, public_key BLOB, counter INT, transports TEXT, device TEXT, created_at INT, last_used INT)
challenges (id TEXT PK, user_id NULL, kind TEXT, expires_at INT)
link_codes (id TEXT PK = sha256(código), user_id, expires_at INT)
records    (user_id, kind, id, seq INT, data TEXT, PRIMARY KEY (user_id, kind, id))  + índice (user_id, seq)
```

## 8. Decidido al construir (23-12-2026)

- **`keyId`** en `GET /api/account` (principio del SHA-256 de la clave): un dispositivo que guardó la clave sabe si otro
  creó una nueva y entonces la olvida.
- **La clave se olvida** también si el dispositivo pierde la sesión (401: lo desvincularon o se borraron los datos). Si
  el dispositivo se perdió, que no sirva para volver a entrar.
  El 401 cuenta venga de donde venga, de una sincronización o de un botón de la pantalla: pasa a «Desvinculado» en el
  momento (30-12-2026: antes los botones solo enseñaban el error y el panel seguía como si estuviera vinculado).
- **La cuenta atrás del código** va con el reloj del propio dispositivo desde que llega (10 minutos), no con la hora del
  servidor: con la hora del móvil desajustada salían cifras absurdas.
- **Relojes por campo monótonos:** un cambio local siempre toma una hora posterior a todo lo que ya sabía el registro,
  aunque otro dispositivo tenga el reloj adelantado.
- **El motor se carga aparte** tras el arranque (el JS al arrancar sigue por debajo de 120 KB); al arranque solo va el
  middleware de relojes, que necesita cada escritura.
- **Duplicados al juntar bibliotecas:** además de la misma obra, el mismo id de Goodreads (el mismo CSV importado en los
  dos dispositivos). Las notas iguales no se repiten al fundir. `mergeDuplicates` vive en `src/db/duplicates.ts`.
- **Lote de subida** (cada libro con sus lecturas, §4): como mucho 150 registros y 64 KB (el Worker tiene 10 ms de CPU; antes eran 200 registros y 200 KB);
  si el servidor responde «demasiado grande» o no admite el lote, se parte, y un registro que no cabe o no le vale solo
  se aparta (y se avisa con cuántos).

- **Tras la primera prueba del usuario en el móvil (23-12-2026):**
  - Cada petición tiene un plazo de 30 s: si Android congela la pestaña (al ir al gestor de contraseñas a guardar la
    clave, por ejemplo), una petición podía no volver nunca y el estado se quedaba en «Sincronizando…» para siempre.
  - Generaciones: vincular y desvincular empiezan una generación nueva. Una sincronización de la anterior (la que estaba
    en marcha al desvincular) ya no escribe nada, y la nueva no la espera.
  - El estado enseña el progreso («Sincronizando… 12 de 450 cambios», «300 recibidos») y la última vez que fue bien;
    nunca dice «Sincronizando…» si no está sincronizando.
  - La clave se ve en dos líneas fijas (también tapada) y el texto de la clave dice que se puede volver a ver en Ajustes
    de ese dispositivo, pero que hay que guardarla fuera.
  - Comprobado en la D1 de producción: la segunda vez los libros sí se habían subido; lo que fallaba era el estado.

- **Varias pestañas abiertas (segunda prueba del usuario, 23-12-2026):** con varias pestañas de Incipit, «Sincronizar
  ahora» no hacía nada y desvincular se quedaba en gris (el servidor sí había cerrado la sesión). La base de datos del
  navegador estaba ocupada por otra pestaña congelada en segundo plano. Ahora:
  - cada pestaña suelta la base de datos al congelarse (evento `freeze` y bfcache; Dexie la reabre sola al volver);
  - solo sincroniza la pestaña visible (una oculta sube solo sus propios cambios recientes);
  - toda operación local de la sincronización tiene un plazo de 10 s: si no responde, se avisa («Otra pestaña de
    Incipit tiene ocupados los datos… ciérrala») en vez de quedarse esperando, y lo pendiente termina solo al liberarse;
  - «Sincronizar ahora» empieza de cero aunque otra se haya quedado colgada y dice cómo ha ido;
  - «Detalles técnicos» (plegado, al final de la pantalla) enseña el registro de la sincronización (peticiones,
    tiempos y errores, sin datos personales), guardado en localStorage para que funcione aunque IndexedDB no responda.

- **Ver los cambios de otro dispositivo sin recargar (23-12-2026):** el usuario probó dos dispositivos y le pareció que
  había que actualizar. La pantalla se repinta sola al llegar los cambios (Dexie avisa), pero en escritorio cambiar de
  ventana no oculta la pestaña: no se enteraba hasta los 5 minutos. Ahora también mira al recuperar el foco, al volver con
  «atrás» (bfcache) y cada minuto mientras la ventana tiene el foco; si «visible» y «foco» llegan juntos, no repite (2 s).
  Cuesta ~20 peticiones más al día por usuario activo (`analisis.md` §11). Tiempo real de verdad (WebSocket o Durable
  Objects) no compensa en el plan gratuito.
- **Límites de la plataforma (23-12-2026, pedido por el usuario):**
  - Ninguna petición puede pasar de los 10 ms de CPU del plan gratuito: lotes de subida de 64 KB en el cliente; el
    servidor admite como mucho 150 registros y 96 KB por petición (más, `tooLarge`, y el cliente lo parte) y baja
    páginas de hasta 500 registros o 600 KB. `worker/cpu.test.ts` mide el peor caso admitido de cada ruta (lotes llenos
    con choques en todos los campos, página llena, registro de 64 KB, passkeys…) y exige ≤ 6 ms sin contar D1 (en
    producción se suman ~2 ms). Va aparte en `npm test` (`CPU_BUDGET=1`) porque mide tiempos.
  - Si el servidor falla con un lote (por ejemplo, error 1102 por CPU), el cliente lo parte hasta 10 registros.
  - Errores con nombre: `dailyLimit` (D1 sin cuota del día, o el 429 de Cloudflare al pasar de 100.000 peticiones),
    `serverFull` (base llena), `busy` (D1 ocupada o reiniciándose), `tooMany` (nuestro límite por minuto) y `quota`
    (la cuenta llena). Cada uno con su mensaje (qué pasa, que lo tuyo sigue en el dispositivo y cuándo se reintenta) y
    su espera: el límite diario, hasta las 00:00 UTC más unos minutos al azar; sin espacio, sin reintentos automáticos.
  - Esa espera la respetan todos los avisos automáticos (el intervalo, volver a la app o a la ventana, un cambio local):
    antes, un cambio local pisaba el reintento de medianoche y el intervalo volvía a probar. «Sincronizar ahora» y abrir
    la app sí prueban.
  - Tras un fallo pasajero (sin red, el servidor falla), la espera creciente (15 s… 5 min) solo la respeta el intervalo:
    volver a la app, un cambio local o recuperar la conexión prueban antes. Es el caso normal según el usuario («hacer
    cambios en uno y visitar el otro al rato»): el móvil, dormido, falló al sincronizar y, al volver, tiene que mirar.

- **Revisión independiente (23-12-2026, pedida por el usuario).** Un revisor sin el contexto de la conversación revisó
  la rama entera. Lo comprobado y arreglado, cada uno con su prueba (`src/sync/review.test.ts`, `sync-qr.spec.ts` y las
  de `sync.spec.ts` y `worker/edges.test.ts`), comprobadas rompiendo el arreglo:
  - **Alto:** `/vincular#código` canjeaba el código sin preguntar → confirmación (ver arriba).
  - **Medio-alto:** el QR seguía consultando la cuenta cada 4 s después de caducar, sin fin (unas 21.600 peticiones al
    día con una pestaña abierta) → para al caducar y con la pestaña oculta. Además, al abrirlo antes de cargar la cuenta
    anunciaba un falso «vinculado».
  - **Medio:** lo que `sanitize` recorta al recibir (más de 10 autores, valores por defecto…) acababa en todos los
    dispositivos en cuanto el que lo recibió subía el libro por otro cambio → se arregló quitando el reloj a lo
    recortado, **y eso fue peor** (ver la segunda revisión): ahora la limpieza de la sincronización no cambia nada que la
    app pueda escribir.
  - **Medio:** dos dispositivos que funden la misma pareja de gemelos (el catálogo) elegían distinto superviviente y
    desaparecían los dos → orden siempre estable (fecha de alta e id), y las lecturas que se quedan colgando de un gemelo
    borrado pasan al que queda.
  - **Bajo-medio:** «Deshacer» devolvía el libro entero a la instantánea y pisaba en todos los dispositivos lo que había
    llegado de otro mientras tanto → la instantánea guarda también el «después» y deshacer solo vuelve atrás lo que cambió
    esa acción y nadie tocó después.
  - **Bajo:** el cursor de una sincronización de antes de desvincular podía quedar en el estado nuevo (ahora se comprueba
    dentro de la transacción); al agotar las 100 vueltas se daba por sincronizado (ahora sigue enseguida); la
    sincronización encadenada perdía «aunque no se vea»; un registro que el servidor no admite (`badRequest`) bloqueaba
    todo para siempre (ahora se aparta como los demasiado grandes, y la marca dice cuántos faltan); un 401 con solo la
    cookie compañera no la borraba.
  - **Textos:** la cuota (la sincronización se para; no «lo nuevo se queda aquí»), `busy` (se reintenta solo, no «en unos
    segundos»), al activar (si sales, la subida sigue y la clave queda en Ajustes) y la marca con registros apartados.
  - **Accesibilidad:** el lector de QR lleva el foco dentro y se cierra con Escape; la clave se lee carácter a carácter
    (antes, un `aria-label` en un `div` que muchos lectores ignoran); el QR se llama «QR para vincular otro
    dispositivo»; el aviso de estado no incluye el botón ni anuncia cada vuelta; la marca se puede tocar sin afinar; quitar
    una passkey pide confirmación, como lo demás; el QR lleva sus 4 módulos de margen.
  - **Pendiente, sin arreglar (bajo):** con la cuota llena se para toda la sincronización (también bajar); el simulador
    de D1 cuenta filas devueltas y no recorridas; `cpu.test.ts` descuenta todo el tiempo dentro del D1 simulado.
- **Segunda revisión independiente (24-12-2026, pedida por el usuario).** Otro revisor sin contexto, sobre lo cambiado
  desde la primera. Comprobado y arreglado, cada uno con su prueba (comprobadas quitando el arreglo):
  - **Crítico (lo metió el arreglo de la primera revisión):** al recibir, la limpieza recortaba espacios, listas y
    «no», y lo recortado perdía su reloj: ganaba el valor viejo de aquí, el libro volvía a quedar pendiente y la
    sincronización daba vueltas sin fin (una nota con un salto de línea al final no llegaba nunca). Ahora
    `sanitize` tiene un modo sincronización que comprueba tipos, ids y tamaños con margen **sin cambiar nada que la
    app pueda escribir**, y lo recibido conserva sus relojes (prueba: registros de todo tipo escritos por la app salen
    idénticos). Además, un **freno**: tres vueltas seguidas en las que lo subido vuelve igual de pendiente paran la
    sincronización con espera creciente.
  - **Medio:** un 4xx sin JSON (un proxy, un cortafuegos) contaba como `badRequest` y apartaba registros de uno en
    uno → ahora es `server`, con espera.
  - **Medio:** `POST /api/wikidata` solo tenía límite por IP → también 600/min entre todos (por centro de datos),
    `LIMIT` en las dos consultas que podían devolver miles de filas, y caché de un día en Cloudflare para las consultas
    repetidas (si el dominio la tiene).
  - **Medio:** lo del usuario podía sumarse a una petición igual de fondo y heredar su espera, y una búsqueda cancelada
    seguía ocupando turno y salía → lo del usuario no se suma a lo de fondo, y una petición que ya no espera nadie se
    cancela (también en la cola de turnos).
  - **Medio:** si romanizar fallaba, el libro se daba por completado con el nombre en cirílico, y emparejar podía
    cambiar autores bien escritos de Goodreads por otros en cirílico → el libro queda pendiente, y emparejar no cambia
    nombres en alfabeto latino por otros que no lo están.
  - **Bajo-medio:** lo de fondo volvía a preguntar a Wikidata desde el navegador aunque lo hubiera rechazado, y un 5xx se
    preguntaba dos veces → lo de fondo no pregunta durante esa hora y la cola se para a mitad de pasada; un 5xx no va por
    el servidor. Un libro que no se pudo completar se reintenta como mucho una vez al día (se apunta en el dispositivo).
  - **Bajo:** `romanizeWith` usaba la posición aunque hubiera varios autores (ponía a una autora el nombre de otro); Buscar
    romanizaba sin la pausa y sin caché (ahora, tras la pausa y con caché por autor); la instantánea de después de
    «Deshacer» se tomaba fuera de la transacción; con el reloj del dispositivo atrasado se repasaba todo en cada
    apertura; el aviso «Completando…» se anunciaba sin parar al lector de pantalla.
  - **Mejora:** el QR consulta `GET /api/devices` (solo los dispositivos) en vez de `/api/account`, que contaba todos los
    registros (con 20.000, 20.000 filas leídas de D1 cada 4 s).
  - **Sin hacer:** probar de extremo a extremo el manejador real de `/api/wikidata` (en local no sale a internet; las
    pruebas de extremo a extremo simulan la ruta y el manejador tiene sus pruebas unitarias).
- **Tercera revisión independiente (24-12-2026, pedida por el usuario).** Otro revisor sin contexto, sobre lo cambiado
  desde la segunda (Wikidata agrupada al completar y saga de Open Library de respaldo). Comprobado y arreglado, cada
  uno con su prueba (comprobadas quitando el arreglo):
  - **Alto (lo metió agrupar):** si Open Library fallaba al leer la obra o un autor, el libro se daba por «no está en
    Wikidata» y quedaba completado para siempre sin saga, país ni Wikipedia → ese libro va por su cuenta y, si vuelve a
    fallar, queda pendiente para otro día.
  - **Alto (lo metió agrupar):** las obras de 5 autores van en una consulta con `LIMIT 4000`, y tres autores
    prolíficos (Christie, King, Asimov: más de 1.500 filas cada uno) la cortaban sin avisar: los libros de los otros
    autores del grupo quedaban como «no está» → si llega al tope, se pide autor por autor, y un autor que solo ya llega
    no da «no está». Además, lo traído de cada autor vale para toda la pasada (un autor en varias tandas, una consulta).
  - **Medio:** la saga de las ediciones se leía con expresiones que, con un texto preparado de 6 KB (Open Library la
    edita cualquiera), tardaban 28 s → tope de 120 caracteres y lectura sin retroceso exponencial (6 KB, menos de 1 ms).
  - **Medio:** los nombres acabados en «-ón», «-ín» perdían la última letra («Trilogía de la Fundació»: `\b` no
    entiende de tildes) y «t.» y «v.» (habituales en las bibliotecas españolas) quedaban en el nombre → arreglado, con
    pruebas con tildes («Benoît», «Kōno»).
  - **Medio:** sin CORS (como el bloqueo real del Brave del usuario) lo de fondo preguntaba 4 veces en 3 minutos y el
    rechazo no se recordaba hasta el final; la prueba de extremo a extremo simulaba un 403 legible → lo de fondo hace un
    solo intento contra Wikidata y recuerda el rechazo al primero; la prueba cubre también el rechazo sin CORS.
  - **Encontrado al arreglar lo anterior:** al recargar la página con una consulta en marcha, el navegador la corta y
    eso contaba como rechazo (una hora con lo del usuario por el servidor y lo de fondo parado; con lo del usuario ya
    pasaba antes) → si la página se está yendo, es cancelar. Y un tiempo agotado es «va lenta», no un rechazo: no manda
    lo del usuario al servidor.
  - **Bajo:** `sameSeries` comparaba por subcadena («Era» = «Federation», «Discworld: Rincewind» = «Discworld») → por
    igualdad, sin palabras genéricas (saga, cycle, the…); el número de una saga de Open Library pasaba a otra de
    Wikidata («Cosmere · 1») → solo si es la misma saga; lecturas graduadas, sellos («Tor», «Plaza & Janés»), «007»,
    corchetes y punto final de los registros MARC; dos sagas empatadas en ediciones → ninguna; al emparejar con otra
    obra se conservaba la saga de las fuentes de la anterior → se quita (la de Goodreads y la del usuario, no).
  - **Mejora:** el servidor rechaza las consultas que solo hace lo de fondo (`detailsForWorks`, `detailsForItems`),
    que nunca pasa por él (decisión del usuario).
  - **Comprobado sin problemas:** precedencia de sagas, fallos a mitad de `wikidataByAuthors`, ritmo de fondo,
    compatibilidad de `seriesSource: openlibrary` con dispositivos de la versión anterior (sin bucles), validación de
    `detailsForItems`, `getEditions` sale de la caché del emparejado, presupuesto de JS (lo nuevo va en el trozo diferido).
- **Revisión independiente de la fase 4 (25-12-2026).** Comprobado contra el código y arreglado, cada uno con su prueba
  (comprobadas contra el código anterior):
  - **Alto:** lo automático de un dispositivo pisaba el título y los géneros escritos a mano en otro (gana el reloj más
    nuevo por campo, y las marcas solo se miraban en local) → reloj débil (§3).
  - **Medio:** al unificar una saga después de preguntar a la BNE quedaban el título de Open Library y las páginas de otra
    edición, sin nada que lo reparase, y un fallo de la BNE contaba como «no hay datos» → la BNE se pregunta por la
    edición final; su fallo es un intento fallido; en la cola de emparejamiento, el que cambia de edición queda por
    completar.
  - **Medio:** con Wikidata rechazando al navegador se perdían también los géneros de la BNE y Open Library → se guardan
    los de las fuentes que respondan y el libro queda pendiente; «Volver a los automáticos» solo falla si no responde
    ninguna.
  - **Medio:** casi ninguna frase corta en español se reconocía y salía «Traducir» → más palabras (las compartidas pesan
    menos), pistas de letras y terminaciones, y en empate gana el español; el servidor tampoco traduce lo que ya lo está.
    Sigue fallando con frases muy cortas: algunas españolas quedan sin reconocer (sale el botón) y alguna extranjera casi
    igual al español («A biografia definitiva de Marie Curie») se toma por española (no sale).
  - **Medio (solo textos):** la caché de Cloudflare no actúa en workers.dev: no hay caché compartida de traducciones.
  - **Bajos:** los géneros de un alta a mano con ISBN llegan sin reabrir la app; «Editar» ya no revierte ni marca como
    escrito lo que cambió por detrás; un borrador sin título no se descarta si se tocó algo.
  - **Pruebas:** la de la CSP recargaba sin esperar a que se guardara el tema; y dos cambios seguidos de ajustes podían
    perder el primero → se guardan en una transacción.
- **Segunda revisión independiente de la fase 4 (25-12-2026).** Sobre todo el cambio. Comprobado y arreglado, cada uno
  con su prueba (comprobadas contra el código anterior):
  - **Alto:** `manualFields` se fundía como un solo valor: con páginas escritas en un dispositivo y título en otro
    sobrevivían los dos datos y una sola marca, y completar pisaba las páginas → una marca por dato.
  - **Medio:** confirmar un dato que ya estaba no movía su reloj: fijar la edición a la vista mientras el otro cambiaba de
    país acababa fijada la del otro país; una saga escrita sin número recibía el número automático → grupos (§3).
  - **Medio:** `saveSettings` guardaba también lo no elegido, y cambiar el tema pisaba el país de otro dispositivo → solo
    lo elegido.
  - **Medio:** completar pisaba una saga escrita mientras Wikidata contestaba; unificar, una saga cambiada a media tarea.
  - **Medio-bajo:** al fundir gemelos, la saga y la edición fijada eran las del más antiguo → la puesta a mano y la
    fijada, enteras, las tenga quien las tenga (si las dos, el que queda).
  - **Bajo:** un tomo que fallaba siempre dejaba atascado «También los que tengo» → se salta y los demás siguen.
  - **Bajo:** «Science fiction» o «Romanzo storico…» daban español → «es» necesita una prueba a favor; con empate o poca
    señal no se sabe (sale el botón). Algunas frases españolas muy cortas quedan así («Poemas de amor»).
  - **CPU:** con las seis marcas en todos los libros de un lote, el peor caso de fusión pasa de 5,0–5,3 a 5,6–5,9 ms
    (límite de la prueba: 6; el del plan gratuito: 10). La prueba fija no las lleva.

- **Fase 5: «Pendiente, sin arreglar» de la primera revisión** (arriba): con la cuota llena ya se sigue bajando (§4). Vale
  también para `serverFull`, porque bajar solo lee (la sesión escribe `last_seen` una vez al día; si eso fallara, se para
  como antes). El texto de la cuota lo dice. Lo demás de ese punto (el simulador de D1 y `cpu.test.ts`) sigue igual.
  Los relojes con fracción no están en los datos de `cpu.test.ts`; medidos a mano (27-12-2026), el peor caso de fusión
  quedó en 4,8–5,8 ms, con el límite en 6.
- **Revisión independiente de la fase 5 (27-12-2026), lo de la sincronización.** Comprobado contra el código y arreglado,
  cada uno con su prueba (`src/sync/rematch.test.ts` y `editionClocks.test.ts`, comprobadas quitando el arreglo en una
  copia):
  - **Alto (lo metió juntar la edición):** completar un libro sumaba uno a todo el grupo, así que un dispositivo que solo
    completaba la edición anterior empataba o ganaba al que había pedido otra (idioma original: quedaba «original» con la
    edición en español y «emparejado», sin reintento) → cambiar de edición o de obra suma 16 (§3).
  - **Medio:** un cambio de idioma que fallaba pasaba a «emparejado» al sincronizar, como la mezcla que se quería
    reparar → solo se repara si nadie lo pidió.
  - **Bajo (documentación):** lo de los libros añadidos desde Buscar estaba dicho al revés (§3), y la fase 5.2 sin marcar
    en `plan.md`.
- **Segunda revisión independiente de la fase 5 (27-12-2026):** ningún fallo crítico, alto ni medio; tres bajos,
  arreglados: la prueba del recorte de ediciones solo exigía un 25 % (el criterio es un 50 %), el límite de «Leyendo» →
  «Pendiente» estaba descrito de menos (§4) y las cifras de pruebas de `README.md` estaban atrasadas.
- **Primera ejecución en GitHub (27-12-2026):** falló en las pruebas de lógica y **no publicó** (`publicar` quedó omitido;
  Workers Builds publicó `cdf60c6` por su cuenta, sin probarlo). No era solo una prueba inestable: era un fallo de juntar
  la edición. Lo que el usuario decidía en el primer segundo, o con el reloj atrasado, contaba como «sin decidir», y un
  cambio de edición automático en otro dispositivo (alta + 16) le ganaba. Reproducido con `taskset -c 0,1`. Arreglado con
  la regla de §3 (`src/sync/userClocks.test.ts`, con la hora falsa: el resultado no depende de la máquina).

## 9. Pruebas

- **Lógica:** la fusión, el *middleware* de relojes y el motor de sincronización con Vitest.
- **Servidor:** el código del Worker usa solo `Request`, `Response`, Web Crypto y la interfaz de D1, así que las pruebas lo
  ejecutan en Node con un D1 simulado sobre `node:sqlite`. Varios «dispositivos» (bases de Dexie distintas) sincronizan
  contra el mismo Worker en memoria.
- **De extremo a extremo:** el Worker de verdad (workerd, con el plugin de Cloudflare para Vite y D1 local) y dos contextos
  de Playwright como dos dispositivos: crear cuenta, vincular con código y con clave, passkey con el autenticador virtual
  de Chromium, cambios que viajan, desvincular y borrar la cuenta.
- **Cobertura de toda la sincronización (23-12-2026, pedido por el usuario).** Banco de pruebas compartido en
  `src/sync/testing.ts` (dispositivos con su IndexedDB, sus cookies y su motor contra el Worker en memoria, y una ventana
  simulada para los avisos del navegador). Por fichero:
  - `engine.test.ts`: fusión entre dispositivos, borrados, duplicados, cambios mientras viaja, paginación, desvincular,
    lotes partidos, límites, volver a la app tras fallos sin red y el intervalo con el servidor caído.
  - `triggers.test.ts`: cuándo se sincroniza (cambio local a los 2 s, irse a otra app con un cambio, «atrás», volver la
    conexión, abrir la app, iOS sin datos con la cookie, pestaña oculta, peticiones encadenadas) y los casos límite de la
    subida y la bajada (más de 150 registros, `tooLarge`, basura del servidor, el cursor, `tooMany`, `local()`).
  - `actions.test.ts` (vincular, desvincular con y sin red, clave nueva, quitar dispositivos, borrar del servidor, textos
    de error), `normalize.test.ts`, `state.test.ts`, `turnstile.test.ts`, `src/db/wipe.test.ts` y `lifecycle.test.ts`.
  - Worker: `auth`, `passkeys`, `sync`, `limits`, `edges` (bajada partida por tamaño, cookies y cuerpos raros, esquema)
    y, aparte, `cpu`.
  - E2E: `sync-live.spec.ts` (abrir la app al rato, volver desde segundo plano, los dos a la vista) y un enlace
    `/vincular` roto.
  - Cobertura medida: ~97 % de las líneas de `src/sync` y `worker/`. Sin cubrir en las unitarias: las passkeys del
    cliente y los hooks de React, que recorren las pruebas de extremo a extremo. Las pruebas nuevas del motor se han
    comprobado rompiendo a propósito cada comportamiento (las 13 mutaciones se detectan).
  - Encontrado al escribirlas: un enlace `/vincular#%ZZ` rompía la pantalla, y si el script de Turnstile cargaba sin
    `window.turnstile`, activar ya no funcionaba hasta recargar. Arreglados.
