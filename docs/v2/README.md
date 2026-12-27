# Incipit 2.0 — Documentación

Empieza por aquí para retomar el trabajo.

| Archivo | Qué contiene |
|---|---|
| [README.md](README.md) | Este índice, el estado actual y cómo retomar |
| [requisitos.md](requisitos.md) | La petición original y todas las respuestas del usuario, ronda a ronda |
| [decisiones.md](decisiones.md) | Todo lo decidido, por tema (producto, arquitectura, diseño, seguimiento, resumen, ediciones, importación) |
| [analisis.md](analisis.md) | El porqué: diagnóstico de la v1, límites de Cloudflare comprobados, fuentes de datos, pruebas con Open Library y con una biblioteca real, seguridad y riesgos |
| [plan.md](plan.md) | Fases y tareas, con lo hecho marcado y lo pendiente de decidir |
| [sincronizacion.md](sincronizacion.md) | Diseño técnico de la fase 3: fusión por campo, protocolo, cuentas, API, esquema de D1 y pruebas |

Material de apoyo:

| Ruta | Qué es | ¿En git? |
|---|---|---|
| `bocetos/` | Bocetos HTML. La propuesta final es **`e-propuesta.html`**; `index.html` enlaza todos | Sí |
| `bocetos/muestras/` | Imágenes exportadas de prueba a 2160 px (llevan portadas con derechos) | No |
| `herramientas/bocetos/` | Pruebas automáticas y capturas de los bocetos | Sí |
| `herramientas/importacion-goodreads/` | Prototipo del emparejador de Goodreads con Open Library | Sí |
| `datos/` | **Datos personales:** exportación de Goodreads, resultados libro a libro, caché de consultas | **No** (ignorado) |

## Estado actual (27-12-2026)

- **Fase 0 (definición): terminada.**
- **Fase 1 (base local): construida, probada y desplegada** en **https://incipit.jgalilea.workers.dev**. Falta que el usuario
  la instale en el móvil, importe su CSV real, revise los dudosos y la use a diario: esa es la condición de «terminada».
- **`main` es la 2.0** y está en GitHub. Cada push a `main` lo despliega Workers Builds en Cloudflare (`npm run build` y
  `npx cf deploy --prebuilt`).
- La v1 está archivada en la etiqueta `v1.0.0` y en la rama `v1`. GitHub Pages sigue sirviendo su última publicación.
- La 2.0 se escribió de cero en `src/` y se portó lo útil de la v1.
- **Fase 2 (resumen anual): terminada** y en producción.
- **Fase 3 (cuentas y sincronización): construida, probada y desplegada a mano desde la rama `fase-3`** el 23-12-2026
  (versión `a09dfb41`; con los arreglos de la primera prueba en el móvil, `ab9cb669`; con los de varias pestañas, `2e74fdfa`; con lotes de 100 KB, `b7d35159`; con borrar los datos y los límites, `87f26aaa`; con los cambios sin recargar y el arreglo de escritorio, `13e82dcd`; con las pruebas completas y los arreglos de la revisión, `f35fbb75`; con las sagas en el ordenador y los autores romanizados, `b6d28c6b`; con Wikidata identificada y avisos, `adc8b8d7`; con el plan B de Wikidata, `c490924c`; con Wikidata lo menos posible, `e67cf7a1`; con los arreglos de la segunda revisión, `7a60131a`; con Wikidata más eficiente al completar, `21939b14`; con la saga de Open Library de respaldo, `c3b921b4`; con los arreglos de la tercera revisión, `c4035a08`), con permiso del usuario: widget de Turnstile, su secreto y la base D1 `incipit` (jurisdicción UE)
  creados. **Unida a `main` el 24-12-2026** (con permiso del usuario) y desplegada por Workers Builds; antes se cambió
  su comando de despliegue, `npx wrangler deploy`, por `npx cf deploy --prebuilt`. Falta que el usuario pruebe a
  desvincular un dispositivo y a borrar los datos de sincronización: con eso, terminada. Diseño en
  [sincronizacion.md](sincronizacion.md).

- **Fase 4 (escáner, géneros, estadísticas, ediciones hispanas y traducción): construida, probada y unida a `main` el
  25-12-2026** (con permiso del usuario), tras dos revisiones independientes; la despliega Workers Builds. Los géneros solo
  llegan a los libros que se añadan o importen desde esta versión. El usuario ya ha probado el escáner y la traducción en su
  móvil (26-12-2026), y lo demás («Funciona todo»): **terminada**.

- **Primera ejecución del flujo en GitHub (27-12-2026, con `cdf60c6` en `main`):** falló en las pruebas de lógica y **no
  publicó** (`publicar` quedó omitido); Workers Builds publicó `cdf60c6` por su cuenta. Encontró un fallo de verdad en la
  sincronización ([sincronizacion.md](sincronizacion.md) §8), arreglado en local, **sin commit ni publicar**.
- **Fase 5 (rendimiento, arreglos y resto): unida a `main` el 27-12-2026 (con permiso del usuario). No
  está terminada.** Hecho: el flujo de GitHub Actions (ejecutado una vez, ver abajo), medidas y optimizaciones (`analisis.md` §13),
  los fallos conocidos, el recorrido básico en Chromium y Firefox, el recordatorio de copia, el guion para medir Google
  Books (sin clave, sin medir) y el README del repositorio. En local (27-12-2026, copia limpia sin `.dev.vars` ni
  `datos/`): tipos bien, 1083 pruebas de lógica (7 saltadas; en este equipo, 1084 y 6) y 7 de CPU, 112 e2e (12 saltadas,
  entre ellas WebKit), `cf deploy --dry-run` bien y `npm audit` sin avisos.
  **Falta, y depende del usuario:** los secretos en GitHub, desconectar Workers Builds, comprobar que un
  fallo impide publicar, la prueba en iPhone y Firefox, la primera ejecución de WebKit (en GitHub) y la clave de Google
  Books. El 27-12-2026 el usuario decidió no virtualizar las listas y que cada libro suba con sus lecturas (hecho). **Hasta desconectarlo, Workers Builds sigue
  publicando cada push a `main`, sin probarlo.**

### Qué hay

| Ruta | Qué es |
|---|---|
| `src/lib/` | Modelo de datos y lógica pura: lecturas, progreso, puntuación, fechas, acentos, géneros, estadísticas, países y datos escritos a mano |
| `src/db/` | IndexedDB con Dexie: esquema versionado, repositorio con deshacer, lecturas en vivo |
| `src/catalog/` | Open Library: búsqueda, edición principal, idioma, portadas validadas, emparejador; reglas de género, temas de Explorar, ISBN y código de barras, traducción |
| `src/import/` | Importación del CSV de Goodreads, cola de emparejamiento y «También los que tengo» (cambio de país) |
| `src/backup/` | Copias en JSON y CSV; importar la copia de la 2.0 o el JSON de la v1 |
| `src/screens/`, `src/ui/` | Pantallas y componentes (referencia: `bocetos/e-propuesta.html` y `h-fase-4.html`) |
| `src/*Strings.ts` | Textos de las pantallas que se cargan aparte (`strings.ts` va en el arranque, con presupuesto de 120 KB) |
| `src/sw.ts` | Service worker (Workbox solo para la precarga) |
| `tests/e2e/` | Pruebas de Playwright con un Open Library simulado |
| `.github/workflows/publicar.yml` | **Fase 5:** prueba y, en `main`, publica la build probada (una ejecución, fallida: no publicó) |
| `src/backup/reminder.ts`, `src/screens/library/BackupNotice.tsx` | **Fase 5:** recordatorio de copia de seguridad |
| `tests/e2e/navegadores.spec.ts`, `medidas.spec.ts`, `biblioteca.ts` | **Fase 5:** recorrido en Chromium, Firefox y WebKit; medidas (con `MEDIR`); biblioteca sintética |
| `herramientas/fuentes/google-books.mjs` | **Fase 5:** qué aportaría Google Books (necesita clave; sin ejecutar de verdad) |
| `docs/capturas/` | Capturas del README del repositorio (datos inventados) |
| `scripts/security-headers.ts` | Genera el `_headers` de los recursos estáticos (CSP y caché) en cada build |
| `worker/` | El código del Worker (`/api/*`): cuentas, sesiones, passkeys, Turnstile, `/api/sync` con D1, el plan B de Wikidata y `/api/translate` (Workers AI). Pruebas en Node con un D1 simulado |
| `src/sync/` | **Fase 3:** fusión por campo, relojes por campo (middleware de Dexie), motor de sincronización, cliente de la API y acciones |

### Cómo se comprueba

```sh
N=~/.nvm/versions/node/v24.16.0/bin
export PATH=$N:$PATH
npm run typecheck && npm test   # tipos, pruebas de lógica, motor y Worker (D1 simulado) y, aparte, el presupuesto de CPU
npm run build && npm run e2e    # de extremo a extremo contra el Worker de verdad (workerd y D1 local; las de 1.000 libros, al final y solas)
CAPTURAS=/carpeta npm run e2e   # además, capturas en claro y oscuro
npx playwright install firefox webkit   # una vez: sin ellos (o si no arrancan), su recorrido se salta con un aviso
# Si el entorno cambia XDG_CACHE_HOME (como el OpenCode de Flatpak), Playwright no encuentra Firefox ni WebKit:
export PLAYWRIGHT_BROWSERS_PATH=$HOME/.cache/ms-playwright
REAL_MATCH=1 npx vitest run src/catalog/real-match.test.ts    # emparejador con la biblioteca real (datos/)
REAL_GENRES=1 npx vitest run src/catalog/genres-real.test.ts  # cobertura de géneros (datos/fuentes/generos.json)
npm run dev                     # para probarla en el navegador (también la API, con D1 local)
MEDIR=nombre npx playwright test medidas                       # medidas de la fase 5 (analisis.md §13)
MEDIR=nombre npx vitest run src/sync/medidas.test.ts           # …y las de la sincronización y D1
```

La build deja la app y el Worker en `.cloudflare/output/v1/workers/default/` (`assets/` y `bundle/`), no en `dist/`. En
local, el secreto de Turnstile sale de `.dev.vars` (copia `.dev.vars.example`) y D1 se guarda en `.cloudflare/state/`.

## Siguiente paso

1. Que el usuario instale la app en el móvil, importe su CSV real, revise los dudosos y la use a diario. Con eso, la fase 1
   está terminada. Lo que salga de ese uso, se corrige.
2. ~~Investigar otras fuentes de datos~~: hecho; Wikidata y BNE ya completan los libros. Google Books, pendiente de clave.
3. ~~Fase 2~~: **terminada el 23-12-2026** y en producción (el usuario compartió su resumen desde el móvil).
4. **Fase 3** (cuentas y sincronización): **unida a `main` y en producción el 24-12-2026**, tras tres revisiones
   independientes. El usuario ya la usa con el móvil y el ordenador; falta que pruebe a desvincular un dispositivo y a
   borrar los datos de sincronización (condición de «terminada»).
5. **Fase 4**: unida a `main` el 25-12-2026. **Terminada el 26-12-2026.**
   **Fase 5**: unida a `main` el 27-12-2026. Siguiente:
   los pasos de «Publicar con GitHub Actions» y «Prueba en un iPhone y en Firefox», más abajo, y la medida de Google Books
   ([herramientas](../../herramientas/README.md)). Ver [plan.md](plan.md).

Para desplegar: push a `main` (Workers Builds construye y publica con `npx cf deploy --prebuilt`). A mano, `npm run deploy` (`npm run build && cf deploy
--prebuilt`) con la sesión de `npx cf auth login`. En ambos casos, pregunta antes al usuario.

**Primer despliegue de la fase 3** (23-12-2026, con permiso del usuario):
1. ~~Widget de Turnstile~~: creado (modo gestionado, solo `incipit.jgalilea.workers.dev`). Su clave de sitio (pública) está
   en `src/sync/turnstile.ts`; el secreto se subió con el despliegue (`--secrets-file`) y no está en ningún archivo. Si hiciera
   falta otro: `cf turnstile widgets rotate-secret` y `cf workers secrets update TURNSTILE_SECRET --worker incipit`.
2. ~~Base D1 `incipit`~~: creada con jurisdicción UE; su id está en `cloudflare.config.ts`. El Worker crea las tablas solo
   (comprobado: 7 tablas, sus índices y 3 triggers).
3. ~~Comando de Workers Builds~~: cambiado el 24-12-2026 de `npx wrangler deploy` (que se configuraba solo como sitio
   estático y no sirve con un Worker con código) a `npx cf deploy --prebuilt`. Las vistas previas de otras ramas siguen
   con `npx wrangler preview`: no se suben otras ramas a GitHub. El secreto de Turnstile se conserva entre despliegues
   (comprobado al redesplegar sin subirlo: sigue en el Worker y un token falso da 403, no 500).
4. ~~Unir `fase-3` con `main`~~: hecho el 24-12-2026, con permiso del usuario.

Comprobado en producción tras desplegar: CSP con Turnstile, `Permissions-Policy: camera=(self)`, la API responde (401 sin
sesión, clave falsa rechazada, token de Turnstile falso rechazado por siteverify, `Origin` de otro sitio rechazado) y las
rutas de la app sirven `index.html`. Un Chromium sin ventana no pasa de Turnstile (le pide marcar la casilla, como debe con
un robot): el recorrido completo en producción lo prueba el usuario en el móvil.

## Publicar con GitHub Actions (fase 5)

`.github/workflows/publicar.yml` prueba cada push a `main`, cada *pull request* y lo que se lance a mano; **solo en un push a
`main` con todo en verde** publica la misma build que ha probado. A mano (*Run workflow*) solo prueba. **Mientras no se hagan
los pasos de abajo, sigue publicando Workers Builds.**

### Pasos del usuario, en este orden

1. **Token de Cloudflare.** En el panel: Account settings → Access management → **Account API tokens** → Create token →
   *Start from scratch*. Alcance **Specified Workers**, solo el Worker `incipit`, con el rol **Editor**. Sin más permisos: la
   documentación dice que publicar un Worker con bindings (D1, etc.) no exige permisos sobre esos recursos
   ([Workers roles](https://developers.cloudflare.com/workers/authorization/workers/)). Cópialo: solo se muestra una vez. Nunca
   en un archivo del repositorio.
2. **ID de la cuenta** ([dónde está](https://developers.cloudflare.com/fundamentals/account/find-account-and-zone-ids/)).
3. **En GitHub:** Settings → Environments → New environment → `produccion`. En *Deployment branches and tags*, *Selected
   branches* → `main`. Dentro, dos *environment secrets*: `CLOUDFLARE_API_TOKEN` y `CLOUDFLARE_ACCOUNT_ID`. (Como secretos del
   repositorio también funcionan, pero cualquier rama podría llegar a leerlos con otro flujo.)
4. **Unir a `main` y subir** (con tu permiso). Si `git push` rechaza el archivo del flujo, a la credencial le falta el permiso
   `workflow`. Esa primera vez publican los dos, Workers Builds y GitHub, con el mismo código.
5. Mira en la pestaña *Actions* que `publicar` termina bien. Luego **desconecta Workers Builds**: panel → Workers & Pages →
   `incipit` → Settings → Builds → **Disconnect**.
6. **Comprueba en producción** que se conserva todo: la app abre, se sincroniza (D1), crear una cuenta pasa Turnstile (su
   secreto) y «Traducir» funciona (Workers AI).

**Sin confirmar** (solo se sabrá al publicar la primera vez): que baste el rol Editor de un solo Worker con `cf deploy
--prebuilt` (los ejemplos de la documentación son con `wrangler`). Si `publicar` falla por permisos (403), cambia el alcance
del token a **todos los Workers** (rol Editor del producto Workers; el antiguo permiso «Workers Scripts: Edit» equivale) y
vuelve a lanzar el trabajo. El flujo se ha ejecutado **una vez** en GitHub (27-12-2026) y falló en las pruebas de lógica,
así que `publicar` no llegó a ejecutarse; la build, las pruebas e2e y WebKit aún no han corrido allí. En local se han
repetido como en GitHub (`CI=1`, `TZ=UTC`, 2 y 4 núcleos).

### Comprobar que un fallo impide publicar

Después del paso 5 (antes, Workers Builds publicaría igual):

1. Apunta la versión publicada: panel → `incipit` → Deployments.
2. Sube a `main` un commit con una prueba que falla a propósito, por ejemplo un archivo `src/fallo.test.ts` con
   `import { expect, it } from 'vitest'` e `it('fallo a propósito', () => expect(1).toBe(2))`.
3. En *Actions*, `pruebas` queda en rojo y `publicar`, **omitido** (*skipped*). En Deployments sigue la misma versión.
4. Deshaz el commit (`git revert`) y sube: esta vez publica, con el mismo código de antes.

## Prueba en un iPhone y en Firefox (fase 5, pendiente)

En el iPhone (Safari, iOS 17.5 o posterior), salvo la última, que es en Firefox:

1. Abre la web y «Compartir → Añadir a pantalla de inicio»: la app se abre sin barra de Safari, con su icono.
2. Buscar → botón de escanear, y apunta a un código de barras: pide la cámara y abre la ficha de ese libro.
3. Ajustes → Sincronizar → «Vincular este dispositivo» y escanea el QR de otro: la cámara lo lee y llegan los libros.
4. Activa una passkey y úsala para entrar en otro dispositivo (o tras desvincular): Face ID y queda vinculado.
5. Resumen → «Crear la imagen» → «Compartir»: sale la hoja de compartir y la imagen se ve igual que en el móvil Android.
6. En esa imagen, «Descargar»: se puede guardar y vuelves a la app sin quedarte atrapado en la vista previa.
7. Ajustes → «Exportar copia»: el JSON queda en Archivos, vuelves a la app y «Importar copia» lo admite.
8. Ajustes → Lectura y las fechas de una lectura: el selector de fecha se abre, guarda y no descuadra la pantalla.
9. Firefox (ordenador o Android): al entrar por primera vez no pide permisos; con un libro puede pedir «almacenar datos».
10. Firefox: añade un libro, ábrelo, vuelve atrás en un estante largo (mismo sitio) y crea la imagen del Resumen.

## Cómo retomar

1. Lee este archivo, [decisiones.md](decisiones.md) y [plan.md](plan.md).
2. Abre `bocetos/e-propuesta.html` en el navegador: es la referencia visual y de comportamiento. Todo se puede tocar (progreso, puntuación, estados, lecturas, ajustes de acento y tema, formatos de exportación).
3. Las herramientas se usan como se explica en [`herramientas/README.md`](../../herramientas/README.md).
4. Al terminar tareas, márcalas en [plan.md](plan.md) y actualiza el estado de este archivo.
