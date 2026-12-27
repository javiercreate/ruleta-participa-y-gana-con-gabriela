// Núcleo compartido por las Functions de Gana con Gabriela.
// Reglas de la rifa, sesiones firmadas, acceso a D1 y algoritmo de premios.

const encoder = new TextEncoder();

export const TZ = 'America/Caracas';

export const TOTAL_NUMEROS = 1000;
export const APARTADO_MINUTOS = 30;
// Regla fija: como máximo 2 números gratis en cualquier ventana de 100 giros.
export const NUMERO_GRATIS_MAX_POR_100 = 2;
// Si alguien ya ganó un premio bueno, su probabilidad de premios buenos baja
// temporalmente durante estos días.
export const PREMIO_BUENO_DIAS_PENALIZACION = 7;
export const PREMIO_BUENO_FACTOR = 0.5;
// Si alguien jugó y no ganó nada, su probabilidad de los premios de consolación
// sube un poco por cada giro seguido sin ganar.
export const SUERTE_INCREMENTO = 0.15;
export const SUERTE_MAX_GIROS = 3;

export const PARTICIPANT_COOKIE = 'gabriela_sesion';
export const ADMIN_COOKIE = 'gabriela_admin';
const PARTICIPANT_SESION_DIAS = 180;
const ADMIN_SESION_HORAS = 12;

export const CONFIG_DEFAULTS = {
  negocio_nombre: 'Gana con Gabriela',
  sorteo_texto: 'sorteo final de la rifa',
  // Estos cuatro datos NO se inventan: quedan vacíos y se editan en el panel.
  rifa_premio: '',
  precio_numero: '',
  datos_pago: '',
  whatsapp: '',
};

// Premios iniciales sugeridos. Pesos, topes y nombres son editables en el panel.
export const PREMIOS_INICIALES = [
  { id: 1, nombre: 'Un número gratis en la rifa', tipo: 'numero_gratis', peso: 1.5, tope_diario: null, orden: 1 },
  { id: 2, nombre: 'Un número extra si compra otro', tipo: 'numero_extra', peso: 8, tope_diario: null, orden: 2 },
  { id: 3, nombre: 'Descuento en el próximo número', tipo: 'descuento_numero', peso: 12, tope_diario: null, orden: 3 },
  { id: 4, nombre: 'Un producto de ropa', tipo: 'producto_ropa', peso: 2, tope_diario: 2, orden: 4 },
  { id: 5, nombre: 'Un producto de cuidado o maquillaje', tipo: 'producto_cuidado', peso: 2, tope_diario: 2, orden: 5 },
  { id: 6, nombre: 'Descuento en línea blanca o crédito del hogar', tipo: 'credito_hogar', peso: 2, tope_diario: 2, orden: 6 },
  { id: 7, nombre: 'Gira otra vez', tipo: 'ronda', peso: 18, tope_diario: null, orden: 7 },
  { id: 8, nombre: 'Sigue participando', tipo: 'nada', peso: 55, tope_diario: null, orden: 8 },
];

export const TIPOS_PREMIO = [
  'numero_gratis',
  'numero_extra',
  'descuento_numero',
  'producto_ropa',
  'producto_cuidado',
  'credito_hogar',
  'ronda',
  'nada',
];

export const TIPOS_PREMIO_ETIQUETA = {
  numero_gratis: 'Número gratis en la rifa',
  numero_extra: 'Número extra si compra otro',
  descuento_numero: 'Descuento en el próximo número',
  producto_ropa: 'Producto de ropa',
  producto_cuidado: 'Producto de cuidado o maquillaje',
  credito_hogar: 'Descuento en línea blanca o crédito del hogar',
  ronda: 'Gira otra vez (giro extra)',
  nada: 'Sigue participando',
};

// Premios considerados "buenos" para la penalización temporal por persona.
const PREMIOS_BUENOS = ['numero_gratis', 'producto_ropa', 'producto_cuidado', 'credito_hogar'];
// Premios de consolación que suben un poco cuando la persona no ha ganado nada.
const PREMIOS_SUERTE = ['numero_extra', 'descuento_numero'];

export class ApiError extends Error {
  constructor(status, code, mensaje) {
    super(mensaje);
    this.status = status;
    this.code = code;
  }
}

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...headers,
    },
  });
}

export function toErrorResponse(err) {
  if (err instanceof ApiError) {
    return json({ error: err.code, mensaje: err.message }, err.status);
  }
  console.error('Error interno:', err && err.stack ? err.stack : err);
  return json({ error: 'error_interno', mensaje: 'Ocurrió un error. Intenta de nuevo.' }, 500);
}

export function methodNotAllowed(allowed) {
  return json(
    { error: 'metodo_no_permitido', mensaje: 'Método no permitido.' },
    405,
    { allow: allowed.join(', ') }
  );
}

// ---------------------------------------------------------------------------
// Fechas y validaciones
// ---------------------------------------------------------------------------

export function dayKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function normalizarTelefono(raw) {
  let d = String(raw ?? '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('58')) d = '0' + d.slice(2);
  if (d.length < 10 || d.length > 15) return null;
  return d;
}

// Normaliza el WhatsApp del negocio para wa.me (código de país sin signos).
export function normalizarWhatsapp(raw) {
  let d = String(raw ?? '').replace(/\D/g, '');
  if (!d) return null;
  if (d.length === 11 && d.startsWith('0')) d = '58' + d.slice(1);
  if (d.length === 12 && d.startsWith('58')) d = d;
  if (d.length < 10 || d.length > 15) return null;
  return d;
}

export function limpiarNombre(raw) {
  const s = String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (s.length < 2 || s.length > 60) return null;
  return s;
}

export function limpiarTexto(raw, max) {
  return String(raw ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
    .replace(/\r\n/g, '\n')
    .trim()
    .slice(0, max);
}

export function parseNumeroRifa(raw) {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > TOTAL_NUMEROS) return null;
  return n;
}

export function parsePrecio(raw) {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  if (s === '') return null;
  const n = Number(s.replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n > 100000000) return null;
  return Math.round(n * 100) / 100;
}

// ---------------------------------------------------------------------------
// Cookies y sesiones firmadas (HMAC-SHA256)
// ---------------------------------------------------------------------------

export function getCookie(request, name) {
  const header = request.headers.get('Cookie') || '';
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function makeCookie(request, name, value, maxAgeSeconds) {
  const https = new URL(request.url).protocol === 'https:';
  const bits = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (https) bits.push('Secure');
  return bits.join('; ');
}

export function clearCookie(request, name) {
  return makeCookie(request, name, '', 0);
}

function requireSecret(env) {
  const secret = env.SESSION_SECRET || env.ADMIN_PASSWORD;
  if (!secret) {
    throw new ApiError(
      503,
      'no_configurado',
      'Falta configurar la clave de administrador (ADMIN_PASSWORD) en el servidor.'
    );
  }
  return secret;
}

async function sessionKey(env) {
  const secret = requireSecret(env);
  return crypto.subtle.importKey(
    'raw',
    encoder.encode('gana-con-gabriela-sesiones-v1|' + secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

function b64urlFromBytes(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlToBytes(str) {
  const pad = '='.repeat((4 - (str.length % 4)) % 4);
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function b64urlEncode(str) {
  return b64urlFromBytes(encoder.encode(str));
}

function b64urlDecode(str) {
  return new TextDecoder().decode(b64urlToBytes(str));
}

export async function createToken(env, payload) {
  const key = await sessionKey(env);
  const data = b64urlEncode(JSON.stringify(payload));
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(data));
  return `${data}.${b64urlFromBytes(new Uint8Array(sig))}`;
}

export async function verifyToken(env, token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  try {
    const [data, sig] = token.split('.');
    if (!data || !sig) return null;
    const key = await sessionKey(env);
    const ok = await crypto.subtle.verify(
      'HMAC',
      key,
      b64urlToBytes(sig),
      encoder.encode(data)
    );
    if (!ok) return null;
    const payload = JSON.parse(b64urlDecode(data));
    if (!payload || typeof payload.exp !== 'number' || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

function sha256(text) {
  return crypto.subtle.digest('SHA-256', encoder.encode(text));
}

function bytesEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function checkAdminPassword(env, password) {
  if (!env.ADMIN_PASSWORD) {
    throw new ApiError(
      503,
      'admin_no_configurado',
      'Falta configurar la clave de administrador (ADMIN_PASSWORD) en el servidor.'
    );
  }
  const a = new Uint8Array(await sha256('gabriela-admin|' + String(password ?? '')));
  const b = new Uint8Array(await sha256('gabriela-admin|' + env.ADMIN_PASSWORD));
  return bytesEqual(a, b);
}

export async function participanteSesionIniciada(request, env, cookieValue) {
  const token = cookieValue ?? getCookie(request, PARTICIPANT_COOKIE);
  const payload = await verifyToken(env, token);
  if (!payload || !payload.pid) return null;
  return payload;
}

export async function crearSesionParticipante(request, env, participanteId) {
  const token = await createToken(env, {
    pid: participanteId,
    exp: Date.now() + PARTICIPANT_SESION_DIAS * 24 * 60 * 60 * 1000,
  });
  return makeCookie(request, PARTICIPANT_COOKIE, token, PARTICIPANT_SESION_DIAS * 24 * 60 * 60);
}

export async function crearSesionAdmin(request, env) {
  const token = await createToken(env, {
    rol: 'admin',
    exp: Date.now() + ADMIN_SESION_HORAS * 60 * 60 * 1000,
  });
  return makeCookie(request, ADMIN_COOKIE, token, ADMIN_SESION_HORAS * 60 * 60);
}

export async function esAdmin(request, env) {
  const payload = await verifyToken(env, getCookie(request, ADMIN_COOKIE));
  return !!(payload && payload.rol === 'admin');
}

// ---------------------------------------------------------------------------
// Base de datos: esquema y carga inicial
// ---------------------------------------------------------------------------

let schemaReady = null;

async function crearEsquema(db) {
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS prizes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL,
      tipo TEXT NOT NULL CHECK (tipo IN (
        'numero_gratis','numero_extra','descuento_numero',
        'producto_ropa','producto_cuidado','credito_hogar',
        'ronda','nada'
      )),
      peso REAL NOT NULL DEFAULT 0,
      tope_diario INTEGER,
      activo INTEGER NOT NULL DEFAULT 1,
      orden INTEGER NOT NULL DEFAULT 0,
      actualizado_en TEXT NOT NULL DEFAULT ''
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS participants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      telefono TEXT NOT NULL UNIQUE,
      nombre TEXT NOT NULL,
      creado_en TEXT NOT NULL,
      ultima_visita TEXT NOT NULL,
      giros_disponibles INTEGER NOT NULL DEFAULT 0,
      giros_totales INTEGER NOT NULL DEFAULT 0,
      premios_ganados INTEGER NOT NULL DEFAULT 0,
      premio_bueno_en TEXT
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS numbers (
      numero INTEGER PRIMARY KEY,
      estado TEXT NOT NULL DEFAULT 'libre' CHECK (estado IN ('libre','apartado','vendido')),
      participant_id INTEGER,
      nombre TEXT NOT NULL DEFAULT '',
      telefono TEXT NOT NULL DEFAULT '',
      apartado_en TEXT,
      expira_en TEXT,
      vendido_en TEXT,
      origen TEXT NOT NULL DEFAULT 'app'
    )`),
    db.prepare(`CREATE TABLE IF NOT EXISTS spins (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      participant_id INTEGER NOT NULL,
      dia TEXT NOT NULL,
      prize_id INTEGER,
      prize_nombre TEXT NOT NULL,
      prize_tipo TEXT NOT NULL,
      otorgado INTEGER NOT NULL DEFAULT 1,
      creado_en TEXT NOT NULL
    )`),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_spins_dia ON spins (dia)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_spins_participant ON spins (participant_id)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_numbers_estado ON numbers (estado)'),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_numbers_participant ON numbers (participant_id)'),
  ]);

  const now = new Date().toISOString();
  const seed = [];
  for (const [key, value] of Object.entries(CONFIG_DEFAULTS)) {
    seed.push(
      db.prepare('INSERT OR IGNORE INTO config (key, value) VALUES (?, ?)').bind(key, value)
    );
  }
  for (const p of PREMIOS_INICIALES) {
    seed.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO prizes (id, nombre, tipo, peso, tope_diario, activo, orden, actualizado_en)
           VALUES (?, ?, ?, ?, ?, 1, ?, ?)`
        )
        .bind(p.id, p.nombre, p.tipo, p.peso, p.tope_diario, p.orden, now)
    );
  }
  // Siembra los 1000 números de la rifa sin borrar los que ya existan.
  seed.push(
    db.prepare(
      `WITH RECURSIVE nums(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM nums WHERE n < ${TOTAL_NUMEROS})
       INSERT OR IGNORE INTO numbers (numero) SELECT n FROM nums`
    )
  );
  seed.push(db.prepare("INSERT OR IGNORE INTO config (key, value) VALUES ('seeded', '1')"));
  await db.batch(seed);
}

export async function ensureSchema(env) {
  if (!env.DB) {
    throw new ApiError(500, 'db_no_configurada', 'La base de datos no está configurada.');
  }
  if (!schemaReady) {
    schemaReady = crearEsquema(env.DB).catch((err) => {
      schemaReady = null;
      throw err;
    });
  }
  await schemaReady;
}

export async function getConfig(env) {
  const res = await env.DB.prepare('SELECT key, value FROM config').all();
  const map = { ...CONFIG_DEFAULTS };
  for (const row of res.results || []) map[row.key] = row.value;

  const precio = parsePrecio(map.precio_numero);
  const whatsapp = normalizarWhatsapp(map.whatsapp);
  return {
    negocio_nombre: String(map.negocio_nombre || CONFIG_DEFAULTS.negocio_nombre).slice(0, 80),
    sorteo_texto: String(map.sorteo_texto || CONFIG_DEFAULTS.sorteo_texto).slice(0, 80),
    rifa_premio: limpiarTexto(map.rifa_premio, 160),
    precio_numero: precio,
    datos_pago: limpiarTexto(map.datos_pago, 1200),
    whatsapp: whatsapp || '',
    apartado_minutos: APARTADO_MINUTOS,
  };
}

export function configPublica(config) {
  return {
    negocio_nombre: config.negocio_nombre,
    sorteo_texto: config.sorteo_texto,
    rifa_premio: config.rifa_premio,
    precio_numero: config.precio_numero,
    datos_pago: config.datos_pago,
    whatsapp: config.whatsapp,
    whatsapp_url: config.whatsapp ? `https://wa.me/${config.whatsapp}` : null,
    apartado_minutos: config.apartado_minutos,
  };
}

// Lista de premios activos en el orden de la ruleta.
// Siempre incluye un premio "nada" para que la rueda y el algoritmo tengan
// dónde caer cuando un premio está bloqueado.
export async function getPremiosRuleta(env) {
  const res = await env.DB.prepare(
    'SELECT id, nombre, tipo, peso, tope_diario, activo, orden FROM prizes WHERE activo = 1 ORDER BY orden ASC, id ASC'
  ).all();
  const premios = (res.results || []).map((p) => ({ ...p, id: p.id ?? null }));
  if (!premios.some((p) => p.tipo === 'nada')) {
    premios.push({
      id: null,
      nombre: 'Sigue participando',
      tipo: 'nada',
      peso: 0,
      tope_diario: null,
      activo: 1,
      orden: 9999,
    });
  }
  return premios;
}

export function premiosPublicos(premios) {
  return premios.map((p) => ({ id: p.id, nombre: p.nombre, tipo: p.tipo }));
}

// Libera los números apartados cuyo tiempo de 30 minutos ya venció.
export async function liberarVencidos(env, nowIso = new Date().toISOString()) {
  const res = await env.DB.prepare(
    `UPDATE numbers
     SET estado = 'libre', participant_id = NULL, nombre = '', telefono = '',
         apartado_en = NULL, expira_en = NULL, origen = 'app'
     WHERE estado = 'apartado' AND expira_en IS NOT NULL AND expira_en <= ?`
  )
    .bind(nowIso)
    .run();
  return res.meta?.changes || 0;
}

export async function conteoNumeros(env) {
  const res = await env.DB.prepare(
    'SELECT estado, COUNT(*) AS n FROM numbers GROUP BY estado'
  ).all();
  const conteo = { libres: 0, apartados: 0, vendidos: 0, total: TOTAL_NUMEROS };
  for (const row of res.results || []) {
    const n = Number(row.n) || 0;
    if (row.estado === 'libre') conteo.libres = n;
    else if (row.estado === 'apartado') conteo.apartados = n;
    else if (row.estado === 'vendido') conteo.vendidos = n;
  }
  return conteo;
}

// Cadena compacta de 1000 caracteres: 0 libre, 1 apartado, 2 vendido.
export async function estadosNumeros(env) {
  const res = await env.DB.prepare('SELECT numero, estado FROM numbers ORDER BY numero ASC').all();
  const map = { libre: '0', apartado: '1', vendido: '2' };
  const arr = new Array(TOTAL_NUMEROS).fill('0');
  for (const row of res.results || []) {
    if (row.numero >= 1 && row.numero <= TOTAL_NUMEROS) {
      arr[row.numero - 1] = map[row.estado] || '0';
    }
  }
  return arr.join('');
}

export async function misNumeros(env, participanteId, nowIso) {
  const res = await env.DB.prepare(
    `SELECT numero, estado, apartado_en, expira_en, vendido_en, origen
     FROM numbers
     WHERE participant_id = ? AND estado != 'libre'
     ORDER BY numero ASC`
  )
    .bind(participanteId)
    .all();
  return (res.results || []).map((r) => ({
    numero: r.numero,
    estado: r.estado,
    apartado_en: r.apartado_en,
    expira_en: r.expira_en,
    vendido_en: r.vendido_en,
    origen: r.origen,
    restante_ms:
      r.estado === 'apartado' && r.expira_en
        ? Math.max(0, Date.parse(r.expira_en) - Date.parse(nowIso))
        : 0,
  }));
}

export async function estadoParticipante(env, participante, nowIso = new Date().toISOString()) {
  const [config, premios, numeros] = await Promise.all([
    getConfig(env),
    getPremiosRuleta(env),
    misNumeros(env, participante.id, nowIso),
  ]);
  return {
    participante: {
      nombre: participante.nombre,
      telefono: participante.telefono,
      giros_disponibles: Math.max(0, Number(participante.giros_disponibles) || 0),
      giros_totales: Math.max(0, Number(participante.giros_totales) || 0),
      premios_ganados: Math.max(0, Number(participante.premios_ganados) || 0),
    },
    mis_numeros: numeros,
    config: configPublica(config),
    premios: premiosPublicos(premios),
  };
}

// Devuelve una posición entera uniforme en [0, n) usando criptografía.
function enteroAleatorio(n) {
  if (n <= 0) return 0;
  const max = Math.floor(0x100000000 / n) * n;
  const buf = new Uint32Array(1);
  let v;
  do {
    crypto.getRandomValues(buf);
    v = buf[0];
  } while (v >= max);
  return v % n;
}

// ---------------------------------------------------------------------------
// Algoritmo de premios
// ---------------------------------------------------------------------------

/**
 * Elige el premio del giro actual.
 * El giro ya fue descontado del saldo del participante.
 */
export async function elegirPremio(env, participante, config, day, nowIso) {
  const premios = await getPremiosRuleta(env);

  // Premios ganados hoy por cada premio (para topes diarios).
  const winsRes = await env.DB.prepare(
    'SELECT prize_id, COUNT(*) AS n FROM spins WHERE dia = ? AND otorgado = 1 GROUP BY prize_id'
  )
    .bind(day)
    .all();
  const winsPorPremio = new Map();
  for (const row of winsRes.results || []) winsPorPremio.set(row.prize_id, Number(row.n) || 0);

  // Regla fija: máximo 2 números gratis en las últimas 100 jugadas.
  const ultimasRes = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM (SELECT prize_tipo FROM spins WHERE otorgado = 1 ORDER BY id DESC LIMIT 100) WHERE prize_tipo = 'numero_gratis'"
  ).first();
  const numerosGratisUltimas100 = Number(ultimasRes?.n) || 0;

  // Historial por teléfono: giros seguidos sin ganar nada (más recientes primero).
  const histRes = await env.DB.prepare(
    'SELECT otorgado FROM spins WHERE participant_id = ? ORDER BY id DESC LIMIT 10'
  )
    .bind(participante.id)
    .all();
  let rachaSinGanar = 0;
  for (const row of histRes.results || []) {
    if ((Number(row.otorgado) || 0) > 0) break;
    rachaSinGanar += 1;
  }
  const factorSuerte = 1 + SUERTE_INCREMENTO * Math.min(rachaSinGanar, SUERTE_MAX_GIROS);

  // Si ya ganó un premio bueno hace poco, su probabilidad de premios buenos baja.
  const penalizadoBueno = !!(
    participante.premio_bueno_en &&
    Date.parse(nowIso) - Date.parse(participante.premio_bueno_en) <
      PREMIO_BUENO_DIAS_PENALIZACION * 24 * 60 * 60 * 1000
  );
  const factorBueno = penalizadoBueno ? PREMIO_BUENO_FACTOR : 1;

  // "Gira otra vez" solo se puede ganar una vez por persona y por día.
  const rondaHoyRes = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM spins WHERE participant_id = ? AND dia = ? AND prize_tipo = 'ronda' AND otorgado = 1"
  )
    .bind(participante.id, day)
    .first();
  const rondaHoy = Number(rondaHoyRes?.n) || 0;
  const rondaSirve = rondaHoy < 1;

  let redirigidoANada = 0;
  const efectivos = [];

  for (const p of premios) {
    let w = Math.max(0, Number(p.peso) || 0);
    if (p.tipo === 'nada') {
      efectivos.push({ premio: p, peso: w });
      continue;
    }

    const tope = p.tope_diario == null ? null : Number(p.tope_diario);
    const ganadosHoy = winsPorPremio.get(p.id) || 0;
    let bloqueado = tope !== null && tope > 0 && ganadosHoy >= tope;

    if (p.tipo === 'numero_gratis') {
      if (numerosGratisUltimas100 >= NUMERO_GRATIS_MAX_POR_100) bloqueado = true;
      if (!bloqueado) w *= factorBueno;
    } else if (PREMIOS_BUENOS.includes(p.tipo)) {
      if (!bloqueado) w *= factorBueno;
    } else if (p.tipo === 'ronda') {
      if (!rondaSirve) bloqueado = true;
    } else if (PREMIOS_SUERTE.includes(p.tipo)) {
      if (!bloqueado) w *= factorSuerte;
    }

    if (bloqueado) {
      // Su probabilidad pasa a "Sigue participando".
      redirigidoANada += w;
      w = 0;
    }
    efectivos.push({ premio: p, peso: w });
  }

  let total = 0;
  for (const e of efectivos) {
    if (e.premio.tipo === 'nada') e.peso += redirigidoANada;
    total += e.peso;
  }

  let indice = -1;
  if (total > 0) {
    const r = (enteroAleatorio(0x100000000) / 0x100000000) * total;
    let acumulado = 0;
    for (let i = 0; i < efectivos.length; i++) {
      acumulado += efectivos[i].peso;
      if (r < acumulado) {
        indice = i;
        break;
      }
    }
  }
  if (indice < 0) {
    indice = efectivos.findIndex((e) => e.premio.tipo === 'nada');
    if (indice < 0) {
      indice = efectivos.length - 1;
    }
  }

  return {
    premio: efectivos[indice].premio,
    indice,
    premios: premiosPublicos(efectivos.map((e) => e.premio)),
    debug: {
      numerosGratisUltimas100,
      rachaSinGanar,
      factorSuerte,
      factorBueno,
      rondaSirve,
    },
  };
}

// ---------------------------------------------------------------------------
// Guardas de administrador
// ---------------------------------------------------------------------------

export async function adminGuard(request, env) {
  await ensureSchema(env);
  requireSecret(env);
  if (!(await esAdmin(request, env))) {
    throw new ApiError(401, 'no_autorizado', 'Inicia sesión de administrador.');
  }
}
