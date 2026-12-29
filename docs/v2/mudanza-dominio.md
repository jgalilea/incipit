# Incipit 2.0 — Plan de mudanza a un dominio propio

**Sin decidir ni empezar** (pedido por el usuario el 29-12-2026: «por si en un futuro hay cambio de dominio»). Hoy la app está en
https://incipit.jgalilea.workers.dev. Este plan vale para cualquier dominio; aquí se llama `NUEVO`.

## 1. Cuándo

- **Antes de enseñar la app a desconocidos**, mejor que después: cada persona que ya la use tiene que mudarse.
- Si las imágenes del Resumen llevan algún día la dirección, que sea ya la definitiva.
- Mientras la use poca gente conocida, `workers.dev` funciona igual y no cuesta nada.

## 2. Qué dominio

Precios de Cloudflare Registrar consultados el 29-12-2026 (en dólares al año; vende a precio de coste). Hay que volver a mirarlos.

| Opción | Renovación | Notas |
|---|---:|---|
| **Uno para todas las apps**, con subdominios: `incipit.jgalilea.com` | 11,17 en total | El más barato si hay varias apps. Comparten reputación |
| **Uno propio**: `incipitapp.com`, `miincipit.com` | 11,17 | Más claro para el lector. Mejor si Incipit va a crecer |
| `.org` / `.dev` / `.app` | 11,20 / 12,20 / 14,20 | El primer año, más baratos |
| `.es` | — | Cloudflare no los vende; se compra fuera y se usan sus servidores DNS. `incipit.es`, sin comprobar |

«incipit» a secas estaba cogido en `.app`, `.org`, `.net`, `.dev`, `.me`, `.page` y otros.

**Descartados los gratuitos:** `github.io` no ejecuta el servidor; `js.org` solo admite proyectos de JavaScript; `is-a.dev` no garantiza
que dure y un Worker necesita un dominio gestionado en la propia cuenta de Cloudflare (allí, solo «en casos concretos»).

**Cambiar dos veces cuesta dos mudanzas a los usuarios:** elegir pensando en que sea la definitiva.

## 3. Qué está atado a la dirección

El navegador separa los datos por dirección: para él, `NUEVO` es otra app.

| Qué | Qué pasa en `NUEVO` |
|---|---|
| Biblioteca local (IndexedDB), ajustes del dispositivo y portadas guardadas | Empieza vacía. **Lo de la dirección antigua sigue allí**, pero solo se ve desde allí |
| Sesión de sincronización (cookie) | Hay que vincular otra vez cada dispositivo |
| Clave, cuenta y datos del servidor | **Sirven igual**: es el mismo Worker y la misma base D1 |
| Passkeys | **Las antiguas no valen**: van ligadas al nombre (`rpID`, `worker/passkeys.ts`). Se crean otras |
| App instalada | Hay que instalar la nueva y quitar la antigua |
| Permiso de cámara y de almacenamiento persistente | Se piden otra vez |

**Lo que ya funciona con cualquier dirección, sin tocar código:** la comprobación de `Origin` (`worker/http.ts`), las passkeys, el QR
(`location.origin`) y la comprobación de Turnstile (`worker/auth.ts`) usan la dirección de cada petición.

**Consecuencia:** las dos direcciones pueden estar abiertas a la vez, con las mismas cuentas. No hace falta un corte.

## 4. Cómo se muda cada usuario

- **Si sincroniza:** abre `NUEVO` y vincula el dispositivo con la clave, un código o el QR. Le llega todo. Antes, la antigua tiene que
  haber terminado de subir («Sincronizado»).
- **Si no sincroniza:** en la antigua, «Exportar copia»; en `NUEVO`, «Importar copia». O activa la sincronización y sigue el caso anterior.

El aviso de la app (fase B) lo deja en un toque para quien sincroniza: pide un código de vinculación (`POST /api/link`, ya existe) y abre
`https://NUEVO/vincular#código`, que pide confirmar, como el QR.

## 5. Pasos

### A. Preparar (nadie nota nada)
- [ ] Usuario: comprar el dominio, con **renovación automática** y un correo que se lea. Perderlo dejaría a la gente sin acceso.
- [ ] Usuario: en Cloudflare → Turnstile, añadir `NUEVO` a los nombres del widget que hay, **sin quitar el antiguo**. Así la clave de sitio
  (`src/sync/turnstile.ts`) y el secreto no cambian.
- [ ] `cloudflare.config.ts`: `domains: ['NUEVO']`, y dejar `workersDev: true` **escrito** (con `domains`, su valor por defecto cambia).
  Desde el archivo, no desde el panel: tocar el panel bloquea la publicación siguiente ([README.md](README.md), «Publicar»).
- [ ] Publicar. Si Workers Builds no tiene permiso sobre el dominio, publicar una vez a mano, con permiso del usuario.
- [ ] Comprobar en `NUEVO`: la app abre e instala, activar la sincronización (Turnstile), vincular con clave y con QR, crear y usar una
  passkey, traducir, cabeceras y CSP. Y que un dispositivo en cada dirección, con la misma clave, se pasan los cambios.
- [ ] Comprobar que `caches.default` guarda: es lo que faltaba para compartir traducciones y consultas a Wikidata.

### B. Avisar en la dirección antigua
- [ ] Boceto antes, como siempre. Un aviso en la Biblioteca, **solo si `location.hostname` es la antigua**:
  - sincronizando: «Incipit se ha mudado» → «Pasar este dispositivo», que espera a que no quede nada por subir;
  - sin sincronizar: «Guardar copia» y «Abrir la nueva», con los dos pasos explicados.
- [ ] Quien abra la antigua **sin libros** (alguien nuevo) va directo a `NUEVO`.
- [ ] Tras pasar el dispositivo, la antigua lo recuerda y solo enseña el enlace. No borra nada sola: el usuario tiene «Borrar los datos de
  este dispositivo».
- [ ] Pruebas: los dos caminos, con cambios sin subir, sin conexión, con la cuenta llena y con la nueva ya vinculada a otra cuenta.

### C. Cambiar los enlaces
- [ ] README, AGENTS.md, `docs/v2/`, la web del repositorio en GitHub y el texto de contacto que toque.
- [ ] `<link rel="canonical">` a `NUEVO`, para que los buscadores no tengan dos copias.

### D. Mantener la antigua
- [ ] Dejarla **funcionando y actualizada al menos un año**: es gratis, y es donde están los datos de quien no se ha mudado.
- [ ] **Nunca redirigir toda la antigua a la nueva:** quien no se haya mudado ya no podría abrir su biblioteca para sacarla.

## 6. Riesgos

| Riesgo | Cómo se evita |
|---|---|
| Alguien cree que ha perdido sus libros al ver la nueva vacía | El aviso explica los pasos, y en `NUEVO` la Biblioteca vacía recuerda la mudanza durante unos meses |
| Se muda con cambios sin subir | «Pasar este dispositivo» espera a «Sincronizado»; si no puede, ofrece la copia |
| Sigue usando las dos | Si sincroniza, no pasa nada: se juntan. Si no, quedan dos bibliotecas; el aviso sigue hasta que se mude |
| Solo entra con passkey y no guardó la clave | Antes de mudarse, en la antigua: ver la clave o crear una nueva |
| Muchas vinculaciones a la vez | Vincular baja la biblioteca, casi no escribe. Límites en [analisis.md](analisis.md) §11 |
| Con un dominio para varias apps, otra app falla o la atacan | Las cookies de Incipit son solo de su nombre y la API comprueba `Origin`. No poner cookies para todo el dominio |

## 7. Vuelta atrás

Hasta la fase B basta con quitar `domains` y publicar. Después, no hay que volver: habrá bibliotecas que solo estén en `NUEVO`. Si algo falla,
se arregla con las dos direcciones abiertas.

## 8. Terminada cuando

Las dos direcciones funcionan, el usuario ha pasado todos sus dispositivos, los enlaces públicos apuntan a `NUEVO` y la antigua avisa a quien
quede.
