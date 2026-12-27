/* Panel de administradora de Gana con Gabriela. */
(function () {
  'use strict';

  const $ = (sel) => document.querySelector(sel);

  const TIPOS = [
    ['numero_gratis', 'Número gratis en la rifa'],
    ['numero_extra', 'Número extra si compra otro'],
    ['descuento_numero', 'Descuento en el próximo número'],
    ['producto_ropa', 'Producto de ropa'],
    ['producto_cuidado', 'Producto de cuidado o maquillaje'],
    ['credito_hogar', 'Descuento en línea blanca o crédito del hogar'],
    ['ronda', 'Gira otra vez (giro extra)'],
    ['nada', 'Sigue participando'],
  ];

  const fmtFecha = new Intl.DateTimeFormat('es-VE', {
    timeZone: 'America/Caracas',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  let lastOverview = null;
  let avisoTimer = null;
  let buscarTimer = null;
  let currentTab = 'resumen';
  let vistaNumeros = 'listado';
  let ultimosNumeros = [];

  try {
    const guardada = localStorage.getItem('admin-vista-numeros');
    if (guardada === 'listado' || guardada === 'mosaico') vistaNumeros = guardada;
  } catch {
    // Sin almacenamiento local: se usa la vista de listado.
  }

  /* ---------------------------------------------------------------- */
  /* Utilidades                                                       */
  /* ---------------------------------------------------------------- */

  function esc(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatoNumero(n) {
    try {
      return new Intl.NumberFormat('es-VE', { maximumFractionDigits: 2 }).format(Number(n));
    } catch {
      return String(n);
    }
  }

  function fechaCorta(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return fmtFecha.format(d).replace(',', '');
  }

  function fechaDia(dia) {
    const partes = String(dia || '').split('-');
    return partes.length === 3 ? partes[2] + '/' + partes[1] + '/' + partes[0] : String(dia || '');
  }

  function tiempoRestante(iso) {
    if (!iso) return '00:00';
    const total = Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / 1000));
    const m = String(Math.floor(total / 60)).padStart(2, '0');
    const s = String(total % 60).padStart(2, '0');
    return m + ':' + s;
  }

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

  function avisar(mensaje, esError = false, selector = '#aviso-global', autoOcultar = true) {
    const el = $(selector);
    if (!el) return;
    el.textContent = mensaje;
    el.classList.toggle('error', !!esError);
    el.hidden = false;
    if (autoOcultar && !esError) {
      clearTimeout(avisoTimer);
      avisoTimer = setTimeout(() => {
        if (el.textContent === mensaje) el.hidden = true;
      }, 3800);
    }
  }

  function ocultarAviso(selector) {
    const el = $(selector);
    if (el) {
      el.hidden = true;
      el.textContent = '';
    }
  }

  function manejarError(err, selector) {
    if (err && err.status === 401) {
      volverAlLogin();
      return;
    }
    avisar((err && err.message) || 'Ocurrió un error.', true, selector, false);
  }

  /* ---------------------------------------------------------------- */
  /* Sesión                                                           */
  /* ---------------------------------------------------------------- */

  function mostrarLogin() {
    $('#admin-app').hidden = true;
    $('#admin-login').hidden = false;
  }

  function volverAlLogin() {
    mostrarLogin();
    avisar('Tu sesión terminó. Ingresa la clave otra vez.', true, '#error-login', false);
  }

  async function mostrarPanel() {
    $('#admin-login').hidden = true;
    $('#admin-app').hidden = false;
    await cargarOverview();
  }

  async function iniciarSesion(ev) {
    ev.preventDefault();
    const form = ev.currentTarget;
    const clave = form.password.value;
    const btn = $('#btn-login');
    ocultarAviso('#error-login');
    if (!clave) {
      avisar('Escribe la clave de administradora.', true, '#error-login', false);
      form.password.focus();
      return;
    }
    btn.disabled = true;
    btn.textContent = 'Ingresando…';
    try {
      await api('/api/admin/login', { method: 'POST', body: { password: clave } });
      form.password.value = '';
      await mostrarPanel();
    } catch (err) {
      avisar(err.message, true, '#error-login', false);
    } finally {
      btn.disabled = false;
      btn.textContent = 'Ingresar';
    }
  }

  async function cerrarSesion() {
    try {
      await api('/api/admin/logout', { method: 'POST' });
    } catch {
      // Se oculta el panel en este navegador de todos modos.
    }
    lastOverview = null;
    ocultarAviso('#error-login');
    mostrarLogin();
  }

  /* ---------------------------------------------------------------- */
  /* Resumen                                                          */
  /* ---------------------------------------------------------------- */

  function renderStats(stats) {
    const items = [
      ['Vendidos', stats.vendidos + ' / ' + stats.total],
      ['Apartados', stats.apartados],
      ['Libres', stats.libres],
      [
        'Ingresos' + (stats.precio_numero !== null ? ' (precio ' + formatoNumero(stats.precio_numero) + ')' : ''),
        stats.ingresos === null ? 'Pendiente' : formatoNumero(stats.ingresos),
      ],
      ['Compradores registrados', stats.participantes],
      ['Giros hoy', stats.giros_hoy],
      ['Premios hoy', stats.premios_hoy],
      ['Números gratis últimas 100 jugadas', stats.numeros_gratis_ultimas_100 + ' / ' + stats.limite_numero_gratis_100],
    ];
    $('#admin-stats').innerHTML = items
      .map(
        ([label, valor]) =>
          '<div class="admin-stat"><strong>' + esc(valor) + '</strong><span>' + esc(label) + '</span></div>'
      )
      .join('');
  }

  function renderAvisoPendientesConfig(config) {
    const faltan = [];
    if (!config.rifa_premio) faltan.push('premio de la rifa');
    if (config.precio_numero === null) faltan.push('precio del número');
    if (!config.datos_pago) faltan.push('datos de pago');
    if (!config.whatsapp) faltan.push('WhatsApp de Gabriela');
    const el = $('#aviso-pendientes-config');
    if (faltan.length) {
      el.textContent = 'Datos pendientes de configurar en Ajustes: ' + faltan.join(', ') + '.';
      el.hidden = false;
    } else {
      el.hidden = true;
      el.textContent = '';
    }
  }

  function renderPendientes(pendientes) {
    const cont = $('#lista-pendientes');
    if (!pendientes || !pendientes.length) {
      cont.innerHTML = '<div class="tabla-vacia">No hay apartados esperando confirmación.</div>';
      return;
    }
    cont.innerHTML = pendientes
      .map(
        (p) =>
          '<div class="pendiente-item">' +
          '<div class="pendiente-info">' +
          '<strong>Número ' + esc(p.numero) + ' · ' + esc(p.nombre) + '</strong>' +
          '<span>Teléfono: ' + esc(p.telefono) + '</span>' +
          '<span>Apartado: ' + esc(fechaCorta(p.apartado_en)) + '</span>' +
          'Vence en <span class="restante-apartado" data-expira="' + esc(p.expira_en) + '">' + esc(tiempoRestante(p.expira_en)) + '</span>' +
          '</div>' +
          '<div class="pendiente-acciones">' +
          '<button class="btn-admin primario" type="button" data-accion="confirmar" data-numero="' + esc(p.numero) + '">Confirmar pago</button>' +
          '<button class="btn-admin peligro" type="button" data-accion="rechazar" data-numero="' + esc(p.numero) + '">Rechazar</button>' +
          '</div>' +
          '</div>'
      )
      .join('');
  }

  function renderSorteo(destino, sorteo, esResumen) {
    if (!sorteo) {
      destino.className = esResumen ? 'tabla-vacia' : 'resultado-sorteo';
      destino.hidden = esResumen ? false : true;
      destino.textContent = 'Todavía no se ha hecho el sorteo.';
      return;
    }
    destino.hidden = false;
    destino.className = esResumen ? 'resultado-sorteo' : 'resultado-sorteo';
    destino.innerHTML =
      'Ganador del sorteo final: <strong>Número ' + esc(sorteo.numero) + '</strong>' +
      '<div>' + esc(sorteo.nombre) + ' · ' + esc(sorteo.telefono) + '</div>' +
      '<div>Fecha: ' + esc(fechaCorta(sorteo.fecha)) + '</div>';
  }

  function rellenarAjustes(config) {
    $('#ajuste-negocio').value = config.negocio_nombre || '';
    $('#ajuste-sorteo').value = config.sorteo_texto || '';
    $('#ajuste-rifa-premio').value = config.rifa_premio || '';
    $('#ajuste-precio').value = config.precio_numero === null ? '' : String(config.precio_numero);
    $('#ajuste-whatsapp').value = config.whatsapp || '';
    $('#ajuste-datos-pago').value = config.datos_pago || '';
  }

  async function cargarOverview() {
    const data = await api('/api/admin/overview');
    lastOverview = data;
    renderStats(data.stats);
    renderAvisoPendientesConfig(data.config);
    renderPendientes(data.pendientes);
    renderPremios();
    rellenarAjustes(data.config);
    renderSorteo($('#resultado-sorteo-resumen'), data.ultimo_sorteo, true);
    if (data.ultimo_sorteo) renderSorteo($('#resultado-sorteo'), data.ultimo_sorteo, false);
    $('#admin-negocio').textContent =
      data.config.negocio_nombre + ' · Hoy ' + fechaDia(data.dia);
    return data;
  }

  /* ---------------------------------------------------------------- */
  /* Premios                                                          */
  /* ---------------------------------------------------------------- */

  function opcionesTipo(actual) {
    return TIPOS.map(
      ([valor, texto]) =>
        '<option value="' + valor + '"' + (valor === actual ? ' selected' : '') + '>' + esc(texto) + '</option>'
    ).join('');
  }

  function renderPremios() {
    const cont = $('#lista-premios-admin');
    const premios = lastOverview ? lastOverview.premios : [];
    if (!premios.length) {
      cont.innerHTML = '<div class="tabla-vacia">No hay premios registrados.</div>';
      return;
    }
    cont.innerHTML = premios
      .map((p) => {
        const esNada = p.tipo === 'nada';
        const prob = (Number(p.probabilidad) || 0).toFixed(1).replace('.', ',');
        const tope = p.tope_diario == null ? null : Number(p.tope_diario);
        const topeAlcanzado = tope !== null && Number(p.ganados_hoy) >= tope;
        const etiquetas = [
          '<span class="etiqueta">Prob. ≈ ' + esc(prob) + ' %</span>',
          '<span class="etiqueta">Ganados hoy: ' + esc(p.ganados_hoy) + (tope !== null ? ' / ' + esc(tope) : '') + '</span>',
        ];
        if (p.tipo === 'numero_gratis') {
          etiquetas.push('<span class="etiqueta">Regla fija: máx. 2 cada 100 giros</span>');
        }
        if (p.tipo === 'ronda') etiquetas.push('<span class="etiqueta">Máx. 1 por persona al día</span>');
        if (topeAlcanzado) etiquetas.push('<span class="etiqueta">Tope alcanzado: pasa a «Sigue participando»</span>');
        if (!p.activo) etiquetas.push('<span class="etiqueta">Inactivo: no sale en la ruleta</span>');
        if (esNada) etiquetas.push('<span class="etiqueta">Recibe las probabilidades bloqueadas</span>');

        return (
          '<div class="admin-tarjeta premio-item" data-id="' + esc(p.id) + '">' +
          '<div class="premio-admin">' +
          '<div class="premio-admin-fila">' +
          '<div class="admin-campo"><label>Nombre</label>' +
          '<input data-campo="nombre" type="text" maxlength="60" value="' + esc(p.nombre) + '"></div>' +
          '<div class="admin-campo"><label>Tipo</label>' +
          '<select data-campo="tipo"' + (esNada ? ' disabled' : '') + '>' + opcionesTipo(p.tipo) + '</select></div>' +
          '<div class="admin-campo"><label>Peso</label>' +
          '<input data-campo="peso" type="number" min="0" max="10000" step="0.1" value="' + esc(p.peso) + '"></div>' +
          '<div class="admin-campo"><label>Tope diario</label>' +
          '<input data-campo="tope" type="number" min="1" step="1" placeholder="Sin tope" value="' +
          (tope === null ? '' : esc(tope)) + '"' + (esNada ? ' disabled' : '') + '></div>' +
          '<div class="admin-campo"><label>Estado</label>' +
          '<label class="check-activo"><input data-campo="activo" type="checkbox"' +
          (p.activo ? ' checked' : '') + (esNada ? ' disabled' : '') + '> Activo</label></div>' +
          '</div>' +
          '<div class="premio-admin-pie">' +
          '<div class="premio-admin-info">' + etiquetas.join('') + '</div>' +
          '<div class="premio-admin-acciones">' +
          '<button class="btn-admin primario" type="button" data-accion="guardar">Guardar</button>' +
          (esNada
            ? ''
            : '<button class="btn-admin peligro" type="button" data-accion="eliminar">Eliminar</button>') +
          '</div></div></div></div>'
        );
      })
      .join('');
  }

  async function guardarPremio(card, premio) {
    const campo = (nombre) => card.querySelector('[data-campo="' + nombre + '"]');
    const body = {
      id: premio.id,
      nombre: campo('nombre').value.trim(),
      tipo: campo('tipo').value,
      peso: Number(campo('peso').value),
      tope_diario: campo('tope').value === '' ? null : Number(campo('tope').value),
      activo: campo('activo').checked,
      orden: premio.orden,
    };
    if (!body.nombre) {
      avisar('El nombre del premio no puede quedar vacío.', true, '#error-premios', false);
      return;
    }
    if (!Number.isFinite(body.peso) || body.peso < 0) {
      avisar('El peso debe ser un número mayor o igual a 0.', true, '#error-premios', false);
      return;
    }
    ocultarAviso('#error-premios');
    const botones = card.querySelectorAll('button');
    botones.forEach((b) => (b.disabled = true));
    try {
      await api('/api/admin/prizes', { method: 'PUT', body });
      await cargarOverview();
      avisar('Premio «' + body.nombre + '» guardado.');
    } catch (err) {
      manejarError(err, '#error-premios');
    } finally {
      botones.forEach((b) => (b.disabled = false));
    }
  }

  async function eliminarPremio(premio) {
    const seguro = window.confirm(
      '¿Eliminar el premio «' + premio.nombre + '» de la ruleta?\n\n' +
        'Los participantes que ya lo ganaron lo conservan en su historial.'
    );
    if (!seguro) return;
    ocultarAviso('#error-premios');
    try {
      await api('/api/admin/prizes?id=' + encodeURIComponent(premio.id), { method: 'DELETE' });
      await cargarOverview();
      avisar('Premio eliminado.');
    } catch (err) {
      manejarError(err, '#error-premios');
    }
  }

  async function agregarPremio(ev) {
    ev.preventDefault();
    const form = ev.currentTarget;
    const nombre = $('#nuevo-nombre').value.trim();
    const tipo = $('#nuevo-tipo').value;
    const peso = Number($('#nuevo-peso').value);
    const topeValor = $('#nuevo-tope').value;
    const activo = $('#nuevo-activo').checked;
    ocultarAviso('#error-nuevo-premio');

    if (!nombre) {
      avisar('Escribe el nombre del premio nuevo.', true, '#error-nuevo-premio', false);
      $('#nuevo-nombre').focus();
      return;
    }
    if (!Number.isFinite(peso) || peso < 0) {
      avisar('El peso debe ser un número mayor o igual a 0.', true, '#error-nuevo-premio', false);
      $('#nuevo-peso').focus();
      return;
    }
    const body = {
      nombre,
      tipo,
      peso,
      tope_diario: topeValor === '' ? null : Number(topeValor),
      activo,
    };
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      await api('/api/admin/prizes', { method: 'POST', body });
      form.reset();
      $('#nuevo-peso').value = '5';
      $('#nuevo-activo').checked = true;
      await cargarOverview();
      avisar('Premio «' + nombre + '» agregado a la ruleta.');
    } catch (err) {
      manejarError(err, '#error-nuevo-premio');
    } finally {
      btn.disabled = false;
    }
  }

  /* ---------------------------------------------------------------- */
  /* Números y pagos                                                  */
  /* ---------------------------------------------------------------- */

  function renderNumeros(numeros) {
    const cont = $('#tabla-numeros');
    ultimosNumeros = numeros;
    cont.classList.toggle('en-mosaico', vistaNumeros === 'mosaico');
    if (!numeros.length) {
      cont.innerHTML = '<div class="tabla-vacia">No se encontraron números con ese filtro.</div>';
      return;
    }
    if (vistaNumeros === 'mosaico') {
      renderMosaicoNumeros(cont, numeros);
      return;
    }
    const filas = numeros
      .map((n) => {
        let detalle = '—';
        let acciones = '—';
        if (n.estado === 'apartado') {
          detalle =
            'Vence en <span class="restante-apartado" data-expira="' + esc(n.expira_en) + '">' +
            esc(tiempoRestante(n.expira_en)) + '</span>';
          acciones =
            '<div class="fila-acciones">' +
            '<button class="btn-admin primario" type="button" data-accion="confirmar" data-numero="' + esc(n.numero) + '">Confirmar</button>' +
            '<button class="btn-admin peligro" type="button" data-accion="rechazar" data-numero="' + esc(n.numero) + '">Rechazar</button>' +
            '</div>';
        } else if (n.estado === 'vendido') {
          detalle =
            esc(fechaCorta(n.vendido_en)) +
            (n.origen === 'manual' ? '<br><span class="etiqueta">Data vieja</span>' : '');
          acciones = '—';
        } else {
          acciones =
            '<button class="btn-admin" type="button" data-accion="manual-preset" data-numero="' + esc(n.numero) + '">Vender a mano</button>';
        }
        return (
          '<tr>' +
          '<td class="numero-grande">' + esc(n.numero) + '</td>' +
          '<td><span class="chip-estado ' + esc(n.estado) + '">' + esc(n.estado) + '</span></td>' +
          '<td>' + esc(n.nombre || '—') + '</td>' +
          '<td class="telefono">' + esc(n.telefono || '—') + '</td>' +
          '<td>' + detalle + '</td>' +
          '<td>' + acciones + '</td>' +
          '</tr>'
        );
      })
      .join('');
    cont.innerHTML =
      '<table class="tabla">' +
      '<thead><tr><th>Número</th><th>Estado</th><th>Nombre</th><th>Teléfono</th><th>Detalle</th><th>Acciones</th></tr></thead>' +
      '<tbody>' + filas + '</tbody>' +
      '</table>';
  }

  function renderMosaicoNumeros(cont, numeros) {
    const botones = numeros
      .map((n) => {
        const titulo =
          'Número ' + n.numero + ': ' + n.estado +
          (n.nombre ? ' · ' + n.nombre : '') +
          (n.telefono ? ' · ' + n.telefono : '');
        return (
          '<button class="mosaico-num mosaico-' + esc(n.estado) + '" type="button"' +
          ' data-accion="tile" data-numero="' + esc(n.numero) + '" data-estado="' + esc(n.estado) + '"' +
          ' title="' + esc(titulo) + '" aria-label="' + esc(titulo) + '">' +
          '<span>' + esc(n.numero) + '</span>' +
          '</button>'
        );
      })
      .join('');
    cont.innerHTML =
      '<div class="mosaico-leyenda">' +
      '<span><i class="punto libre"></i>Libre</span>' +
      '<span><i class="punto apartado"></i>Apartado</span>' +
      '<span><i class="punto vendido"></i>Vendido</span>' +
      '<span class="mosaico-pista">Toca un número para ver su estado y sus acciones.</span>' +
      '</div>' +
      '<div id="mosaico-detalle" class="mosaico-detalle" aria-live="polite" hidden></div>' +
      '<div class="mosaico-numeros">' + botones + '</div>';
  }

  function cerrarDetalleMosaico() {
    const cont = $('#tabla-numeros');
    const caja = cont.querySelector('#mosaico-detalle');
    if (caja) {
      caja.hidden = true;
      caja.innerHTML = '';
    }
    cont.querySelectorAll('.mosaico-num.activo').forEach((el) => el.classList.remove('activo'));
  }

  function mostrarDetalleMosaico(numero) {
    const cont = $('#tabla-numeros');
    const caja = cont.querySelector('#mosaico-detalle');
    const n = ultimosNumeros.find((x) => Number(x.numero) === Number(numero));
    if (!caja || !n) return;
    cont.querySelectorAll('.mosaico-num.activo').forEach((el) => el.classList.remove('activo'));
    cont.querySelectorAll('.mosaico-num[data-numero="' + Number(numero) + '"]').forEach((el) => el.classList.add('activo'));

    let info = '';
    let acciones = '';
    if (n.estado === 'apartado') {
      info =
        '<span>Vence en <span class="restante-apartado" data-expira="' + esc(n.expira_en) + '">' +
        esc(tiempoRestante(n.expira_en)) + '</span></span>';
      acciones =
        '<div class="fila-acciones">' +
        '<button class="btn-admin primario" type="button" data-accion="confirmar" data-numero="' + esc(n.numero) + '">Confirmar</button>' +
        '<button class="btn-admin peligro" type="button" data-accion="rechazar" data-numero="' + esc(n.numero) + '">Rechazar</button>' +
        '</div>';
    } else if (n.estado === 'vendido') {
      info =
        '<span>Vendido: ' + esc(fechaCorta(n.vendido_en)) +
        (n.origen === 'manual' ? ' <span class="etiqueta">Data vieja</span>' : '') + '</span>';
    } else {
      info = '<span>Número libre.</span>';
      acciones =
        '<button class="btn-admin" type="button" data-accion="manual-preset" data-numero="' + esc(n.numero) + '">Vender a mano</button>';
    }

    caja.innerHTML =
      '<div class="mosaico-detalle-fila">' +
      '<strong class="numero-grande">' + esc(n.numero) + '</strong>' +
      '<span class="chip-estado ' + esc(n.estado) + '">' + esc(n.estado) + '</span>' +
      (n.nombre ? '<span><b>Nombre:</b> ' + esc(n.nombre) + '</span>' : '') +
      (n.telefono ? '<span><b>Teléfono:</b> ' + esc(n.telefono) + '</span>' : '') +
      info +
      '</div>' +
      '<div class="mosaico-detalle-acciones">' + acciones +
      '<button class="btn-admin" type="button" data-accion="cerrar-detalle">Cerrar</button>' +
      '</div>';
    caja.hidden = false;
  }

  function activarVistaNumeros(vista) {
    vistaNumeros = vista === 'mosaico' ? 'mosaico' : 'listado';
    try {
      localStorage.setItem('admin-vista-numeros', vistaNumeros);
    } catch {
      // Sin almacenamiento local: solo cambia en esta sesión.
    }
    document.querySelectorAll('.vista-btn').forEach((btn) => {
      const activo = btn.dataset.vista === vistaNumeros;
      btn.classList.toggle('activo', activo);
      btn.setAttribute('aria-pressed', activo ? 'true' : 'false');
    });
    renderNumeros(ultimosNumeros);
  }

  async function cargarNumeros() {
    ocultarAviso('#error-numeros');
    const q = $('#buscar-numeros').value.trim();
    const estado = $('#filtro-estado').value;
    $('#tabla-numeros').innerHTML = '<div class="tabla-vacia">Cargando números…</div>';
    try {
      const data = await api(
        '/api/admin/numbers?estado=' + encodeURIComponent(estado) + '&q=' + encodeURIComponent(q) + '&limit=1000'
      );
      renderNumeros(data.numeros || []);
    } catch (err) {
      manejarError(err, '#error-numeros');
    }
  }

  async function accionPago(accion, numero) {
    const esConfirmar = accion === 'confirmar';
    const msg = esConfirmar
      ? '¿Confirmar el pago del número ' + numero + '?\n\nEl número quedará vendido y el comprador ganará 1 giro en la ruleta.'
      : '¿Rechazar el apartado del número ' + numero + '?\n\nEl número se liberará para otra persona.';
    if (!window.confirm(msg)) return;
    ocultarAviso('#error-numeros');
    try {
      await api('/api/admin/numbers', { method: 'POST', body: { accion, numero } });
      avisar(
        esConfirmar
          ? 'Pago del número ' + numero + ' confirmado. Se le dio 1 giro al comprador.'
          : 'Apartado del número ' + numero + ' rechazado y liberado.'
      );
      await cargarOverview();
      if (currentTab === 'numeros') await cargarNumeros();
    } catch (err) {
      manejarError(err, '#error-numeros');
    }
  }

  async function enviarManual(ev) {
    ev.preventDefault();
    ocultarAviso('#error-manual');
    const numero = Number($('#manual-numero').value);
    const nombre = $('#manual-nombre').value.trim();
    const telefono = $('#manual-telefono').value.trim();
    if (!Number.isInteger(numero) || numero < 1 || numero > 1000) {
      avisar('Escribe un número entre 1 y 1000.', true, '#error-manual', false);
      return;
    }
    if (!nombre || telefono.replace(/\D/g, '').length < 10) {
      avisar('Escribe el nombre y un teléfono válido (al menos 10 dígitos).', true, '#error-manual', false);
      return;
    }
    const btn = ev.currentTarget.querySelector('button[type="submit"]');
    btn.disabled = true;
    try {
      await api('/api/admin/numbers', {
        method: 'POST',
        body: { accion: 'manual', numero, nombre, telefono },
      });
      ev.currentTarget.reset();
      avisar('Número ' + numero + ' marcado como vendido (data vieja).');
      await cargarOverview();
      await cargarNumeros();
    } catch (err) {
      manejarError(err, '#error-manual');
    } finally {
      btn.disabled = false;
    }
  }

  async function importarLista() {
    ocultarAviso('#error-importar');
    const res = $('#resultado-importar');
    res.hidden = true;
    const texto = $('#texto-importar').value;
    if (!texto.trim()) {
      avisar('Pega o escribe la lista de números vendidos.', true, '#error-importar', false);
      return;
    }
    const btn = $('#btn-importar');
    btn.disabled = true;
    btn.textContent = 'Importando…';
    try {
      const data = await api('/api/admin/numbers', {
        method: 'POST',
        body: { accion: 'importar', texto },
      });
      const errores = data.errores || [];
      let html =
        '<div><strong>Importados: ' + esc(data.importados) + '</strong> · Omitidos: ' + esc(data.omitidos) + '</div>';
      if (errores.length) {
        html +=
          '<ul style="margin: 6px 0 0; padding-left: 18px; font-weight: 600;">' +
          errores
            .slice(0, 8)
            .map((e) => '<li>Línea ' + esc(e.linea) + ': ' + esc(e.motivo) + '</li>')
            .join('') +
          '</ul>';
        if (data.total_errores > 8) {
          html += '<div>Y ' + esc(data.total_errores - 8) + ' líneas más con problemas.</div>';
        }
      }
      res.innerHTML = html;
      res.hidden = false;
      if (data.importados > 0) $('#texto-importar').value = '';
      avisar('Importación terminada.');
      await cargarOverview();
      await cargarNumeros();
    } catch (err) {
      manejarError(err, '#error-importar');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Importar lista';
    }
  }

  async function hacerSorteo() {
    const vendidos = lastOverview ? lastOverview.stats.vendidos : 0;
    if (!vendidos) {
      avisar('Todavía no hay números vendidos para el sorteo.', true, '#error-numeros', false);
      return;
    }
    const seguro = window.confirm(
      '¿Hacer el sorteo final ahora entre los ' + vendidos + ' números vendidos?'
    );
    if (!seguro) return;
    const btn = $('#btn-sorteo');
    btn.disabled = true;
    try {
      const data = await api('/api/admin/draw', { method: 'POST' });
      renderSorteo($('#resultado-sorteo'), data.ganador, false);
      renderSorteo($('#resultado-sorteo-resumen'), data.ganador, true);
      avisar('Sorteo realizado: ganó el número ' + data.ganador.numero + '.');
      await cargarOverview();
    } catch (err) {
      manejarError(err, '#error-numeros');
    } finally {
      btn.disabled = false;
    }
  }

  /* ---------------------------------------------------------------- */
  /* Compradores                                                      */
  /* ---------------------------------------------------------------- */

  function renderCompradores(data) {
    const resumen = $('#compradores-resumen');
    if (!data.total) {
      resumen.textContent = 'Todavía no hay compradores ni participantes registrados.';
    } else if (data.total > data.mostrados) {
      resumen.textContent =
        'Mostrando ' + data.mostrados + ' de ' + data.total + ' compradores (los más recientes primero).';
    } else {
      resumen.textContent =
        data.total === 1 ? '1 comprador registrado.' : data.total + ' compradores registrados.';
    }

    const cont = $('#tabla-compradores');
    const compradores = data.participantes || [];
    if (!compradores.length) {
      cont.innerHTML = '<div class="tabla-vacia">No se encontraron compradores.</div>';
      return;
    }

    const filas = compradores
      .map((p) => {
        const nums = p.numeros && p.numeros.length
          ? p.numeros
              .map(
                (n) =>
                  '<span class="chip-premio' + (n.estado === 'vendido' ? ' producto' : '') + '">#' +
                  esc(n.numero) + (n.estado === 'apartado' ? ' (apartado)' : '') + '</span>'
              )
              .join('')
          : '—';
        const premios = p.premios && p.premios.length
          ? p.premios
              .map(
                (pr) =>
                  '<span class="chip-premio">' + esc(pr.nombre + (pr.veces > 1 ? ' ×' + pr.veces : '')) + '</span>'
              )
              .join('')
          : '—';
        return (
          '<tr data-id="' + esc(p.id) + '">' +
          '<td><input class="nombre" data-campo="nombre" type="text" maxlength="60" value="' + esc(p.nombre) + '"></td>' +
          '<td><input data-campo="telefono" type="tel" maxlength="20" value="' + esc(p.telefono) + '"></td>' +
          '<td>' + nums + '</td>' +
          '<td><input data-campo="giros" type="number" min="0" max="1000" step="1" value="' + esc(p.giros_disponibles) + '"></td>' +
          '<td>' + esc(p.giros_totales) + ' giros<br>' + esc(p.premios_ganados) + ' premios</td>' +
          '<td>' + premios + '</td>' +
          '<td><button class="btn-admin primario" type="button" data-accion="guardar-comprador">Guardar</button></td>' +
          '</tr>'
        );
      })
      .join('');

    cont.innerHTML =
      '<table class="tabla">' +
      '<thead><tr><th>Nombre</th><th>Teléfono</th><th>Números</th><th>Giros disp.</th><th>Historial</th><th>Premios</th><th></th></tr></thead>' +
      '<tbody>' + filas + '</tbody>' +
      '</table>';
  }

  async function cargarCompradores() {
    ocultarAviso('#error-compradores');
    const q = $('#buscar-compradores').value.trim();
    $('#compradores-resumen').textContent = 'Cargando compradores…';
    try {
      const data = await api('/api/admin/participants?q=' + encodeURIComponent(q) + '&limit=1000');
      renderCompradores(data);
    } catch (err) {
      manejarError(err, '#error-compradores');
    }
  }

  async function guardarComprador(btn) {
    const tr = btn.closest('tr');
    if (!tr) return;
    const id = Number(tr.dataset.id);
    const campo = (n) => tr.querySelector('[data-campo="' + n + '"]');
    const body = {
      id,
      nombre: campo('nombre').value.trim(),
      telefono: campo('telefono').value.trim(),
      giros_disponibles: Number(campo('giros').value),
    };
    ocultarAviso('#error-compradores');
    btn.disabled = true;
    try {
      await api('/api/admin/participants', { method: 'PUT', body });
      avisar('Comprador actualizado.');
      await cargarCompradores();
      await cargarOverview();
    } catch (err) {
      manejarError(err, '#error-compradores');
    } finally {
      btn.disabled = false;
    }
  }

  async function exportarCSV() {
    ocultarAviso('#error-compradores');
    try {
      const res = await fetch('/api/admin/export', { credentials: 'same-origin' });
      if (!res.ok) {
        let mensaje = 'No se pudo descargar el CSV.';
        try {
          const data = await res.json();
          if (data && data.mensaje) mensaje = data.mensaje;
        } catch {
          // sin cuerpo JSON
        }
        if (res.status === 401) {
          volverAlLogin();
          return;
        }
        throw new Error(mensaje);
      }
      const blob = await res.blob();
      const cd = res.headers.get('content-disposition') || '';
      const m = /filename="?([^";]+)"?/.exec(cd);
      const nombreArchivo = m ? m[1] : 'compradores-gana-con-gabriela.csv';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = nombreArchivo;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      avisar('Descargando la lista de compradores en CSV.');
    } catch (err) {
      avisar(err.message, true, '#error-compradores', false);
    }
  }

  /* ---------------------------------------------------------------- */
  /* Ajustes                                                          */
  /* ---------------------------------------------------------------- */

  async function guardarAjustes(ev) {
    ev.preventDefault();
    ocultarAviso('#error-ajustes');
    const body = {
      negocio_nombre: $('#ajuste-negocio').value.trim(),
      sorteo_texto: $('#ajuste-sorteo').value.trim(),
      rifa_premio: $('#ajuste-rifa-premio').value.trim(),
      precio_numero: $('#ajuste-precio').value.trim(),
      whatsapp: $('#ajuste-whatsapp').value.trim(),
      datos_pago: $('#ajuste-datos-pago').value.trim(),
    };
    if (!body.negocio_nombre || !body.sorteo_texto) {
      avisar('El nombre de la marca y el nombre del sorteo no pueden quedar vacíos.', true, '#error-ajustes', false);
      return;
    }
    if (body.precio_numero !== '' && (!Number.isFinite(Number(body.precio_numero)) || Number(body.precio_numero) < 0)) {
      avisar('El precio del número debe ser un número mayor o igual a 0, o quedar vacío.', true, '#error-ajustes', false);
      return;
    }
    const btn = $('#btn-guardar-ajustes');
    btn.disabled = true;
    try {
      const data = await api('/api/admin/config', { method: 'PUT', body });
      if (lastOverview) lastOverview.config = data.config;
      rellenarAjustes(data.config);
      await cargarOverview();
      avisar('Ajustes guardados.');
    } catch (err) {
      manejarError(err, '#error-ajustes');
    } finally {
      btn.disabled = false;
    }
  }

  /* ---------------------------------------------------------------- */
  /* Código QR                                                        */
  /* ---------------------------------------------------------------- */

  function renderQR() {
    const url = window.location.origin + '/';
    $('#qr-url').textContent = url;
    $('#enlace-rifa').href = url;
    const cont = $('#qr-contenedor');
    try {
      let qr = null;
      for (let tipo = 0; tipo <= 10 && !qr; tipo++) {
        try {
          const intento = window.qrcode(tipo, 'M');
          intento.addData(url);
          intento.make();
          qr = intento;
        } catch {
          qr = null;
        }
      }
      if (!qr) throw new Error('sin qr');
      cont.innerHTML = qr.createSvgTag({ cellSize: 8, margin: 4, scalable: true });
    } catch {
      cont.innerHTML =
        '<p class="ayuda" style="margin:0;">No se pudo dibujar el QR. Abre este enlace: <strong>' +
        esc(url) +
        '</strong></p>';
    }
  }

  /* ---------------------------------------------------------------- */
  /* Navegación y eventos                                             */
  /* ---------------------------------------------------------------- */

  async function activarTab(nombre) {
    currentTab = nombre;
    document.querySelectorAll('.admin-tab').forEach((tab) => {
      const activo = tab.dataset.tab === nombre;
      tab.classList.toggle('activo', activo);
      tab.setAttribute('aria-selected', activo ? 'true' : 'false');
    });
    document.querySelectorAll('.admin-panel').forEach((panel) => {
      panel.classList.toggle('activo', panel.id === 'panel-' + nombre);
    });
    ocultarAviso('#aviso-global');
    try {
      if (nombre === 'resumen') await cargarOverview();
      if (nombre === 'numeros') {
        await cargarOverview();
        await cargarNumeros();
      }
      if (nombre === 'premios') await cargarOverview();
      if (nombre === 'compradores') await cargarCompradores();
      if (nombre === 'ajustes') await cargarOverview();
      if (nombre === 'qr') renderQR();
    } catch (err) {
      manejarError(err, '#aviso-global');
    }
  }

  function enlazar() {
    $('#form-login').addEventListener('submit', iniciarSesion);
    $('#btn-logout').addEventListener('click', cerrarSesion);
    $('#btn-actualizar').addEventListener('click', () => activarTab(currentTab));

    document.querySelectorAll('.admin-tab').forEach((tab) => {
      tab.addEventListener('click', () => activarTab(tab.dataset.tab));
    });

    // Resumen: confirmar/rechazar pagos
    $('#lista-pendientes').addEventListener('click', (ev) => {
      const btn = ev.target.closest('button[data-accion]');
      if (!btn) return;
      accionPago(btn.dataset.accion, Number(btn.dataset.numero));
    });

    // Premios
    $('#lista-premios-admin').addEventListener('click', (ev) => {
      const btn = ev.target.closest('button[data-accion]');
      if (!btn) return;
      const card = btn.closest('.premio-item');
      if (!card || !lastOverview) return;
      const id = Number(card.dataset.id);
      const premio = lastOverview.premios.find((p) => p.id === id);
      if (!premio) return;
      if (btn.dataset.accion === 'guardar') guardarPremio(card, premio);
      else if (btn.dataset.accion === 'eliminar') eliminarPremio(premio);
    });
    $('#form-nuevo-premio').addEventListener('submit', agregarPremio);

    // Números
    $('#btn-buscar-numeros').addEventListener('click', cargarNumeros);
    $('#buscar-numeros').addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        cargarNumeros();
      }
    });
    $('#filtro-estado').addEventListener('change', cargarNumeros);
    document.querySelectorAll('.vista-btn').forEach((btn) => {
      btn.addEventListener('click', () => activarVistaNumeros(btn.dataset.vista));
    });
    $('#tabla-numeros').addEventListener('click', (ev) => {
      const btn = ev.target.closest('button[data-accion]');
      if (!btn) return;
      const numero = Number(btn.dataset.numero);
      if (btn.dataset.accion === 'tile') {
        mostrarDetalleMosaico(numero);
        return;
      }
      if (btn.dataset.accion === 'cerrar-detalle') {
        cerrarDetalleMosaico();
        return;
      }
      if (btn.dataset.accion === 'manual-preset') {
        cerrarDetalleMosaico();
        $('#manual-numero').value = String(numero);
        $('#manual-nombre').focus();
        $('#form-manual').scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      accionPago(btn.dataset.accion, numero);
    });
    $('#form-manual').addEventListener('submit', enviarManual);
    $('#btn-importar').addEventListener('click', importarLista);
    $('#btn-sorteo').addEventListener('click', hacerSorteo);

    // Compradores
    $('#btn-buscar-compradores').addEventListener('click', cargarCompradores);
    $('#buscar-compradores').addEventListener('input', () => {
      clearTimeout(buscarTimer);
      buscarTimer = setTimeout(cargarCompradores, 350);
    });
    $('#buscar-compradores').addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        clearTimeout(buscarTimer);
        cargarCompradores();
      }
    });
    $('#tabla-compradores').addEventListener('click', (ev) => {
      const btn = ev.target.closest('button[data-accion="guardar-comprador"]');
      if (btn) guardarComprador(btn);
    });
    $('#btn-exportar').addEventListener('click', exportarCSV);

    // Ajustes y QR
    $('#form-ajustes').addEventListener('submit', guardarAjustes);
    $('#btn-imprimir-qr').addEventListener('click', () => window.print());
  }

  async function iniciar() {
    document.querySelectorAll('.vista-btn').forEach((btn) => {
      const activo = btn.dataset.vista === vistaNumeros;
      btn.classList.toggle('activo', activo);
      btn.setAttribute('aria-pressed', activo ? 'true' : 'false');
    });
    enlazar();
    try {
      const sesion = await api('/api/admin/session');
      if (sesion.admin) {
        await mostrarPanel();
      } else {
        mostrarLogin();
      }
    } catch (err) {
      mostrarLogin();
      avisar(err.message, true, '#error-login', false);
    }

    // Actualiza los contadores de tiempo restante de los apartados.
    setInterval(() => {
      document.querySelectorAll('.restante-apartado').forEach((el) => {
        const texto = tiempoRestante(el.dataset.expira);
        if (el.textContent !== texto) el.textContent = texto;
      });
    }, 1000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', iniciar);
  } else {
    iniciar();
  }
})();
