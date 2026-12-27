# Incipit — instrucciones para el asistente

Incipit es un diario de lecturas personal en español: una PWA sin red social, alternativa a Goodreads.

- **`main` es Incipit 2.0.** Cada push a `main` lo despliega Cloudflare (Workers Builds) en https://incipit.jgalilea.workers.dev,
  por su cuenta y **sin pasar las pruebas**.
- **GitHub Actions** (`.github/workflows/publicar.yml`, fase 5) prueba y debe publicar. Se ha ejecutado **una vez**
  (27-12-2026): falló en las pruebas y **no publicó**; aún no ha publicado nunca. Falta que publique bien, desconectar
  Workers Builds y comprobarlo: pasos en [`docs/v2/README.md`](docs/v2/README.md). Mientras tanto, pasa las pruebas en
  local antes de subir a `main`.
- **La v1 está archivada** en la etiqueta `v1.0.0` y en la rama `v1`: no se toca. GitHub Pages sigue sirviendo su última
  publicación (https://jgalilea.github.io/incipit/) y ya no se actualiza.

## Antes de nada

Lee **[`docs/v2/README.md`](docs/v2/README.md)**: estado actual, siguiente paso y cómo retomar. Después:

- [`docs/v2/decisiones.md`](docs/v2/decisiones.md): todo lo decidido. **No cambies una decisión sin preguntar.**
- [`docs/v2/plan.md`](docs/v2/plan.md): fases y tareas. Márcalas al terminar y actualiza el estado en `docs/v2/README.md`.
- [`docs/v2/requisitos.md`](docs/v2/requisitos.md): lo que pidió el usuario, con sus palabras, ronda a ronda.
- [`docs/v2/analisis.md`](docs/v2/analisis.md): el porqué, más los datos comprobados (límites de Cloudflare, pruebas con Open Library y con una biblioteca real).
- `bocetos/e-propuesta.html`: la referencia visual y de comportamiento de la 2.0. Todo se puede tocar.

## Cómo trabaja el usuario

- **Todo en español:** la conversación, la interfaz, los comentarios del código y los mensajes de commit (como en la v1).
- Para las decisiones importantes, **pregunta con opciones y una recomendación**; no decidas por tu cuenta lo que cambia el producto.
- Prefiere **ver** antes que leer: bocetos HTML interactivos para validar el diseño antes de construirlo.
- Valora que todo esté **comprobado**: pruebas automáticas y capturas revisadas, y que se diga con claridad lo que falla.
- No quiere perder información: lo que se decida va a `docs/v2/`.

## Reglas

- **No hagas `push` ni publiques nada sin preguntar.** Un push a `main` es un despliegue a producción. Para trabajo largo,
  usa una rama y se une a `main` cuando el usuario lo apruebe.
- **Datos personales solo en `datos/`**, que git ignora (exportación de Goodreads, resultados con su biblioteca, caché). El repositorio es público: nunca hagas commit de su exportación ni de listados de su biblioteca. La documentación cita algunos títulos sueltos como ejemplo de problemas; está bien, pero no añadas listados. A servicios externos (Open Library…) solo se envían título, autor e ISBN.
- `bocetos/muestras/` también se ignora (imágenes con portadas con derechos).
- No toques la rama `v1` ni la etiqueta `v1.0.0` (la v1 archivada).

## Entorno

- **Node no está en el `PATH` de `sh`:** usa `~/.nvm/versions/node/v24.16.0/bin/node` (y su `npm`).
- Hay un Chromium de Playwright en `~/.cache/ms-playwright/`, que usan las pruebas de `herramientas/bocetos/` (ver [`herramientas/README.md`](herramientas/README.md)).
- Si el entorno cambia `XDG_CACHE_HOME` (como el OpenCode de Flatpak), Playwright no encuentra Firefox ni WebKit:
  ejecuta las pruebas con `PLAYWRIGHT_BROWSERS_PATH=$HOME/.cache/ms-playwright`.
- Open Library es lenta y a veces da errores 5xx: haz reintentos y no esperes a que la red quede inactiva en las pruebas.
- Desde la fase 3 el Worker tiene código (`worker/`, la API en `/api/*`): la build deja la app y el Worker en
  `.cloudflare/output/` (no en `dist/`). En local, la API usa D1 en `.cloudflare/state/` y el secreto de `.dev.vars`
  (copia `.dev.vars.example`).
