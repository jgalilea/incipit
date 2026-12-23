# Incipit 2.0 — Documentación

Empieza por aquí para retomar el trabajo.

| Archivo | Qué contiene |
|---|---|
| [README.md](README.md) | Este índice, el estado actual y cómo retomar |
| [requisitos.md](requisitos.md) | La petición original y todas las respuestas del usuario, ronda a ronda |
| [decisiones.md](decisiones.md) | Todo lo decidido, por tema (producto, arquitectura, diseño, seguimiento, resumen, ediciones, importación) |
| [analisis.md](analisis.md) | El porqué: diagnóstico de la v1, límites de Cloudflare comprobados, fuentes de datos, pruebas con Open Library y con una biblioteca real, seguridad y riesgos |
| [plan.md](plan.md) | Fases y tareas, con lo hecho marcado y lo pendiente de decidir |

Material de apoyo:

| Ruta | Qué es | ¿En git? |
|---|---|---|
| `bocetos/` | Bocetos HTML. La propuesta final es **`e-propuesta.html`**; `index.html` enlaza todos | Sí |
| `bocetos/muestras/` | Imágenes exportadas de prueba a 2160 px (llevan portadas con derechos) | No |
| `herramientas/bocetos/` | Pruebas automáticas y capturas de los bocetos | Sí |
| `herramientas/importacion-goodreads/` | Prototipo del emparejador de Goodreads con Open Library | Sí |
| `datos/` | **Datos personales:** exportación de Goodreads, resultados libro a libro, caché de consultas | **No** (ignorado) |

## Estado actual (21-12-2026)

- **Fase 0 (definición): terminada.**
- **Fase 1 (base local): construida, probada y desplegada** en **https://incipit.jgalilea.workers.dev**. Falta que el usuario
  la instale en el móvil, importe su CSV real, revise los dudosos y la use a diario: esa es la condición de «terminada».
- **`main` es la 2.0** y está en GitHub. Cada push a `main` lo despliega Workers Builds en Cloudflare.
- La v1 está archivada en la etiqueta `v1.0.0` y en la rama `v1`. GitHub Pages sigue sirviendo su última publicación.
- La 2.0 se escribió de cero en `src/` y se portó lo útil de la v1.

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
| `scripts/security-headers.ts` | Genera `dist/_headers` (CSP y caché) en cada build |

### Cómo se comprueba

```sh
N=~/.nvm/versions/node/v24.16.0/bin
export PATH=$N:$PATH
npm run typecheck && npm test   # tipos y 58 pruebas de lógica
npm run build && npm run e2e    # 12 pruebas de extremo a extremo (flujos, importación, sin conexión, CSP, axe)
CAPTURAS=/carpeta npx playwright test screenshots   # capturas en claro y oscuro
REAL_MATCH=1 npx vitest run src/catalog/real-match.test.ts   # emparejador con la biblioteca real (datos/)
npm run dev                     # para probarla en el navegador
```

## Siguiente paso

1. Que el usuario instale la app en el móvil, importe su CSV real, revise los dudosos y la use a diario. Con eso, la fase 1
   está terminada. Lo que salga de ese uso, se corrige.
2. ~~Investigar otras fuentes de datos~~: hecho; Wikidata y BNE ya completan los libros. Google Books, pendiente de clave.
3. **Fase 2 hecha en la rama `fuentes`** (sin publicar), con todos los ajustes que pidió el usuario al probarla en el
   móvil (ver plan.md). Falta cerrarla: unir `fuentes` a `main`, desplegar (`npm run deploy`; Workers Builds sigue sin
   conectar) y que el usuario comparta su resumen desde el móvil en producción. Después, la fase 3 (cuentas y
   sincronización).

Para desplegar: push a `main` (Workers Builds construye y publica). A mano, `npm run deploy` con la sesión de
`npx cf auth login`. En ambos casos, pregunta antes al usuario.

## Cómo retomar

1. Lee este archivo, [decisiones.md](decisiones.md) y [plan.md](plan.md).
2. Abre `bocetos/e-propuesta.html` en el navegador: es la referencia visual y de comportamiento. Todo se puede tocar (progreso, puntuación, estados, lecturas, ajustes de acento y tema, formatos de exportación).
3. Las herramientas se usan como se explica en [`herramientas/README.md`](../../herramientas/README.md).
4. Al terminar tareas, márcalas en [plan.md](plan.md) y actualiza el estado de este archivo.
