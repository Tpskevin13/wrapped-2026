'use strict';

const $ = (selector, raiz = document) => raiz.querySelector(selector);
const tel = $('#tel');
const numero = n => n.toLocaleString('es-AR');
const espera = ms => new Promise(listo => setTimeout(listo, ms));
// Los textos salen de contenido.toml: se escapan antes de meterlos en el HTML
const limpio = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ---------- Tamaño: --u es el 1% del ancho ---------- */

function medir() {
  document.documentElement.style.setProperty('--escala', Math.min(1, (innerHeight - 40) / 844));
  document.documentElement.style.setProperty('--u', tel.clientWidth / 100 + 'px');
}
addEventListener('resize', medir);
medir();

/* ---------- Cifrado (el espejo de Caja en armar.py) ---------- */

const secreto = location.hash.slice(1); // segunda mitad de la llave: viene en el link
addEventListener('hashchange', () => location.reload()); // por si pega el link completo con la página ya abierta
let publico, llave;

async function crearLlave(clave) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(`${clave}:${secreto}`), 'PBKDF2', false, ['deriveKey']);
  const salt = Uint8Array.from(atob(publico.sal), c => c.charCodeAt(0));
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: publico.vueltas },
    base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
}

async function traer(id, opciones) {
  // Los archivos grandes vienen en partes: "abc~3" son abc-0, abc-1 y abc-2
  const [nombre, partes] = id.split('~');
  const archivos = partes ? Array.from({ length: +partes }, (_, i) => `${nombre}-${i}`) : [nombre];
  const trozos = await Promise.all(archivos.map(async archivo => {
    const respuesta = await fetch(`datos/${archivo}.bin`, opciones);
    if (!respuesta.ok) throw new Error('red');
    return respuesta.arrayBuffer();
  }));
  const datos = await new Blob(trozos).arrayBuffer();
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: datos.slice(0, 12) }, llave, datos.slice(12));
}
const traerTexto = async (id, opciones) => JSON.parse(new TextDecoder().decode(await traer(id, opciones)));

const guardados = new Map();
function url(id, tipo) {
  if (!guardados.has(id)) {
    const pedido = traer(id).then(datos => URL.createObjectURL(new Blob([datos], { type: tipo })));
    pedido.catch(() => guardados.delete(id)); // si falló la conexión, la próxima vez reintenta
    guardados.set(id, pedido);
  }
  return guardados.get(id);
}
const urlFoto = id => url(id, 'image/jpeg');
const urlVideo = id => url(id, 'video/mp4');

/* ---------- Pantalla de bloqueo ---------- */

const bloqueo = $('#bloqueo'), codigo = $('#codigo'), titulo = $('#codigo-titulo'), puntos = $('#puntos'), borrar = $('#borrar');

function reloj() {
  const ahora = new Date();
  $('#fecha').textContent = ahora.toLocaleDateString('es-AR', { weekday: 'long', day: 'numeric', month: 'long' });
  $('#hora').textContent = `${ahora.getHours()}:${String(ahora.getMinutes()).padStart(2, '0')}`;
}
reloj();
const tictac = setInterval(reloj, 5000);

const publicoListo = fetch('datos/publico.json', { cache: 'no-cache' }).then(r => r.json()).then(datos => {
  publico = datos;
  $('#remitente').textContent = datos.remitente;
  $('#aviso-mensaje').textContent = datos.aviso;
  $('#pista').textContent = datos.pista && `Pista: ${datos.pista}`;
});
publicoListo.catch(() => {}); // se vuelve a mirar al poner el código

$('#linterna').onclick = e => {
  const prendida = bloqueo.classList.toggle('prendida');
  e.currentTarget.setAttribute('aria-pressed', prendida);
};
const pedirCodigo = () => {
  codigo.hidden = false;
  if (!secreto) titulo.textContent = 'Falta una parte del link. Abrilo completo, como te lo mandaron.';
};
$('#aviso').onclick = pedirCodigo;
let inicioY = null;
bloqueo.addEventListener('pointerdown', e => { inicioY = e.clientY; });
bloqueo.addEventListener('pointerup', e => { if (inicioY !== null && inicioY - e.clientY > 60) pedirCodigo(); inicioY = null; });

/* ---------- Código ---------- */

let tecleado = '', probando = false;
const letras = ['', '', 'ABC', 'DEF', 'GHI', 'JKL', 'MNO', 'PQRS', 'TUV', 'WXYZ'];
$('#teclas').innerHTML = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map(n => `<button type="button" data-n="${n}">${n}<small aria-hidden="true">${letras[n]}</small></button>`).join('');

function pintarPuntos() {
  [...puntos.children].forEach((p, i) => p.classList.toggle('lleno', i < tecleado.length));
  borrar.textContent = tecleado ? 'Borrar' : 'Cancelar';
}
function teclear(n) {
  if (probando || tecleado.length === 6) return;
  if (!tecleado) titulo.textContent = 'Ingresá el código';
  tecleado += n;
  pintarPuntos();
  if (tecleado.length === 6) probar();
}
function quitar() {
  if (probando) return;
  if (!tecleado) { codigo.hidden = true; return; }
  tecleado = tecleado.slice(0, -1);
  pintarPuntos();
}
$('#teclas').onclick = e => { const tecla = e.target.closest('button'); if (tecla) teclear(tecla.dataset.n); };
borrar.onclick = quitar;

async function probar() {
  probando = true;
  bendecirAudio(); // el iPhone solo deja sonar audio que arrancó con un toque
  puntos.classList.add('pensando');
  try {
    await publicoListo;
    llave = await crearLlave(tecleado);
    datos = await traerTexto('indice', { cache: 'no-cache' });
    desbloquear();
  } catch (error) {
    const claveMal = error.name === 'OperationError'; // así avisa AES-GCM que la llave no abre
    titulo.textContent = claveMal ? 'Ese no es. Probá de nuevo.' : 'No se pudo cargar. Revisá tu conexión y probá de nuevo.';
    if (!secreto) titulo.textContent = 'Falta una parte del link. Abrilo completo, como te lo mandaron.';
    puntos.classList.add('mal');
    setTimeout(() => puntos.classList.remove('mal'), 500);
  } finally {
    puntos.classList.remove('pensando');
    probando = false;
    tecleado = '';
    pintarPuntos();
  }
}

async function desbloquear() {
  $('#wrapped').hidden = false;
  escenas = armarEscenas();
  $('#avance').innerHTML = '<i></i>'.repeat(escenas.length);
  ir(0);
  codigo.hidden = true;
  clearInterval(tictac);
  bloqueo.classList.add('abierto');
  setTimeout(() => bloqueo.remove(), 700);
  precargar();
}

/* ---------- Música ---------- */

const audio = new Audio();
audio.loop = true;
let temaActual = -1, mudo = false;

function bendecirAudio() {
  // Un WAV vacío: deja el reproductor habilitado para cuando empiece la música
  audio.src = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';
  audio.play().catch(() => {});
}
async function musica(i) {
  if (i === temaActual || !datos.canciones[i]) return;
  temaActual = i;
  try {
    const src = await url(datos.canciones[i].id, 'audio/mpeg');
    if (temaActual !== i) return; // mientras cargaba se pidió otra
    audio.src = src;
    if (!mudo) await audio.play();
  } catch { /* sin música igual se puede seguir */ }
}
const seguirMusica = () => { if (!mudo && temaActual >= 0) audio.play().catch(() => {}); };
$('#sonido').onclick = e => {
  mudo = !mudo;
  e.currentTarget.classList.toggle('mudo', mudo);
  e.currentTarget.setAttribute('aria-label', mudo ? 'Activar música' : 'Silenciar música');
  if (mudo) audio.pause(); else seguirMusica();
};
document.addEventListener('visibilitychange', () => { if (document.hidden) audio.pause(); else if ($('#visor').hidden) seguirMusica(); });

/* ---------- Motor de pantallas ---------- */

let datos, escenas = [], actual = -1, vivo = null;

function ir(i) {
  if (i < 0 || i >= escenas.length || i === actual) return;
  const escena = escenas[i];
  if (vivo) {
    vivo.activa = false;
    vivo.limpiar.forEach(f => f());
    const viejo = vivo.el;
    viejo.classList.add('sale');
    setTimeout(() => viejo.remove(), 300);
  }
  actual = i;

  const [x, y, tam, color] = escena.luz;
  const raiz = $('#wrapped').style;
  $('#wrapped').dataset.tipo = escena.tipo;
  raiz.setProperty('--fondo', `var(--${escena.fondo})`);
  raiz.setProperty('--tinta', `var(--${escena.tinta})`);
  raiz.setProperty('--luz-color', `var(--${color || 'luz'})`);
  $('#luz').style.transform = `translate(${tel.clientWidth * x / 100}px, ${tel.clientHeight * y / 100}px) scale(${tam / 100})`;
  const colorReal = getComputedStyle(document.documentElement).getPropertyValue(`--${escena.fondo}`).trim();
  $('meta[name=theme-color]').content = colorReal;
  if (tel.clientWidth === innerWidth) document.body.style.background = colorReal;
  [...$('#avance').children].forEach((barra, n) => barra.classList.toggle('visto', n <= i));

  const el = document.createElement('section');
  el.className = `escena e-${escena.tipo}`;
  el.innerHTML = escena.html;
  $('#escenas').append(el);
  vivo = { el, activa: true, limpiar: [], libre: escena.libre };
  if (escena.tema !== undefined) musica(escena.tema);
  if (escena.entrar) escena.entrar(el, vivo);
}
// Cada pantalla puede atajar el toque (por ejemplo, para pasar a la foto siguiente)
const siguiente = () => { if (!(vivo.siguiente && vivo.siguiente())) ir(actual + 1); };
const anterior = () => { if (!(vivo.anterior && vivo.anterior())) ir(actual - 1); };

let toque = null;
$('#escenas').addEventListener('pointerdown', e => { toque = { x: e.clientX, y: e.clientY }; });
$('#escenas').addEventListener('pointerup', e => {
  const fueToque = toque && Math.hypot(e.clientX - toque.x, e.clientY - toque.y) < 12;
  toque = null;
  if (audio.paused) seguirMusica(); // si el iPhone frenó la música, vuelve con cualquier toque
  if (!fueToque || vivo.libre || e.target.closest('button')) return;
  const caja = tel.getBoundingClientRect();
  if ((e.clientX - caja.left) / caja.width < .28) anterior(); else siguiente();
});
addEventListener('keydown', e => {
  if (!codigo.hidden) {
    if (/^\d$/.test(e.key)) teclear(e.key);
    else if (e.key === 'Backspace') quitar();
  } else if (vivo && $('#visor').hidden) {
    if (e.key === 'ArrowRight') siguiente();
    if (e.key === 'ArrowLeft') anterior();
  }
});

/* ---------- Ayudas para las pantallas ---------- */

const fuenteLista = document.fonts.load('900 40px Anybody').catch(() => {});

// Agranda una palabra o número hasta ocupar todo el ancho disponible
function ajustar(el, texto, tope = 60) {
  const medirAhora = () => {
    const antes = el.textContent;
    el.textContent = texto;
    el.style.cssText = 'font-size:100px;display:inline-block';
    const tam = Math.min(100 * el.parentElement.clientWidth / el.offsetWidth, tel.clientWidth * tope / 100);
    el.style.cssText = `font-size:${tam}px`;
    el.textContent = antes;
  };
  medirAhora();
  fuenteLista.then(medirAhora);
}

function contar(el, hasta, dura, estado, formato = numero) {
  const inicio = performance.now();
  const paso = ahora => {
    if (!estado.activa || estado.cortarCuenta) return;
    const t = Math.min(1, (ahora - inicio) / dura);
    el.textContent = formato(Math.round(hasta * (1 - (1 - t) ** 4)));
    if (t < 1) requestAnimationFrame(paso);
  };
  requestAnimationFrame(paso);
}

const reproducir = video => video.play().catch(() => {}); // en modo ahorro el iPhone puede negarse: queda la foto

function crearVideo(src, conSonido = false) {
  const video = document.createElement('video');
  video.playsInline = true;
  video.muted = !conSonido;
  video.src = src;
  return video;
}

/* ---------- Las pantallas ---------- */

function armarEscenas() {
  const d = datos, tema = parte => d.musica[parte] - 1;
  const fondos = [['violeta', 'papel'], ['coral', 'noche'], ['luz', 'noche'], ['noche', 'papel'], ['lila', 'noche']];

  const lista = [
    {
      tipo: 'sobre', fondo: 'lila', tinta: 'noche', luz: [50, 100, 150], libre: true, entrar: abrirSobre,
      html: `<div class="sobre">
        <div class="sobre-fondo"></div>
        <div class="hoja"><p class="mano">Para ${limpio(d.apodo)}</p><div><p class="gigante">Wrapped</p><p class="gigante ano">2026</p></div></div>
        <div class="sobre-frente"></div><div class="solapa"></div>
        <button class="sello" type="button" aria-label="Abrir la carta">${limpio(d.ella[0])}</button>
      </div><p class="texto">Tocá el sello para abrirla</p>`,
    },
    {
      tipo: 'intro', fondo: 'violeta', tinta: 'papel', luz: [72, 26, 74], tema: tema('carta'),
      html: `<h1 class="titulo sube">${limpio(d.apodo)}, este fue nuestro 2026</h1>
        <p class="texto sube" style="--n:3">Empezó el ${limpio(d.inicio)}.<br>Tocá para seguir.</p>`,
    },
    {
      tipo: 'dias', fondo: 'noche', tinta: 'papel', luz: [104, -4, 34], tema: tema('carta'),
      html: `<div><p class="gigante numero"></p><p class="palabra">días juntos</p></div>
        <div class="dias" aria-hidden="true">${Array.from({ length: d.dias }, (_, i) => `<i style="--i:${i}"></i>`).join('')}</div>
        <p class="texto sube" style="--n:9">Cada luz es un día. Son ${numero(d.meses)} meses o ${numero(d.horas)} horas.</p>`,
      entrar(el, estado) {
        const n = $('.numero', el);
        ajustar(n, numero(d.dias), 40);
        contar(n, d.dias, 3000, estado);
      },
    },
    {
      tipo: 'besos', fondo: 'coral', tinta: 'noche', luz: [14, 104, 96], tema: tema('numeros'),
      html: `<div><p class="gigante numero"></p><p class="palabra">besos</p></div>
        <div class="abajo"><p class="texto sube" style="--n:6">Unos ${numero(Math.round(d.besos / d.dias))} por día.</p>
        <button class="boton sube" style="--n:8" type="button">Dar otro beso</button></div>`,
      entrar: contarBesos,
    },
    {
      tipo: 'abrazos', fondo: 'lila', tinta: 'noche', luz: [50, 50, 0], tema: tema('numeros'),
      html: `<div><p class="gigante numero"></p><p class="palabra">abrazos</p></div>
        <div class="abrazo" aria-hidden="true"><i></i><i></i></div>
        <p class="texto sube" style="--n:8">Uno cada ${numero(Math.round(d.besos / d.abrazos))} besos.</p>`,
      entrar(el, estado) {
        const n = $('.numero', el), formato = v => '+' + numero(v);
        ajustar(n, formato(d.abrazos), 40);
        contar(n, d.abrazos, 2400, estado, formato);
      },
    },
    {
      tipo: 'temas', fondo: 'luz', tinta: 'noche', luz: [100, 0, 60, 'lila'],
      html: `<h2 class="titulo sube">${d.canciones.length} canciones que me hacen acordar a vos</h2>
        <ol class="temas">${d.canciones.map((c, i) => `<li class="sube" style="--n:${i + 2}"><button type="button">
          <span class="puesto">${i + 1}</span><span><b>${limpio(c.titulo)}</b><span>${limpio(c.artista)}</span></span>
          <span class="barras" aria-hidden="true"><i></i><i></i><i></i></span></button></li>`).join('')}</ol>
        <p class="texto sube" style="--n:8">Tocá una para escucharla.</p>`,
      entrar(el) {
        const botones = [...el.querySelectorAll('.temas button')];
        const poner = i => { musica(i); botones.forEach((b, n) => b.classList.toggle('suena', n === i)); };
        botones.forEach((b, i) => { b.onclick = () => poner(i); });
        poner(0);
      },
    },
    ...d.capitulos.map((c, i) => album(c.fotos.map(f => ({ ...f, titulo: c.titulo, bajada: c.bajada })), fondos[i % fondos.length], tema('fotos'))),
  ];

  if (d.momentos.length) {
    lista.push(album(d.momentos.map(m => ({ ...(m.foto || d.tapa), titulo: m.titulo, bajada: `${m.fecha}. ${m.detalle}` })), ['violeta', 'papel'], tema('fotos')));
  }
  if (d.peli) {
    lista.push({
      tipo: 'peli', fondo: 'noche', tinta: 'papel', luz: [50, 50, 0], tema: tema('peli'),
      html: '<h2 class="titulo sube">Nosotros en movimiento</h2>',
      async entrar(el, estado) {
        const src = await urlVideo(d.peli).catch(() => null);
        if (!src || !estado.activa) return;
        const video = crearVideo(src);
        video.loop = true;
        el.prepend(video);
        reproducir(video);
      },
    });
  }
  lista.push(
    {
      tipo: 'todas', fondo: 'noche', tinta: 'papel', luz: [50, 50, 0], libre: true, tema: tema('peli'),
      html: '<h2 class="titulo">Todo junto</h2><div class="grilla"></div><button class="boton flota" type="button">Seguir</button>',
      entrar: mostrarTodas,
    },
    {
      tipo: 'amo', fondo: 'violeta', tinta: 'papel', luz: [100, 100, 70], tema: tema('final'),
      html: `<h2 class="texto sube">Lo que amo de vos</h2>
        <div class="lista">${d.amo.map((a, i) => `<div class="sube" style="--n:${2 + i * 4}"><p class="titulo">${limpio(a.titulo)}</p><p class="texto">${limpio(a.detalle)}</p></div>`).join('')}</div>`,
    },
    {
      tipo: 'planes', fondo: 'luz', tinta: 'noche', luz: [96, 4, 44, 'coral'], tema: tema('final'),
      html: `<div><h2 class="gigante"></h2></div><ul class="planes">${d.planes.map((p, i) => `<li class="sube" style="--n:${2 + i * 3}">${limpio(p)}</li>`).join('')}</ul>`,
      entrar(el) { const h = $('h2', el); h.textContent = '2027'; ajustar(h, '2027', 40); },
    },
    { tipo: 'carta', fondo: 'papel', tinta: 'noche', luz: [50, 50, 0], tema: tema('final'), html: '<div class="carta"></div>', entrar: escribirCarta },
    {
      tipo: 'cierre', fondo: 'noche', tinta: 'papel', luz: [50, 50, 0], tema: tema('final'),
      html: `<img class="postal sube" alt="Resumen de ${limpio(d.ella)} y ${limpio(d.el)} en 2026">
        <div class="cierre-botones sube" style="--n:4"><button class="boton compartir" type="button" disabled>Preparando…</button>
        <button class="boton otra-vez" type="button">Ver de nuevo</button></div>`,
      entrar: mostrarPostal,
    },
  );
  return lista;
}

function abrirSobre(el, estado) {
  const sobre = $('.sobre', el), texto = $('.texto', el);
  $('.sello', el).onclick = async () => {
    if (sobre.classList.contains('abierto')) return;
    musica(datos.musica.carta - 1);
    $('#sonido').hidden = false;
    texto.textContent = '';
    sobre.classList.add('abierto');
    await espera(950);
    sobre.classList.add('sale-hoja');
    await espera(850);
    sobre.classList.add('leida');
    await espera(900);
    texto.style.marginTop = 'calc(var(--u) * 20)';
    texto.textContent = 'Tocá para empezar';
    estado.libre = false;
  };
}

function contarBesos(el, estado) {
  const n = $('.numero', el), formato = v => '+' + numero(v);
  let total = datos.besos;
  ajustar(n, formato(total), 40);
  contar(n, total, 2600, estado, formato);
  const soltar = (x, y, tam, demora) => {
    const beso = document.createElement('span');
    beso.className = 'beso';
    beso.textContent = '💋';
    beso.setAttribute('aria-hidden', 'true');
    beso.style.cssText = `left:${x}%;top:${y}%;--tam:${tam};--giro:${Math.random() * 60 - 30}deg;--espera:${demora}s;--dura:${1.1 + Math.random()}s`;
    beso.onanimationend = () => beso.remove();
    el.append(beso);
  };
  for (let i = 0; i < 26; i++) soltar(Math.random() * 84, 34 + Math.random() * 46, 8 + Math.random() * 14, Math.random() * 2.6);
  $('.boton', el).onclick = () => {
    estado.cortarCuenta = true;
    n.textContent = formato(++total);
    soltar(10 + Math.random() * 66, 36 + Math.random() * 34, 18 + Math.random() * 12, 0);
  };
}

/* Fotos una por una. Las Live se mueven solas, como en el iPhone. */
function album(fotos, [fondo, tinta], tema) {
  return {
    tipo: 'album', fondo, tinta, tema,
    get luz() { // el sol se pone justo en el borde de abajo de la foto
      const u = tel.clientWidth / 100, borde = Math.min(133.33 * u, tel.clientHeight - 32 * u);
      return [88, borde / tel.clientHeight * 100, 19, fondo === 'luz' ? 'coral' : 'luz'];
    },
    html: '<div class="album"></div><div class="album-pie"><h2 class="titulo"></h2><p class="texto"><span class="bajada"></span><span class="cuenta"></span></p></div>',
    entrar(el, estado) {
      const marco = $('.album', el);
      let i = -1, reloj;
      const mostrar = async n => {
        i = n;
        clearTimeout(reloj);
        const foto = fotos[n];
        $('.titulo', el).textContent = foto.titulo;
        $('.bajada', el).textContent = foto.bajada;
        $('.cuenta', el).textContent = fotos.length > 1 ? `${n + 1}/${fotos.length}` : '';
        const vigente = () => estado.activa && i === n;
        const pasar = ms => { clearTimeout(reloj); reloj = setTimeout(() => { if (vigente() && n + 1 < fotos.length) mostrar(n + 1); }, ms); };

        const src = await urlFoto(foto.id).catch(() => null);
        if (!vigente()) return;
        if (!src) return pasar(1500);
        const figura = document.createElement('figure');
        const img = new Image();
        img.alt = foto.titulo;
        img.src = src;
        await img.decode().catch(() => {});
        if (!vigente()) return;
        figura.append(img);
        marco.append(figura);
        setTimeout(() => { while (figura.previousElementSibling) figura.previousElementSibling.remove(); }, 900);
        pasar(foto.live ? 6000 : 3600);
        if (!foto.live) return;

        figura.insertAdjacentHTML('beforeend', '<span class="live">LIVE</span>');
        const srcLive = await urlVideo(foto.live).catch(() => null);
        if (!srcLive) return;
        await espera(900);
        if (!vigente()) return;
        const video = crearVideo(srcLive);
        video.onplaying = () => img.after(video);
        video.onended = () => { video.remove(); if (vigente()) pasar(1300); };
        reproducir(video);
      };
      estado.siguiente = () => i + 1 < fotos.length && (mostrar(i + 1), true);
      estado.anterior = () => i > 0 && (mostrar(i - 1), true);
      estado.limpiar.push(() => clearTimeout(reloj));
      mostrar(0);
    },
  };
}

async function mostrarTodas(el, estado) {
  $('.flota', el).onclick = () => ir(actual + 1);
  const grilla = $('.grilla', el);
  datos.listaTodas ||= traerTexto(datos.todas);
  let todas;
  try { todas = await datos.listaTodas; } catch { datos.listaTodas = null; return; }
  if (!estado.activa) return;
  grilla.innerHTML = todas.map((t, i) => `<button type="button" aria-label="Abrir ${t.video ? 'video' : 'foto'} ${i + 1}"><img src="${t.mini}" alt="">${t.video ? '<em>VIDEO</em>' : t.live ? '<em>LIVE</em>' : ''}</button>`).join('');
  [...grilla.children].forEach((b, i) => { b.onclick = () => abrirVisor(todas[i]); });
}

const visor = $('#visor');
let pedidoVisor = 0;
async function abrirVisor(item) {
  const medio = $('.visor-medio', visor), pedido = ++pedidoVisor;
  medio.textContent = 'Cargando…';
  visor.hidden = false;
  try {
    if (item.video) {
      audio.pause(); // el video tiene su propio sonido
      const video = crearVideo(await urlVideo(item.id), true);
      if (pedido !== pedidoVisor) return;
      video.controls = true;
      medio.replaceChildren(video);
      reproducir(video);
    } else {
      const foto = new Image();
      foto.alt = '';
      foto.src = await urlFoto(item.id);
      if (pedido !== pedidoVisor) return;
      medio.replaceChildren(foto);
      if (!item.live) return;
      const video = crearVideo(await urlVideo(item.live));
      if (pedido !== pedidoVisor) return;
      video.onplaying = () => foto.after(video);
      video.onended = () => video.remove();
      reproducir(video);
    }
  } catch {
    if (pedido === pedidoVisor) medio.textContent = 'No se pudo cargar. Cerrá y probá de nuevo.';
  }
}
$('.visor-cerrar').onclick = () => {
  pedidoVisor++;
  visor.hidden = true;
  $('.visor-medio', visor).replaceChildren();
  seguirMusica();
};

async function escribirCarta(el, estado) {
  const hoja = $('.carta', el), texto = datos.carta;
  let i = 0;
  // Un toque completa la carta; los siguientes la bajan, y recién al final se pasa de pantalla
  estado.siguiente = () => {
    if (i < texto.length) {
      i = texto.length;
      hoja.textContent = texto;
      return true;
    }
    if (hoja.scrollTop + hoja.clientHeight >= hoja.scrollHeight - 12) return false;
    hoja.scrollBy({ top: hoja.clientHeight * .7, behavior: 'smooth' });
    return true;
  };
  await espera(700);
  while (estado.activa && i < texto.length) {
    hoja.textContent = texto.slice(0, ++i);
    hoja.scrollTop = hoja.scrollHeight;
    await espera(texto[i - 1] === '\n' ? 260 : 42);
  }
}

/* ---------- La postal del final: se dibuja en 1080x1920, el tamaño de una historia ---------- */

async function dibujarPostal() {
  const d = datos, lienzo = document.createElement('canvas'), c = lienzo.getContext('2d');
  const color = n => getComputedStyle(document.documentElement).getPropertyValue(`--${n}`).trim();
  const letra = (tam, peso = 900, ancho = 'expanded') => `${peso} ${ancho} ${tam}px Anybody, "Avenir Next", sans-serif`;
  lienzo.width = 1080;
  lienzo.height = 1920;
  await Promise.all([document.fonts.load(letra(40)), document.fonts.load(letra(40, 600, 'normal'))]).catch(() => {});

  c.fillStyle = color('violeta');
  c.fillRect(0, 0, 1080, 1920);
  c.fillStyle = color('luz');
  c.beginPath();
  c.arc(960, 150, 330, 0, Math.PI * 2);
  c.fill();

  const lugares = [[60, 130, 590, 770], [670, 130, 350, 375], [670, 525, 350, 375], [60, 920, 307, 307], [387, 920, 307, 307], [714, 920, 306, 307]];
  await Promise.all(lugares.map(async ([x, y, w, h], i) => {
    if (!d.collage[i]) return;
    const foto = new Image();
    foto.src = await urlFoto(d.collage[i]);
    await foto.decode();
    const escala = Math.max(w / foto.width, h / foto.height), sw = w / escala, sh = h / escala;
    c.save();
    c.beginPath();
    if (c.roundRect) c.roundRect(x, y, w, h, 26); else c.rect(x, y, w, h);
    c.clip();
    c.drawImage(foto, (foto.width - sw) / 2, (foto.height - sh) * .32, sw, sh, x, y, w, h);
    c.restore();
  }));

  // Escribe un texto achicándolo si no entra en el ancho
  const escribir = (texto, x, y, tam, ancho, tono, ...estilo) => {
    c.font = letra(tam, ...estilo);
    const largo = c.measureText(texto).width;
    if (largo > ancho) c.font = letra(tam * ancho / largo, ...estilo);
    c.fillStyle = color(tono);
    c.fillText(texto, x, y);
  };
  escribir(`${d.ella} y ${d.el}`, 56, 1392, 150, 968, 'papel');
  escribir('Wrapped 2026', 60, 1476, 70, 960, 'luz');
  [[numero(d.dias), 'días', 60, 210], ['+' + numero(d.besos), 'besos', 310, 350], ['+' + numero(d.abrazos), 'abrazos', 710, 310]].forEach(([n, que, x, ancho]) => {
    escribir(n, x, 1630, 84, ancho, 'papel');
    escribir(que, x, 1684, 40, ancho, 'papel', 600, 'normal');
  });
  const temas = d.canciones.map(t => t.titulo), corte = Math.ceil(temas.length / 2);
  escribir(temas.slice(0, corte).join(', ') + ',', 60, 1790, 38, 960, 'lila', 600, 'normal');
  escribir(temas.slice(corte).join(', '), 60, 1842, 38, 960, 'lila', 600, 'normal');
  return new Promise((listo, mal) => lienzo.toBlob(b => (b ? listo(b) : mal(new Error('postal'))), 'image/jpeg', .92));
}

async function mostrarPostal(el, estado) {
  const boton = $('.compartir', el);
  $('.otra-vez', el).onclick = () => ir(1);
  // Se dibuja antes del toque: el iPhone solo deja compartir justo después de tocar
  datos.postal ||= dibujarPostal();
  let imagen;
  try { imagen = await datos.postal; } catch {
    datos.postal = null;
    boton.textContent = 'Reintentar';
    boton.disabled = false;
    boton.onclick = () => { boton.disabled = true; mostrarPostal(el, estado); };
    return;
  }
  if (!estado.activa) return;
  const archivo = new File([imagen], 'wrapped-2026.jpg', { type: 'image/jpeg' });
  const src = URL.createObjectURL(imagen);
  estado.limpiar.push(() => setTimeout(() => URL.revokeObjectURL(src), 1000));
  $('.postal', el).src = src;
  const sePuede = navigator.canShare && navigator.canShare({ files: [archivo] });
  boton.textContent = sePuede ? 'Compartir' : 'Guardar imagen';
  boton.disabled = false;
  boton.onclick = async () => {
    if (sePuede) {
      try { await navigator.share({ files: [archivo] }); } catch { /* cerró el menú sin compartir */ }
      return;
    }
    const enlace = document.createElement('a');
    enlace.href = src;
    enlace.download = archivo.name;
    enlace.click();
  };
}

/* Baja todo de a uno, en el orden en que se va a ver */
async function precargar() {
  const d = datos;
  const bajar = promesa => promesa.catch(() => {});
  await bajar(url(d.canciones[d.musica.carta - 1].id, 'audio/mpeg'));
  await bajar(url(d.canciones[d.musica.numeros - 1].id, 'audio/mpeg'));
  for (const c of d.capitulos) {
    for (const f of c.fotos) {
      await bajar(urlFoto(f.id));
      if (f.live) await bajar(urlVideo(f.live));
    }
  }
  for (const c of d.canciones) await bajar(url(c.id, 'audio/mpeg'));
  if (d.peli) await bajar(urlVideo(d.peli));
  for (const id of d.collage) await bajar(urlFoto(id));
}
