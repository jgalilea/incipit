/*
 * Seis metáforas de puntuación sobre la misma escala interna, 0-10
 * (0 = sin puntuar). Cada una se monta en cualquier elemento con
 *
 *   <span data-puntuacion="lomos" data-valor="9" data-tam="g|m|p" data-interactivo></span>
 *
 * y se pinta con variables CSS (--r-lleno, --r-c1…--r-c5, --r-marca…) que
 * cada dirección visual redefine. Interactivas: tocar, arrastrar o teclado
 * (flechas, Inicio/Fin, Retroceso para quitar la puntuación).
 */
;(function () {
  const ETIQUETAS = [
    'Sin puntuar',
    'Un suplicio',
    'Muy flojo',
    'Flojo',
    'Irregular',
    'Pasable',
    'Correcto',
    'Bueno',
    'Muy bueno',
    'Excelente',
    'Imprescindible',
  ]
  const ROMANOS = ['—', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X']

  // Alturas y grosores fijos pero irregulares: parecen libros de verdad y no
  // cambian entre repintados.
  const ALTOS_5 = [0.9, 1, 0.84, 0.95, 0.88]
  const ANCHOS_5 = [1, 1.18, 0.92, 1.06, 1]
  const ALTOS_10 = [0.78, 0.94, 0.72, 1, 0.84, 0.9, 0.7, 0.97, 0.8, 0.88]
  const ANCHOS_10 = [0.6, 0.78, 0.55, 0.7, 0.64, 0.82, 0.52, 0.66, 0.74, 0.58]
  const PILA = [
    [0.96, 0.02],
    [0.86, 0.08],
    [1, 0],
    [0.9, 0.05],
    [0.94, 0.01],
    [0.82, 0.1],
    [0.98, 0.02],
    [0.88, 0.06],
    [0.84, 0.07],
    [0.93, 0.03],
  ]

  const color = (i) => `var(--r-c${(i % 5) + 1}, var(--r-lleno))`

  const TIPOS = {
    lomos: {
      eje: 'h',
      pinta: (v) =>
        `<span class="r-pista">${ALTOS_5.map((h, i) => {
          const f = Math.max(0, Math.min(2, v - 2 * i)) / 2
          return `<span class="r-lomo" style="--h:${h};--w:${ANCHOS_5[i]};--f:${f};--c:${color(i)}"></span>`
        }).join('')}</span>`,
    },
    estante: {
      eje: 'h',
      pinta: (v) =>
        `<span class="r-pista">${ALTOS_10.map(
          (h, i) =>
            `<span class="r-lomo${i < v ? ' lleno' : ''}" style="--h:${h};--w:${ANCHOS_10[i]};--c:${color(i)}"></span>`,
        ).join('')}</span>`,
    },
    marcapaginas: {
      eje: 'h',
      pinta: (v) =>
        `<span class="r-pista"><span class="r-canto"></span><span class="r-cinta" style="--v:${v}"></span></span>`,
    },
    subrayado: {
      eje: 'h',
      pinta: (v) =>
        `<span class="r-pista"><span class="r-marca" style="--v:${v}"></span><span class="r-palabra">${ETIQUETAS[v]}</span></span>`,
    },
    pila: {
      eje: 'v',
      pinta: (v) =>
        `<span class="r-pista">${PILA.map(
          ([w, x], i) =>
            `<span class="r-libro${i < v ? ' lleno' : ''}" style="--w:${w};--x:${x};--c:${color(i)}"></span>`,
        ).join('')}</span>`,
    },
    romanos: {
      eje: 'h',
      pinta: (v) =>
        `<span class="r-numeral">${ROMANOS[v]}</span><span class="r-pista">${Array.from(
          { length: 10 },
          (_, i) => `<span class="r-rombo${i < v ? ' lleno' : ''}"></span>`,
        ).join('')}</span>`,
    },
  }

  const texto = (v) => (v ? `${v} de 10, ${ETIQUETAS[v]}` : 'Sin puntuar')

  function montar(el) {
    if (el._puntuacion) return
    const tipo = el.dataset.puntuacion
    const def = TIPOS[tipo]
    if (!def) return
    const interactivo = 'interactivo' in el.dataset
    const conEtiqueta = el.dataset.etiqueta !== 'no'
    let v = Number(el.dataset.valor) || 0

    el.classList.add('r', `r-${tipo}`, `r-${el.dataset.tam || 'g'}`)

    // «Quitar la puntuación», por si se puntuó sin querer. Va como hermano
    // del control (no dentro): un slider no puede contener otro botón.
    let quitar = null
    if (interactivo && 'borrable' in el.dataset) {
      quitar = document.createElement('button')
      quitar.type = 'button'
      quitar.className = 'r-quitar'
      quitar.textContent = '×'
      quitar.title = 'Quitar la puntuación'
      quitar.setAttribute('aria-label', 'Quitar la puntuación')
      el.after(quitar)
    }

    const pinta = () => {
      el.innerHTML =
        def.pinta(v) +
        (conEtiqueta ? `<span class="r-etiqueta"><b>${v || '–'}</b><span>${ETIQUETAS[v]}</span></span>` : '')
      el.dataset.valor = v
      if (quitar) {
        // visibility (no display) para que no salte el maquetado
        quitar.style.visibility = v ? 'visible' : 'hidden'
        quitar.disabled = !v
      }
      if (interactivo) {
        el.setAttribute('aria-valuenow', v)
        el.setAttribute('aria-valuetext', texto(v))
      } else {
        el.setAttribute('aria-label', texto(v))
      }
    }

    const fijar = (nuevo, avisar = true) => {
      nuevo = Math.max(0, Math.min(10, nuevo))
      if (nuevo === v) return
      v = nuevo
      pinta()
      if (avisar) el.dispatchEvent(new CustomEvent('puntuacion', { detail: v, bubbles: true }))
    }

    el._puntuacion = { fijar: (n) => fijar(n, false), valor: () => v }
    pinta()

    if (!interactivo) {
      el.setAttribute('role', 'img')
      return
    }

    quitar?.addEventListener('click', () => {
      fijar(0)
      el.focus()
    })

    el.tabIndex = 0
    el.setAttribute('role', 'slider')
    el.setAttribute('aria-valuemin', '0')
    el.setAttribute('aria-valuemax', '10')
    el.setAttribute('aria-label', el.dataset.nombre || 'Tu puntuación')

    const desdePuntero = (e) => {
      const r = el.querySelector('.r-pista').getBoundingClientRect()
      const frac = def.eje === 'v' ? (r.bottom - e.clientY) / r.height : (e.clientX - r.left) / r.width
      return Math.max(1, Math.min(10, Math.ceil(frac * 10)))
    }

    let arrastrando = false
    el.addEventListener('pointerdown', (e) => {
      arrastrando = true
      el.setPointerCapture(e.pointerId)
      fijar(desdePuntero(e))
    })
    el.addEventListener('pointermove', (e) => arrastrando && fijar(desdePuntero(e)))
    const soltar = () => (arrastrando = false)
    el.addEventListener('pointerup', soltar)
    el.addEventListener('pointercancel', soltar)

    el.addEventListener('keydown', (e) => {
      const teclas = {
        ArrowRight: v + 1,
        ArrowUp: v + 1,
        ArrowLeft: v - 1,
        ArrowDown: v - 1,
        Home: 1,
        End: 10,
        Backspace: 0,
        Delete: 0,
      }
      if (e.key in teclas) {
        e.preventDefault()
        fijar(teclas[e.key])
      }
    })
  }

  function iniciarPuntuaciones(raiz = document) {
    raiz.querySelectorAll('[data-puntuacion]').forEach(montar)
  }

  window.INCIPIT = Object.assign(window.INCIPIT || {}, { ETIQUETAS, ROMANOS, iniciarPuntuaciones })
})()
