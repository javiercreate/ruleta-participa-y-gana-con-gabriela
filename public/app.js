/* Cliente de Gana con Gabriela: números, registro, pago, ruleta y premios. */
(function () {
  'use strict';

  const COLORES_RUEDA = [
    { fondo: '#e11d48', texto: '#ffffff' },
    { fondo: '#ffffff', texto: '#111111' },
    { fondo: '#111111', texto: '#ffffff' },
    { fondo: '#c9a227', texto: '#111111' },
    { fondo: '#b8bcc2', texto: '#111111' },
    { fondo: '#f1f2f4', texto: '#111111' },
  ];
  const NEGRO = '#111111';
  const ROSA = '#e11d48';
  const BLANCO = '#ffffff';

  const $ = (sel) => document.querySelector(sel);

  const state = {
    config: {
      negocio_nombre: 'Gana con Gabriela',
      sorteo_texto: 'sorteo final de la rifa',
      rifa_premio: '',
      precio_numero: null,
      datos_pago: '',
      whatsapp: '',
      whatsapp_url: null,
      apartado_minutos: 30,
    },
    premios: [],
    conteo: { libres: 0, apartados: 0, vendidos: 0, total: 1000 },
    estados: '',
    sesion: false,
    participante: null,
    mis_numeros: [],
    numeroSeleccionado: null,
    pagoNumero: null,
    girando: false,
    filtroDisponibles: false,
    busqueda: null,
    premioActual: null,
    pollBusy: false,
  };

  let ruleta = null;

  /* ---------------------------------------------------------------- */
  /* Utilidades                                                       */
  /* ---------------------------------------------------------------- */

  async function api(url, options = {}) {
    const opts = { method: options.method || 'GET', credentials: 'same-origin', headers: {} };
    if (options.body !== undefined) {
      opts.headers['content-type'] = 'application/json';
      opts.body = JSON.stringify(options.body);
    }
    let res;
    try {
      res = await fetch(url, opts);
    } catch {
      const err = new Error('No hay conexión con el servidor. Revisa tu internet e intenta de nuevo.');
      err.code = 'sin_conexion';
      throw err;
    }
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (!res.ok) {
      const err = new Error((data && data.mensaje) || 'Ocurrió un error. Intenta de nuevo.');
      err.code = data && data.error;
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function formatoPrecio(n) {
    try {
      return new Intl.NumberFormat('es-VE', { maximumFractionDigits: 2 }).format(Number(n));
    } catch {
      return String(n);
    }
  }

  function formatoTiempo(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const m = String(Math.floor(total / 60)).padStart(2, '0');
    const s = String(total % 60).padStart(2, '0');
    return m + ':' + s;
  }

  function mostrarError(el, mensaje) {
    if (!el) return;
    if (!mensaje) {
      el.hidden = true;
      el.textContent = '';
      return;
    }
    el.textContent = mensaje;
    el.hidden = false;
  }

  function mostrarAvisoInicio(mensaje) {
    const el = $('#aviso-inicio');
    if (!el) return;
    el.textContent = mensaje;
    el.hidden = false;
    clearTimeout(mostrarAvisoInicio._t);
    mostrarAvisoInicio._t = setTimeout(() => {
      if (el.textContent === mensaje) el.hidden = true;
    }, 3500);
  }

  function aplicarTextos() {
    const cfg = state.config;
    document.querySelectorAll('.js-rifa-premio').forEach((el) => {
      el.textContent = cfg.rifa_premio || 'Premio por confirmar';
    });
    document.querySelectorAll('.js-sorteo').forEach((el) => {
      el.textContent = cfg.sorteo_texto || 'sorteo final de la rifa';
    });
  }

  function actualizarConteo() {
    const c = state.conteo || {};
    $('#conteo-libres').textContent = String(c.libres ?? 0);
    $('#conteo-apartados').textContent = String(c.apartados ?? 0);
    $('#conteo-vendidos').textContent = String(c.vendidos ?? 0);
  }

  function actualizarBanner() {
    const banner = $('#banner-sesion');
    const giros = state.participante ? Number(state.participante.giros_disponibles) || 0 : 0;
    const nums = state.mis_numeros.filter((n) => n.estado !== 'libre').length;
    if (!state.sesion) {
      banner.hidden = true;
      return;
    }
    if (giros > 0) {
      banner.hidden = false;
      $('#banner-sesion-texto').textContent =
        giros === 1 ? 'Tienes 1 giro en la ruleta' : 'Tienes ' + giros + ' giros en la ruleta';
      $('#banner-sesion-sub').textContent = '¡Ya puedes girar!';
      $('#btn-banner-ruleta').hidden = false;
      $('#btn-banner-mis').hidden = false;
    } else if (nums > 0) {
      banner.hidden = false;
      $('#banner-sesion-texto').textContent = 'Tus números de la rifa';
      $('#banner-sesion-sub').textContent =
        nums === 1 ? '1 número registrado' : nums + ' números registrados';
      $('#btn-banner-ruleta').hidden = true;
      $('#btn-banner-mis').hidden = false;
    } else {
      banner.hidden = true;
    }
  }

  function aplicarEstado(data) {
    if (data.config) state.config = data.config;
    if (Array.isArray(data.premios)) state.premios = data.premios;
    if (data.conteo) state.conteo = data.conteo;
    if (data.sesion === false) {
      state.sesion = false;
      state.participante = null;
      state.mis_numeros = [];
    } else if (data.participante) {
      state.sesion = true;
      state.participante = data.participante;
    }
    if (Array.isArray(data.mis_numeros)) state.mis_numeros = data.mis_numeros;
    aplicarTextos();
    actualizarConteo();
    actualizarBanner();
    if (ruleta) ruleta.setPremios(state.premios);
  }

  function mostrarPantalla(nombre) {
    document.querySelectorAll('.pantalla').forEach((p) => p.classList.remove('activa'));
    const el = $('#pantalla-' + nombre);
    if (el) el.classList.add('activa');
    if (nombre === 'pago') renderPago();
    if (nombre === 'mis') renderMis();
    if (nombre === 'inicio') renderGrid();
    if (nombre === 'ruleta') actualizarRuletaUI();
    window.scrollTo(0, 0);
  }

  function pantallaActiva() {
    const el = document.querySelector('.pantalla.activa');
    return el ? el.id.replace('pantalla-', '') : '';
  }

  /* ---------------------------------------------------------------- */
  /* Cuadrícula de 1000 números                                       */
  /* ---------------------------------------------------------------- */

  const ESTADOS = { '0': 'libre', '1': 'apartado', '2': 'vendido' };

  function renderGrid() {
    const grid = $('#grid-numeros');
    if (!grid) return;
    if (!state.estados) {
      grid.innerHTML = '<p class="grid-vacio">Cargando números…</p>';
      return;
    }
    const nums = [];
    if (state.busqueda) {
      nums.push(state.busqueda);
    } else {
      for (let i = 1; i <= 1000; i++) nums.push(i);
    }
    const propios = new Map();
    for (const n of state.mis_numeros || []) propios.set(n.numero, n);

    const frag = document.createDocumentFragment();
    let mostrados = 0;
    for (const num of nums) {
      const estado = ESTADOS[state.estados[num - 1]] || 'libre';
      if (state.filtroDisponibles && estado !== 'libre') continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'num-btn num-' + estado + (propios.has(num) ? ' num-mio' : '');
      btn.dataset.numero = String(num);
      btn.textContent = String(num);
      let etiqueta = 'Número ' + num + ': ' + estado;
      if (propios.has(num)) etiqueta += ', tuyo';
      btn.setAttribute('aria-label', etiqueta);
      frag.appendChild(btn);
      mostrados += 1;
    }
    grid.innerHTML = '';
    if (!mostrados) {
      const p = document.createElement('p');
      p.className = 'grid-vacio';
      p.textContent = state.busqueda
        ? 'Ese número no está disponible con el filtro actual.'
        : 'No hay números disponibles en este momento.';
      grid.appendChild(p);
    } else {
      grid.appendChild(frag);
    }
    $('#btn-limpiar-busqueda').hidden = !state.busqueda;
  }

  async function refreshNumbers() {
    try {
      const data = await api('/api/numbers');
      state.estados = data.estados || '';
      state.conteo = data.conteo || state.conteo;
      actualizarConteo();
      if (pantallaActiva() === 'inicio') renderGrid();
    } catch {
      // Se reintenta en el siguiente sondeo.
    }
  }

  function buscarNumero() {
    const raw = $('#buscar-numero').value.trim();
    if (!raw) {
      state.busqueda = null;
      renderGrid();
      return;
    }
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1 || n > 1000) {
      mostrarAvisoInicio('Escribe un número entre 1 y 1000.');
      $('#buscar-numero').focus();
      return;
    }
    state.busqueda = n;
    renderGrid();
    const grid = $('#grid-numeros');
    if (grid) grid.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function limpiarBusqueda() {
    state.busqueda = null;
    $('#buscar-numero').value = '';
    renderGrid();
  }

  /* ---------------------------------------------------------------- */
  /* Ruleta en canvas                                                 */
  /* ---------------------------------------------------------------- */

  class Ruleta {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.premios = [];
      this.rotacion = -0.35;
      this.size = 320;
      window.addEventListener('resize', () => {
        if (this.canvas.offsetParent !== null) {
          this.ajustarTamano();
          this.dibujar();
        }
      });
    }

    setPremios(premios) {
      this.premios = Array.isArray(premios) ? premios.slice() : [];
      this.dibujar();
    }

    ajustarTamano() {
      const rect = this.canvas.getBoundingClientRect();
      const cssSize = Math.max(180, Math.round(Math.min(rect.width || 320, rect.height || 320)));
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      this.size = cssSize;
      this.canvas.width = Math.round(cssSize * dpr);
      this.canvas.height = Math.round(cssSize * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    colorSlice(i, n) {
      let idx = i % COLORES_RUEDA.length;
      if (n > 1 && i === n - 1 && idx === 0) idx = 1;
      return COLORES_RUEDA[idx];
    }

    envolverTexto(texto, maxChars, maxLineas) {
      const palabras = String(texto || '').split(/\s+/).filter(Boolean);
      const lineas = [];
      let actual = '';
      for (const palabra of palabras) {
        const candidata = actual ? actual + ' ' + palabra : palabra;
        if (candidata.length <= maxChars || !actual) {
          actual = candidata.length <= maxChars ? candidata : candidata.slice(0, maxChars - 1) + '…';
        } else {
          lineas.push(actual);
          actual = palabra;
        }
        if (lineas.length === maxLineas) break;
      }
      if (actual && lineas.length < maxLineas) lineas.push(actual);
      if (lineas.length === maxLineas && palabras.join(' ').length > lineas.join(' ').length) {
        const ult = lineas[maxLineas - 1];
        lineas[maxLineas - 1] =
          ult.length > maxChars - 1 ? ult.slice(0, maxChars - 1) + '…' : ult + '…';
      }
      return lineas;
    }

    dibujar() {
      const ctx = this.ctx;
      const size = this.size;
      const n = this.premios.length;
      const cx = size / 2;
      const cy = size / 2;
      const R = size / 2;

      ctx.clearRect(0, 0, size, size);

      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.fillStyle = BLANCO;
      ctx.fill();
      ctx.restore();

      if (!n) return;

      const seg = (Math.PI * 2) / n;
      for (let i = 0; i < n; i++) {
        const inicio = i * seg + this.rotacion;
        const fin = inicio + seg;
        const color = this.colorSlice(i, n);

        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, R, inicio, fin);
        ctx.closePath();
        ctx.fillStyle = color.fondo;
        ctx.fill();
        if (n > 1) {
          ctx.lineWidth = Math.max(2, size * 0.006);
          ctx.strokeStyle = NEGRO;
          ctx.stroke();
        }

        const premio = this.premios[i];
        const nombre = String(premio.nombre || '');
        const fontSize = Math.max(9, Math.round(size * (n >= 7 ? 0.031 : 0.042)));
        const maxChars = Math.max(8, Math.round((seg * R * 0.62) / (fontSize * 0.57)));
        const lineas = this.envolverTexto(nombre, maxChars, 4);
        const lineHeight = fontSize * 1.06;

        ctx.save();
        ctx.translate(cx, cy);
        const anguloMedio = inicio + seg / 2;
        ctx.rotate(anguloMedio);
        const dosPi = Math.PI * 2;
        const normalizado = ((anguloMedio % dosPi) + dosPi) % dosPi;
        const voltear = normalizado > Math.PI / 2 && normalizado < Math.PI * 1.5;
        if (voltear) ctx.rotate(Math.PI);
        ctx.fillStyle = color.texto;
        ctx.font =
          '800 ' + fontSize + 'px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';
        ctx.textAlign = voltear ? 'left' : 'right';
        ctx.textBaseline = 'middle';
        const xTexto = voltear ? -R * 0.94 : R * 0.94;
        const yInicial = -((lineas.length - 1) * lineHeight) / 2;
        for (let j = 0; j < lineas.length; j++) {
          ctx.fillText(lineas[j], xTexto, yInicial + j * lineHeight);
        }
        ctx.restore();
      }
    }

    girarHasta(indice, duracion) {
      return new Promise((resolve) => {
        const n = this.premios.length;
        if (!n) {
          resolve();
          return;
        }
        const seg = (Math.PI * 2) / n;
        const idx = Math.max(0, Math.min(n - 1, Number(indice) || 0));
        const centroSegmento = idx * seg + seg / 2;
        const dosPi = Math.PI * 2;
        const jitter = (Math.random() - 0.5) * seg * 0.55;
        const objetivo = -Math.PI / 2 - centroSegmento + jitter;

        const actual = this.rotacion;
        let delta = ((objetivo - actual) % dosPi + dosPi) % dosPi;
        // Varias vueltas completas (9 a 11) para que el resultado no se adivine antes.
        delta += dosPi * (9 + Math.floor(Math.random() * 3));

        const inicio = actual;
        const t0 = performance.now();
        // Arranca con fuerza y frena poco a poco hasta detenerse.
        const ease = (t) => 1 - Math.pow(1 - t, 3);

        const paso = (ahora) => {
          const p = Math.min(1, (ahora - t0) / duracion);
          this.rotacion = inicio + delta * ease(p);
          this.dibujar();
          if (p < 1) {
            requestAnimationFrame(paso);
          } else {
            this.rotacion = (inicio + delta) % dosPi;
            this.dibujar();
            resolve();
          }
        };
        requestAnimationFrame(paso);
      });
    }
  }

  /* ---------------------------------------------------------------- */
  /* Registro y apartado                                              */
  /* ---------------------------------------------------------------- */

  function abrirRegistro(numero) {
    state.numeroSeleccionado = numero;
    $('#registro-numero').textContent = String(numero);
    const p = state.participante;
    if (p) {
      if (!$('#campo-nombre').value) $('#campo-nombre').value = p.nombre || '';
      if (!$('#campo-telefono').value) $('#campo-telefono').value = p.telefono || '';
    }
    mostrarError($('#error-registro'), '');
    mostrarPantalla('registro');
  }

  async function enviarRegistro(ev) {
    ev.preventDefault();
    const form = ev.currentTarget;
    const nombre = form.nombre.value.trim();
    const telefono = form.telefono.value.trim();
    const errorEl = $('#error-registro');
    mostrarError(errorEl, '');

    if (nombre.replace(/\s+/g, '').length < 2) {
      mostrarError(errorEl, 'Escribe tu nombre para continuar.');
      form.nombre.focus();
      return;
    }
    const soloDigitos = telefono.replace(/\D/g, '');
    if (soloDigitos.length < 10 || soloDigitos.length > 15) {
      mostrarError(errorEl, 'Escribe un teléfono válido (solo números, al menos 10 dígitos).');
      form.telefono.focus();
      return;
    }
    if (!state.numeroSeleccionado) {
      mostrarError(errorEl, 'Elige un número libre primero.');
      mostrarPantalla('inicio');
      return;
    }

    const btn = $('#btn-apartar');
    const texto = btn.querySelector('.btn-texto');
    const cargando = btn.querySelector('.btn-cargando');
    btn.disabled = true;
    texto.hidden = true;
    cargando.hidden = false;

    try {
      const data = await api('/api/reserve', {
        method: 'POST',
        body: { numero: state.numeroSeleccionado, nombre, telefono },
      });
      aplicarEstado(data);
      state.pagoNumero = data.numero;
      await refreshNumbers();
      mostrarPantalla('pago');
    } catch (err) {
      mostrarError(errorEl, err.message);
      if (err.status === 409) {
        await refreshNumbers();
        setTimeout(() => mostrarPantalla('inicio'), 1800);
      }
    } finally {
      btn.disabled = false;
      texto.hidden = false;
      cargando.hidden = true;
    }
  }

  /* ---------------------------------------------------------------- */
  /* Pantalla de pago                                                 */
  /* ---------------------------------------------------------------- */

  function setBotonVisible(el, visible) {
    if (!el) return;
    el.hidden = !visible;
  }

  function renderPago() {
    const num = state.pagoNumero;
    if (!num) return;
    const cfg = state.config;
    const mio = state.mis_numeros.find((n) => n.numero === num);
    const p = state.participante;
    const giros = p ? Number(p.giros_disponibles) || 0 : 0;

    $('#pago-numero').textContent = String(num);

    if (cfg.precio_numero !== null && cfg.precio_numero !== undefined) {
      $('#pago-precio').textContent = formatoPrecio(cfg.precio_numero);
    } else {
      $('#pago-precio').textContent = 'Por confirmar con Gabriela.';
    }
    $('#pago-datos').textContent = cfg.datos_pago
      ? cfg.datos_pago
      : 'Datos de pago pendientes de configurar.';

    const waBtn = $('#btn-comprobante');
    const waAviso = $('#pago-wa-aviso');
    if (cfg.whatsapp_url) {
      const nombre = (p && p.nombre) || (mio && mio.nombre) || '';
      const texto = encodeURIComponent(
        'Hola Gabriela, soy ' +
          nombre +
          '. Aparté el número ' +
          num +
          ' de la rifa de 1000 números. Te envío mi comprobante de pago.'
      );
      waBtn.href = cfg.whatsapp_url + '?text=' + texto;
      waBtn.hidden = false;
      waAviso.hidden = true;
    } else {
      waBtn.hidden = true;
      waAviso.textContent = 'El WhatsApp de Gabriela está pendiente de configurar.';
      waAviso.hidden = false;
    }

    const etiqueta = $('#pago-etiqueta');
    const countdown = $('#pago-countdown');
    const estado = $('#pago-estado');
    const btnRuleta = $('#btn-ir-ruleta');
    const btnOtro = $('#btn-pago-otro');

    if (mio && mio.estado === 'apartado') {
      etiqueta.textContent = 'Tu número apartado';
      countdown.hidden = false;
      estado.className = 'pago-estado info';
      estado.innerHTML =
        '<strong>Tu número está apartado.</strong><p>Cuando Gabriela confirme tu pago, ganarás 1 giro en la ruleta.</p>';
      btnRuleta.hidden = true;
      btnOtro.hidden = true;
      actualizarCountdown();
    } else if (mio && mio.estado === 'vendido') {
      etiqueta.textContent = 'Tu número está pagado';
      countdown.hidden = true;
      estado.className = 'pago-estado listo';
      estado.innerHTML =
        '<strong>¡Pago confirmado!</strong><p>' +
        (giros > 0
          ? 'Ya tienes ' + giros + (giros === 1 ? ' giro' : ' giros') + ' en la ruleta.'
          : 'Ya usaste tus giros. Vuelve al inicio para ver tus números.') +
        '</p>';
      btnRuleta.hidden = giros <= 0;
      btnOtro.hidden = true;
    } else {
      etiqueta.textContent = 'Número liberado';
      countdown.hidden = true;
      estado.className = 'pago-estado vencido';
      estado.innerHTML =
        '<strong>El apartado ya no está activo.</strong><p>El tiempo de 30 minutos terminó o el apartado fue rechazado. El número se liberó.</p>';
      btnRuleta.hidden = true;
      btnOtro.hidden = false;
    }
  }

  function actualizarCountdown() {
    if (pantallaActiva() !== 'pago' || !state.pagoNumero) return;
    const countdown = $('#pago-countdown');
    const mio = state.mis_numeros.find((n) => n.numero === state.pagoNumero);
    if (!mio || mio.estado !== 'apartado') return;
    const restante = mio.expira_en ? Math.max(0, Date.parse(mio.expira_en) - Date.now()) : 0;
    countdown.textContent = restante > 0 ? 'Tiempo restante: ' + formatoTiempo(restante) : 'Tiempo agotado';
  }

  function abrirPago(numero) {
    state.pagoNumero = numero;
    mostrarPantalla('pago');
  }

  /* ---------------------------------------------------------------- */
  /* Mis números                                                      */
  /* ---------------------------------------------------------------- */

  function renderMis() {
    const resumen = $('#mis-resumen');
    const lista = $('#mis-numeros');
    const btnGirar = $('#btn-mis-girar');
    const p = state.participante;

    if (!state.sesion || !p) {
      resumen.textContent =
        'Aún no tienes números apartados ni compras. Vuelve al inicio y elige un número disponible.';
      lista.innerHTML = '';
      btnGirar.hidden = true;
      return;
    }

    const giros = Number(p.giros_disponibles) || 0;
    resumen.innerHTML =
      '<p>Hola, <strong>' +
      escapar(p.nombre) +
      '</strong>.</p><p>' +
      (giros > 0
        ? 'Tienes <strong>' + giros + (giros === 1 ? ' giro' : ' giros') + '</strong> en la ruleta.'
        : 'No tienes giros disponibles ahora.') +
      '</p>';
    btnGirar.hidden = giros <= 0;

    const nums = state.mis_numeros || [];
    if (!nums.length) {
      lista.innerHTML = '<p class="grid-vacio">No tienes números registrados.</p>';
      return;
    }
    lista.innerHTML = nums
      .map((n) => {
        let estadoHtml = '';
        let extra = '';
        if (n.estado === 'apartado') {
          estadoHtml = '<span class="mis-estado apartado">Apartado</span>';
          extra =
            '<button class="btn btn-principal btn-pequeno" type="button" data-ver-pago="' +
            n.numero +
            '">Ver pago</button>';
        } else if (n.estado === 'vendido') {
          estadoHtml = '<span class="mis-estado vendido">Vendido</span>';
        }
        return (
          '<div class="mis-item">' +
          '<div class="mis-item-info"><strong>Número ' +
          escapar(n.numero) +
          '</strong>' +
          estadoHtml +
          '</div>' +
          extra +
          '</div>'
        );
      })
      .join('');
  }

  function escapar(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /* ---------------------------------------------------------------- */
  /* Ruleta y premios                                                 */
  /* ---------------------------------------------------------------- */

  function actualizarRuletaUI() {
    const giros = state.participante ? Number(state.participante.giros_disponibles) || 0 : 0;
    const el = $('#ruleta-giros');
    if (giros <= 0) {
      el.textContent = 'No tienes giros disponibles ahora.';
    } else if (giros === 1) {
      el.textContent = 'Tienes 1 giro disponible';
    } else {
      el.textContent = 'Tienes ' + giros + ' giros disponibles';
    }
    $('#btn-girar').disabled = giros <= 0 || state.girando;
    if (ruleta) {
      ruleta.setPremios(state.premios);
      requestAnimationFrame(() => {
        ruleta.ajustarTamano();
        ruleta.dibujar();
      });
    }
  }

  function mostrarRuleta() {
    if (!state.participante || (Number(state.participante.giros_disponibles) || 0) <= 0) {
      mostrarAvisoInicio('No tienes giros disponibles. Gabriela te avisará cuando confirme tu pago.');
      mostrarPantalla('inicio');
      return;
    }
    mostrarError($('#error-ruleta'), '');
    mostrarPantalla('ruleta');
  }

  async function girar() {
    if (state.girando) return;
    if (!state.participante || (Number(state.participante.giros_disponibles) || 0) <= 0) {
      actualizarRuletaUI();
      return;
    }
    const btn = $('#btn-girar');
    const errorEl = $('#error-ruleta');
    state.girando = true;
    btn.disabled = true;
    btn.textContent = 'Girando…';
    mostrarError(errorEl, '');

    try {
      const data = await api('/api/spin', { method: 'POST' });
      if (data.config) state.config = data.config;
      if (Array.isArray(data.ruleta)) {
        state.premios = data.ruleta.map((p) => ({ ...p }));
        if (ruleta) {
          ruleta.setPremios(state.premios);
          ruleta.ajustarTamano();
        }
      }
      // Giro largo de 6 a 8 segundos, arranca fuerte y frena poco a poco.
      const duracion = 6200 + Math.random() * 1600;
      if (ruleta) await ruleta.girarHasta(data.indice, duracion);
      if (state.participante && data.giros) {
        state.participante.giros_disponibles = data.giros.disponibles;
      }
      if (data.config) aplicarTextos();
      actualizarBanner();
      state.premioActual = data.premio;
      mostrarPremio(data);
    } catch (err) {
      if (err.code === 'sin_giros' || err.code === 'sin_sesion') {
        try {
          await refreshState();
        } catch {
          // sin cambio
        }
        mostrarError(errorEl, err.message);
        actualizarRuletaUI();
      } else {
        mostrarError(errorEl, err.message);
      }
    } finally {
      state.girando = false;
      btn.disabled = false;
      btn.textContent = 'Girar la ruleta';
    }
  }

  function mostrarPremio(data) {
    const premio = data.premio || {};
    const cfg = state.config;
    const p = state.participante;
    const giros = p ? Number(p.giros_disponibles) || 0 : 0;
    const tipo = premio.tipo;

    const insignia = $('#premio-insignia');
    const titulo = $('#premio-titulo');
    const nombre = $('#premio-nombre');
    const texto = $('#premio-texto');
    const info = $('#premio-giros-info');
    const claim = $('#btn-reclamar');
    const waAviso = $('#premio-wa-aviso');
    const btnGirar = $('#btn-premio-girar');

    claim.hidden = true;
    waAviso.hidden = true;
    btnGirar.hidden = true;

    if (tipo === 'nada') {
      insignia.textContent = '↻';
      titulo.textContent = 'Sigue participando';
      nombre.textContent = 'No fue premio esta vez';
      texto.textContent =
        'No te desanimes. Sigues participando en el ' + cfg.sorteo_texto + ' con tus números.';
    } else if (tipo === 'ronda') {
      insignia.textContent = '↻';
      titulo.textContent = '¡Gira otra vez!';
      nombre.textContent = premio.nombre || 'Gira otra vez';
      texto.textContent = 'Ganaste un giro extra en la ruleta. Sigues participando en la rifa.';
    } else {
      insignia.textContent = '★';
      titulo.textContent = '¡Ganaste!';
      nombre.textContent = premio.nombre || 'Premio';
      texto.textContent =
        'Reclama tu premio por WhatsApp con Gabriela. Muéstrale esta pantalla al reclamar.';
      if (cfg.whatsapp_url) {
        const nombreCliente = p ? p.nombre : '';
        const telefonoCliente = p ? p.telefono : '';
        const msg = encodeURIComponent(
          'Hola Gabriela, soy ' +
            nombreCliente +
            ' (' +
            telefonoCliente +
            '). Gané en la ruleta: ' +
            premio.nombre +
            '. Quiero reclamar mi premio.'
        );
        claim.href = cfg.whatsapp_url + '?text=' + msg;
        claim.hidden = false;
      } else {
        waAviso.textContent = 'El WhatsApp de Gabriela está pendiente de configurar.';
        waAviso.hidden = false;
      }
    }

    if (giros > 0) {
      info.textContent = giros === 1 ? 'Te queda 1 giro disponible.' : 'Te quedan ' + giros + ' giros disponibles.';
      btnGirar.textContent = tipo === 'ronda' ? 'Girar otra vez' : 'Girar de nuevo';
      btnGirar.hidden = false;
    } else {
      info.textContent = 'Ya no te quedan giros disponibles.';
    }

    mostrarPantalla('premio');
  }

  /* ---------------------------------------------------------------- */
  /* Sondeo y estado                                                  */
  /* ---------------------------------------------------------------- */

  async function refreshState() {
    const data = await api('/api/state');
    aplicarEstado(data);
  }

  async function poll() {
    if (state.pollBusy || state.girando) return;
    const pantalla = pantallaActiva();
    if (pantalla !== 'inicio' && pantalla !== 'pago' && pantalla !== 'mis' && pantalla !== 'premio') {
      return;
    }
    state.pollBusy = true;
    try {
      if (pantalla === 'inicio') {
        await refreshState();
        await refreshNumbers();
      } else if (pantalla === 'pago') {
        await refreshState();
        await refreshNumbers();
        renderPago();
      } else if (pantalla === 'mis') {
        await refreshState();
        await refreshNumbers();
        renderMis();
      } else if (pantalla === 'premio') {
        await refreshState();
      }
    } catch {
      // Reintenta en el siguiente ciclo.
    } finally {
      state.pollBusy = false;
    }
  }

  /* ---------------------------------------------------------------- */
  /* Modal de premios                                                 */
  /* ---------------------------------------------------------------- */

  function abrirPremios() {
    const modal = $('#modal-premios');
    const lista = $('#lista-premios');
    lista.innerHTML = '';
    (state.premios || []).forEach((p) => {
      const li = document.createElement('li');
      li.textContent = p.nombre;
      if (p.tipo === 'nada') li.className = 'tipo-nada';
      lista.appendChild(li);
    });
    if (!lista.children.length) {
      const li = document.createElement('li');
      li.textContent = 'La lista de premios está cargando. Intenta de nuevo en un momento.';
      lista.appendChild(li);
    }
    modal.hidden = false;
    $('#btn-cerrar-modal').focus();
  }

  function cerrarPremios() {
    $('#modal-premios').hidden = true;
  }

  /* ---------------------------------------------------------------- */
  /* Eventos                                                          */
  /* ---------------------------------------------------------------- */

  function enlazar() {
    $('#grid-numeros').addEventListener('click', (ev) => {
      const btn = ev.target.closest('button[data-numero]');
      if (!btn) return;
      const numero = Number(btn.dataset.numero);
      const estado = ESTADOS[state.estados[numero - 1]] || 'libre';
      const mio = (state.mis_numeros || []).find((n) => n.numero === numero);

      if (estado === 'libre') {
        abrirRegistro(numero);
      } else if (estado === 'apartado') {
        if (mio && mio.estado === 'apartado') {
          abrirPago(numero);
        } else {
          mostrarAvisoInicio('Ese número está apartado por otra persona. Elige otro.');
        }
      } else if (estado === 'vendido') {
        if (mio && mio.estado === 'vendido') {
          mostrarPantalla('mis');
        } else {
          mostrarAvisoInicio('Ese número ya está vendido. Elige otro.');
        }
      }
    });

    $('#btn-buscar-numero').addEventListener('click', buscarNumero);
    $('#btn-limpiar-busqueda').addEventListener('click', limpiarBusqueda);
    $('#buscar-numero').addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        buscarNumero();
      }
    });
    $('#buscar-numero').addEventListener('input', () => {
      if (!$('#buscar-numero').value.trim() && state.busqueda) limpiarBusqueda();
    });
    $('#filtro-disponibles').addEventListener('change', (ev) => {
      state.filtroDisponibles = ev.currentTarget.checked;
      renderGrid();
    });

    $('#form-registro').addEventListener('submit', enviarRegistro);
    $('#btn-girar').addEventListener('click', girar);

    document.querySelectorAll('.btn-volver').forEach((btn) => {
      btn.addEventListener('click', () => mostrarPantalla(btn.dataset.volver || 'inicio'));
    });

    $('#btn-ir-ruleta').addEventListener('click', mostrarRuleta);
    $('#btn-pago-otro').addEventListener('click', () => {
      state.pagoNumero = null;
      mostrarPantalla('inicio');
      refreshNumbers();
    });

    $('#btn-banner-ruleta').addEventListener('click', mostrarRuleta);
    $('#btn-banner-mis').addEventListener('click', () => {
      refreshState()
        .catch(() => {})
        .finally(() => mostrarPantalla('mis'));
    });

    $('#btn-mis-girar').addEventListener('click', mostrarRuleta);
    $('#btn-mis-inicio').addEventListener('click', () => mostrarPantalla('inicio'));
    $('#mis-numeros').addEventListener('click', (ev) => {
      const btn = ev.target.closest('button[data-ver-pago]');
      if (btn) abrirPago(Number(btn.dataset.verPago));
    });

    $('#btn-premio-girar').addEventListener('click', mostrarRuleta);
    $('#btn-premio-inicio').addEventListener('click', () => {
      mostrarPantalla('inicio');
      refreshNumbers();
    });

    $('#btn-ver-premios').addEventListener('click', abrirPremios);
    $('#btn-ver-premios-ruleta').addEventListener('click', abrirPremios);
    $('#btn-cerrar-modal').addEventListener('click', cerrarPremios);
    $('#btn-cerrar-modal-2').addEventListener('click', cerrarPremios);
    $('#modal-premios').addEventListener('click', (ev) => {
      if (ev.target === ev.currentTarget) cerrarPremios();
    });
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && !$('#modal-premios').hidden) cerrarPremios();
    });
  }

  async function iniciar() {
    ruleta = new Ruleta($('#ruleta'));
    enlazar();

    try {
      const data = await api('/api/state');
      aplicarEstado(data);
    } catch (err) {
      mostrarAvisoInicio(err.message);
    } finally {
      const cargando = $('#pantalla-cargando');
      cargando.classList.remove('activa');
      cargando.style.display = 'none';
    }

    await refreshNumbers();
    mostrarPantalla('inicio');

    setInterval(poll, 3500);
    setInterval(actualizarCountdown, 500);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', iniciar);
  } else {
    iniciar();
  }
})();
