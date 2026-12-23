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

## Estado actual (23-12-2026)

- **Fase 0 (definición): terminada.**
- **Fase 1 (base local): construida, probada y desplegada** en **https://incipit.jgalilea.workers.dev**. Falta que el usuario
  la instale en el móvil, importe su CSV real, revise los dudosos y la use a diario: esa es la condición de «terminada».
- **`main` es la 2.0** y está en GitHub. Cada push a `main` lo despliega Workers Builds en Cloudflare.
- La v1 está archivada en la etiqueta `v1.0.0` y en la rama `v1`. GitHub Pages sigue sirviendo su última publicación.
- La 2.0 se escribió de cero en `src/` y se portó lo útil de la v1.
- **Fase 2 (resumen anual): terminada** y en producción.
- **Fase 3 (cuentas y sincronización): construida y probada en la rama `fase-3`, sin desplegar.** Boceto G revisado por el
  usuario; servidor (`worker/`), motor (`src/sync/`) y pantallas hechos. Falta el despliegue (preguntando antes: crear el
  widget de Turnstile, el secreto y la base D1, y cambiar el comando de Workers Builds) y que el usuario vincule su móvil
  con otro dispositivo. Diseño en [sincronizacion.md](sincronizacion.md).

### Qué hay

| Ruta | Qué es |
|---|---|
| `src/lib/` | Modelo de datos y lógica pura: lecturas, progreso, puntuación, fechas, acentos |
| `src/db/` | IndexedDB con Dexie: esquema versionado, repositorio con deshacer, lecturas en vivo |
| `src/catalog/` | Open Library: búsqueda, edición principal, idioma, portadas validadas, emparejador |
| `src/import/` | Importación del CSV de Goodreads y cola de emparejamiento en segundo plano |
| `src/backup/` | Copias en JSON y CSV; importar la copia de la 2.0 o el JSON de la v1 |
| `src/screens/`, `src/ui/` | Pantallas y componentes (referencia: `bocetos/e-propuesta.html`) |
| `src/sw.ts` | Service worker (Workbox solo para la precarga) |
| `tests/e2e/` | Pruebas de Playwright con un Open Library simulado |
| `scripts/security-headers.ts` | Genera el `_headers` de los recursos estáticos (CSP y caché) en cada build |
| `worker/` | **Fase 3:** el código del Worker (`/api/*`): cuentas, sesiones, passkeys, Turnstile y `/api/sync` con D1. Pruebas en Node con un D1 simulado |
| `src/sync/` | **Fase 3:** fusión por campo, relojes por campo (middleware de Dexie), motor de sincronización, cliente de la API y acciones |

### Cómo se comprueba

```sh
N=~/.nvm/versions/node/v24.16.0/bin
export PATH=$N:$PATH
npm run typecheck && npm test   # tipos y 410 pruebas de lógica, del motor y del Worker (con un D1 simulado)
npm run build && npm run e2e    # 43 pruebas de extremo a extremo contra el Worker de verdad (workerd y D1 local)
CAPTURAS=/carpeta npx playwright test screenshots   # capturas en claro y oscuro
REAL_MATCH=1 npx vitest run src/catalog/real-match.test.ts   # emparejador con la biblioteca real (datos/)
npm run dev                     # para probarla en el navegador (también la API, con D1 local)
```

La build deja la app y el Worker en `.cloudflare/output/v1/workers/default/` (`assets/` y `bundle/`), no en `dist/`. En
local, el secreto de Turnstile sale de `.dev.vars` (copia `.dev.vars.example`) y D1 se guarda en `.cloudflare/state/`.

## Siguiente paso

1. Que el usuario instale la app en el móvil, importe su CSV real, revise los dudosos y la use a diario. Con eso, la fase 1
   está terminada. Lo que salga de ese uso, se corrige.
2. ~~Investigar otras fuentes de datos~~: hecho; Wikidata y BNE ya completan los libros. Google Books, pendiente de clave.
3. ~~Fase 2~~: **terminada el 23-12-2026** y en producción (el usuario compartió su resumen desde el móvil).
4. **Fase 3** (cuentas y sincronización): **construida en la rama `fase-3`**. Siguiente: desplegarla (ver abajo) y que el
   usuario vincule su móvil con otro dispositivo.

Para desplegar: push a `main` (Workers Builds construye y publica). A mano, `npm run deploy` (`npm run build && cf deploy
--prebuilt`) con la sesión de `npx cf auth login`. En ambos casos, pregunta antes al usuario.

**Primer despliegue de la fase 3** (todo con permiso del usuario):
1. Crear el widget de Turnstile para `incipit.jgalilea.workers.dev` (`cf turnstile widgets create`), poner su clave de sitio
   en `src/sync/turnstile.ts` (es pública) y su secreto en el Worker (`cf workers secrets update TURNSTILE_SECRET --worker
   incipit`).
2. La base D1 `incipit`: la crea `cf deploy` si no existe (o se crea antes y se pone su id en `cloudflare.config.ts`). El
   Worker crea las tablas solo.
3. En Workers Builds, cambiar el comando de despliegue a `npx cf deploy --prebuilt` (el de ahora, `cf deploy ./dist`,
   falla con un Worker que tiene código).
4. Unir `fase-3` con `main` y subir.

## Cómo retomar

1. Lee este archivo, [decisiones.md](decisiones.md) y [plan.md](plan.md).
2. Abre `bocetos/e-propuesta.html` en el navegador: es la referencia visual y de comportamiento. Todo se puede tocar (progreso, puntuación, estados, lecturas, ajustes de acento y tema, formatos de exportación).
3. Las herramientas se usan como se explica en [`herramientas/README.md`](../../herramientas/README.md).
4. Al terminar tareas, márcalas en [plan.md](plan.md) y actualiza el estado de este archivo.
