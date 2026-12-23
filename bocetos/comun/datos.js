/*
 * Biblioteca de ejemplo para los bocetos. Las portadas son ediciones en
 * español de Open Library (se cargan de su servidor, hace falta conexión).
 * Si una falla, se dibuja la portada tipográfica de respaldo de cada
 * dirección visual, igual que hará la app con los libros sin portada.
 */
;(function () {
  const OL = (id, tam = 'M') => `https://covers.openlibrary.org/b/id/${id}-${tam}.jpg`

  const libros = {
    junco: { t: 'El infinito en un junco', a: 'Irene Vallejo', c: 9689877, p: 464, y: 2019 },
    dune: { t: 'Dune', a: 'Frank Herbert', c: 15278237, p: 604, y: 1965 },
    sombra: { t: 'La sombra del viento', a: 'Carlos Ruiz Zafón', c: 15156378, p: 576, y: 2001 },
    paramo: { t: 'Pedro Páramo', a: 'Juan Rulfo', c: 1053895, p: 130, y: 1955 },
    hail: { t: 'Proyecto Hail Mary', a: 'Andy Weir', c: 11482074, p: 496, y: 2021 },
    patria: { t: 'Patria', a: 'Fernando Aramburu', c: 8179747, p: 647, y: 2016 },
    nada: { t: 'Nada', a: 'Carmen Laforet', c: 3332414, p: 295, y: 1945 },
    pilares: { t: 'Los pilares de la Tierra', a: 'Ken Follett', c: 10724359, p: 1040, y: 1989 },
    vege: { t: 'La vegetariana', a: 'Han Kang', c: 8027440, p: 192, y: 2007 },
    ficciones: { t: 'Ficciones', a: 'Jorge Luis Borges', c: 14553265, p: 196, y: 1944 },
    hobbit: { t: 'El hobbit', a: 'J. R. R. Tolkien', c: 15146094, p: 310, y: 1937 },
    casa: { t: 'La casa de los espíritus', a: 'Isabel Allende', c: 15215112, p: 453, y: 1982 },
    renglones: { t: 'Los renglones torcidos de Dios', a: 'Torcuato Luca de Tena', c: 9626573, p: 407, y: 1979 },
    ciudad: { t: 'La ciudad y los perros', a: 'Mario Vargas Llosa', c: 12518806, p: 394, y: 1963 },
    rayuela: { t: 'Rayuela', a: 'Julio Cortázar', c: 15103307, p: 633, y: 1963 },
    colera: { t: 'El amor en los tiempos del cólera', a: 'Gabriel García Márquez', c: 15224051, p: 451, y: 1985 },
    crimen: { t: 'Crimen y castigo', a: 'Fiódor Dostoievski', c: 10095295, p: 671, y: 1866 },
    principito: { t: 'El principito', a: 'Antoine de Saint-Exupéry', c: 14994367, p: 96, y: 1943 },
    asquerosos: { t: 'Los asquerosos', a: 'Santiago Lorenzo', c: null, p: 176, y: 2018 },
  }

  /** Leídos en 2026, en orden de fin de lectura. Puntuación interna 1-10.
   *  `mes` es el del fin de la lectura; `inicio`/`fin` sirven para repartir
   *  las páginas por mes. */
  const anio = [
    { id: 'sombra', nota: 9, mes: 'ene', inicio: '2026-01-02', fin: '2026-01-14', relectura: true },
    { id: 'paramo', nota: 10, mes: 'ene', inicio: '2026-01-16', fin: '2026-01-17' },
    { id: 'hail', nota: 9, mes: 'feb', inicio: '2026-01-20', fin: '2026-02-11' },
    { id: 'patria', nota: 8, mes: 'mar', inicio: '2026-02-15', fin: '2026-03-26' },
    { id: 'nada', nota: 9, mes: 'abr', inicio: '2026-03-30', fin: '2026-04-16' },
    { id: 'pilares', nota: 7, mes: 'may', inicio: '2026-04-20', fin: '2026-05-31' },
    { id: 'vege', nota: 6, mes: 'jun', inicio: '2026-06-10', fin: '2026-06-21' },
    { id: 'ficciones', nota: 10, mes: 'jul', inicio: '2026-07-03', fin: '2026-07-25', relectura: true },
    { id: 'hobbit', nota: 8, mes: 'ago', inicio: '2026-08-01', fin: '2026-08-14' },
    // Empezado en septiembre, terminado en octubre: septiembre no termina
    // ningún libro, pero sí tiene páginas leídas.
    { id: 'casa', nota: 8, mes: 'oct', inicio: '2026-09-07', fin: '2026-10-12' },
    { id: 'renglones', nota: 9, mes: 'nov', inicio: '2026-10-20', fin: '2026-11-15' },
    // Sin portada en ningún catálogo: enseña la portada tipográfica de respaldo.
    { id: 'asquerosos', nota: 7, mes: 'dic', inicio: '2026-11-28', fin: '2026-12-06' },
  ]

  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

  /**
   * Las dos formas de calcular la línea de meses del resumen:
   *  - 'libros':  cada libro cuenta 1 en el mes en que lo terminaste.
   *  - 'paginas': las páginas de cada libro se reparten a partes iguales
   *               entre los días que tardaste en leerlo (inicio → fin,
   *               ambos incluidos). Si hay progreso registrado, la app real
   *               usaría ese ritmo en vez del reparto uniforme; si falta la
   *               fecha de inicio (importados de Goodreads), todo va al mes
   *               del fin.
   */
  function porMes(modo) {
    const total = Array(12).fill(0)
    for (const x of anio) {
      const fin = new Date(`${x.fin}T12:00`)
      if (modo === 'libros' || !x.inicio) {
        total[fin.getMonth()] += modo === 'libros' ? 1 : libros[x.id].p
        continue
      }
      const ini = new Date(`${x.inicio}T12:00`)
      const dias = Math.round((fin - ini) / 864e5) + 1
      const porDia = libros[x.id].p / dias
      for (const d = new Date(ini); d <= fin; d.setDate(d.getDate() + 1)) {
        if (d.getFullYear() === 2026) total[d.getMonth()] += porDia
      }
    }
    return total.map((v) => Math.round(v))
  }

  const INCIPIT = {
    libros,
    anio,
    MESES,
    porMes,
    hoy: 'Domingo, 20 de diciembre',
    leyendo: [
      { id: 'junco', pagina: 288, desde: '28 nov' },
      // Sin progreso: es opcional y no se pide nunca.
      { id: 'dune', desde: '3 dic' },
    ],
    pendientes: ['colera', 'crimen', 'ciudad', 'principito'],
    estantes: { leyendo: 2, pendiente: 37, leido: 148, abandonado: 9 },
    ficha: {
      id: 'sombra',
      editorial: 'Planeta',
      edicion: 2016,
      saga: 'El Cementerio de los Libros Olvidados',
      sagaN: 1,
      estado: 'leido',
      nota: 9,
      generos: ['Novela', 'Misterio', 'Histórica'],
      lecturas: [
        { n: 1, inicio: '12 mar 2015', fin: '9 abr 2015', dias: 28 },
        { n: 2, inicio: '2 ene 2026', fin: '14 ene 2026', dias: 12 },
      ],
      notas:
        'Relectura en Navidad. La segunda vez me fijé mucho más en Fermín: es el corazón del libro. Apuntar la escena del Cementerio para regalárselo a Marta.',
      sinopsis:
        'Barcelona, 1945. Una madrugada, el librero Sempere lleva a su hijo Daniel al Cementerio de los Libros Olvidados, donde cada visitante adopta un título para siempre. Daniel elige La sombra del viento, de un tal Julián Carax, y pronto descubre que alguien lleva años buscando y quemando cada ejemplar que queda de sus libros.',
    },
    resumen: {
      anio: 2026,
      libros: 12,
      paginas: 4918,
      paginasDia: 13,
      media: '8,3',
      favorito: 'paramo',
      masLargo: 'pilares',
      masRapido: { id: 'paramo', dias: 2 },
      mesTop: 'enero',
      paises: 7,
      autoras: 3,
      relecturas: 2,
    },
    estados: {
      leyendo: 'Leyendo',
      pendiente: 'Pendiente',
      leido: 'Leído',
      abandonado: 'Abandonado',
    },
    estadosPlural: {
      leyendo: 'Leyendo',
      pendiente: 'Pendientes',
      leido: 'Leídos',
      abandonado: 'Abandonados',
    },

    libro(id) {
      return { id, ...libros[id] }
    },

    /** <img> de la portada, o la portada tipográfica si no hay. */
    portada(id, { tam = 'M', clase = '' } = {}) {
      const l = libros[id]
      if (!l.c) return INCIPIT.portadaTipografica(l, clase)
      return `<img class="portada ${clase}" src="${OL(l.c, tam)}" alt="" decoding="async" onerror="INCIPIT.sinPortada(this)" data-t="${l.t}" data-a="${l.a}">`
    },

    portadaTipografica(l, clase = '') {
      return `<div class="portada sin-portada ${clase}" role="img" aria-label="${l.t}"><span class="sp-titulo">${l.t}</span><span class="sp-autor">${l.a}</span></div>`
    },

    sinPortada(img) {
      const div = document.createElement('div')
      div.innerHTML = INCIPIT.portadaTipografica(
        { t: img.dataset.t, a: img.dataset.a },
        img.className.replace('portada', ''),
      )
      img.replaceWith(div.firstElementChild)
    },

    num(n) {
      return n.toLocaleString('es-ES')
    },

    /** Envuelve el contenido en un teléfono con barra de estado. */
    telefono(contenido, { titulo, nota, extra = '' } = {}) {
      return `<figure>
        <div class="telefono"><div class="pantalla">
          <div class="barra-estado"><span>9:41</span><span class="iconos"><i></i><i></i></span></div>
          <div class="contenido">${contenido}</div>
          ${extra}
          <div class="indicador-inicio"></div>
        </div></div>
        <figcaption><b>${titulo}</b>${nota ?? ''}</figcaption>
      </figure>`
    },

    historia(contenido, { titulo, nota, clase = '' } = {}) {
      return `<figure>
        <div class="historia ${clase}">${contenido}</div>
        <div class="formatos"><span>Historia 9:16</span><span>Publicación 4:5</span><span>Cuadrado 1:1</span></div>
        <figcaption><b>${titulo}</b>${nota ?? ''}</figcaption>
      </figure>`
    },

    /** Cabecera de la página del boceto, con navegación entre direcciones. */
    cabecera(actual, letra, titulo, texto) {
      const paginas = [
        ['a-editorial.html', 'A · Editorial'],
        ['b-suizo.html', 'B · Suizo'],
        ['c-suave.html', 'C · Suave'],
        ['d-oscuro.html', 'D · Oscuro'],
        ['e-propuesta.html', 'E · Propuesta'],
        ['f-resumen.html', 'F · Resumen'],
        ['g-sincronizar.html', 'G · Sincronizar'],
        ['puntuacion.html', 'Puntuación'],
        ['index.html', 'Índice'],
      ]
      return `<header class="boceto-cab">
        <div><p class="boceto-letra">${letra}</p><h1>${titulo}</h1><p>${texto}</p></div>
        <nav>${paginas
          .map(([href, txt]) => `<a href="${href}"${href === actual ? ' aria-current="page"' : ''}>${txt}</a>`)
          .join('')}</nav>
      </header>`
    },
  }

  window.INCIPIT = INCIPIT
})()
