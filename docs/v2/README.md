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

- **Fase 0 (definición): terminada.** Fase 1: **sin empezar.**
- Rama de trabajo: **`v2`**. La v1 está en `main`, etiquetada `v1.0.0` y publicada en GitHub Pages; no se toca.
- **Nada subido a GitHub:** la rama `v2` y la etiqueta `v1.0.0` solo existen en local.
- Todavía no hay código de la app 2.0. Solo bocetos, documentación y herramientas. El código de la v1 sigue en `src/` (de `main`) y se reutilizará.

Commits de la rama `v2` (todos en local):

```
Bocetos de dirección visual (A-D) y página de puntuación
Boceto E: propuesta suiza con estantes y aviso del resumen de C
Propuesta E: progreso rápido, aviso de fin de año y resumen con todas las portadas
Propuesta E: ajustes con color de acento, lecturas, formatos y calidad
Propuesta E: tema claro, oscuro y automático (por defecto)
Documenta las decisiones de Incipit 2.0 tomadas hasta ahora
Decisiones: importación de Goodreads probada con una biblioteca real
(+ documentación completa y herramientas en el proyecto)
```

## Siguiente paso

Empezar la **fase 1** ([plan.md](plan.md)). Antes, confirmar con el usuario:

1. Si quiere empezar ya o revisar antes algo (el plan, o un boceto de la pantalla de importación y revisión).
2. Si los identificadores del código siguen en inglés, como en la v1.
3. El subdominio de workers.dev (hace falta al desplegar, al final de la fase 1, no para empezar).

## Cómo retomar

1. Lee este archivo, [decisiones.md](decisiones.md) y [plan.md](plan.md).
2. Abre `bocetos/e-propuesta.html` en el navegador: es la referencia visual y de comportamiento. Todo se puede tocar (progreso, puntuación, estados, lecturas, ajustes de acento y tema, formatos de exportación).
3. Las herramientas se usan como se explica en [`herramientas/README.md`](../../herramientas/README.md).
4. Al terminar tareas, márcalas en [plan.md](plan.md) y actualiza el estado de este archivo.
