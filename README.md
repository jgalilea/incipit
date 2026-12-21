# Incipit

Diario de lecturas personal, en español y sin red social: qué estás leyendo, qué tienes pendiente, qué has terminado y
qué has abandonado. Una PWA que funciona sin conexión y guarda tus datos en tu dispositivo.

**En producción:** https://incipit.jgalilea.workers.dev

> **Incipit 2.0** sustituye por completo a la v1. La v1 está archivada en la etiqueta
> [`v1.0.0`](https://github.com/jagalile/incipit/tree/v1.0.0) y en la rama
> [`v1`](https://github.com/jagalile/incipit/tree/v1).

## Qué hace

- **Biblioteca:** lo que lees ahora, con el progreso anotado sin abrir el libro (en % o en páginas), los cuatro estantes y
  los leídos del año.
- **Ficha de cada libro:** estado, puntuación del 1 al 10 con su palabra («Un suplicio»… «Imprescindible»), historial de
  lecturas y relecturas con fechas editables, notas privadas y sinopsis. Todo cambio se puede deshacer.
- **Catálogo:** búsqueda en Open Library con preferencia por la edición española de cada obra: en papel, de España, la
  edición normal y con portada. Se puede elegir otra edición.
- **Importación de Goodreads** desde su CSV oficial: la biblioteca aparece al momento y cada libro se busca en el catálogo
  en segundo plano. Cómics y manga se detectan y no se importan salvo que se marquen. Al final, una pantalla para revisar los
  dudosos y elegir el idioma de cada saga.
- **Copias:** exportar en JSON (completa) o CSV, e importar una copia, también la de la v1.
- **Apariencia:** tema claro, oscuro o automático y 8 colores de acento.

Tus datos se guardan solo en tu dispositivo (IndexedDB). Al catálogo solo se envían títulos, autores e ISBN.

## Desarrollo

Requiere Node 24.

```sh
npm install
npm run dev          # servidor de desarrollo
npm run typecheck    # TypeScript estricto
npm test             # pruebas de lógica (Vitest)
npm run build        # build de producción (falla si el JS inicial pasa de 120 KB gzip)
npm run e2e          # pruebas de extremo a extremo (Playwright, sobre la build)
```

React 19, TypeScript, Vite, Dexie (IndexedDB) y un service worker propio con Workbox. Se despliega en un Worker de
Cloudflare: cada push a `main` lo construye y publica Workers Builds.

La documentación del proyecto (decisiones, plan por fases y análisis) está en [`docs/v2/`](docs/v2/README.md).
