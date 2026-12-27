import {
  ApiError,
  adminGuard,
  json,
  liberarVencidos,
  parseNumeroRifa,
  limpiarNombre,
  normalizarTelefono,
  TOTAL_NUMEROS,
  toErrorResponse,
  methodNotAllowed,
} from '../../../lib/core.js';

async function upsertParticipante(env, telefono, nombre, nowIso) {
  const existente = await env.DB.prepare('SELECT * FROM participants WHERE telefono = ?')
    .bind(telefono)
    .first();
  if (existente) {
    await env.DB.prepare('UPDATE participants SET nombre = ?, ultima_visita = ? WHERE id = ?')
      .bind(nombre, nowIso, existente.id)
      .run();
    return existente.id;
  }
  const res = await env.DB.prepare(
    `INSERT INTO participants (telefono, nombre, creado_en, ultima_visita)
     VALUES (?, ?, ?, ?)`
  )
    .bind(telefono, nombre, nowIso, nowIso)
    .run();
  return res.meta?.last_row_id;
}

async function venderManual(env, numero, nombre, telefono, nowIso) {
  const actual = await env.DB.prepare('SELECT estado FROM numbers WHERE numero = ?')
    .bind(numero)
    .first();
  if (!actual) return { ok: false, motivo: 'Ese número no existe.' };
  if (actual.estado === 'vendido') return { ok: false, motivo: 'Ese número ya está vendido.' };
  if (actual.estado === 'apartado') {
    return { ok: false, motivo: 'Ese número está apartado. Rechaza el apartado antes de marcarlo vendido.' };
  }
  const participanteId = await upsertParticipante(env, telefono, nombre, nowIso);
  const res = await env.DB.prepare(
    `UPDATE numbers
     SET estado = 'vendido', participant_id = ?, nombre = ?, telefono = ?,
         apartado_en = NULL, expira_en = NULL, vendido_en = ?, origen = 'manual'
     WHERE numero = ? AND estado = 'libre'`
  )
    .bind(participanteId, nombre, telefono, nowIso, numero)
    .run();
  if ((res.meta?.changes || 0) !== 1) {
    return { ok: false, motivo: 'Otro proceso tomó ese número. Intenta de nuevo.' };
  }
  return { ok: true };
}

function parseLineaImportacion(linea) {
  const partes = linea.split(/[,;\t]+/).map((s) => s.trim());
  if (partes.length < 3) return { error: 'Formato: numero, nombre, telefono' };
  const numero = parseNumeroRifa(partes[0].replace(/^#/, ''));
  if (!numero) return { error: 'Número inválido (debe estar entre 1 y 1000).' };
  const nombre = limpiarNombre(partes[1]);
  if (!nombre) return { error: 'Nombre inválido (entre 2 y 60 letras).' };
  const telefono = normalizarTelefono(partes[2]);
  if (!telefono) return { error: 'Teléfono inválido (10 a 15 dígitos).' };
  return { numero, nombre, telefono };
}

export async function onRequest(context) {
  const { request, env } = context;
  try {
    await adminGuard(request, env);

    if (request.method === 'GET') {
      const url = new URL(request.url);
      const estado = String(url.searchParams.get('estado') || '').trim();
      const q = String(url.searchParams.get('q') || '').trim().slice(0, 60);
      const limitParam = Number(url.searchParams.get('limit'));
      const limit = Number.isInteger(limitParam) && limitParam > 0 ? Math.min(limitParam, 1000) : 1000;
      const estadoFiltro = ['libre', 'apartado', 'vendido'].includes(estado) ? estado : '';
      const like = `%${q}%`;
      const nowIso = new Date().toISOString();
      await liberarVencidos(env, nowIso);

      const res = await env.DB.prepare(
        `SELECT numero, estado, participant_id, nombre, telefono, apartado_en, expira_en, vendido_en, origen
         FROM numbers
         WHERE (? = '' OR estado = ?)
           AND (? = '' OR CAST(numero AS TEXT) = ? OR nombre LIKE ? OR telefono LIKE ?)
         ORDER BY numero ASC
         LIMIT ?`
      )
        .bind(estadoFiltro, estadoFiltro, q, q, like, like, limit)
        .all();

      const numeros = (res.results || []).map((r) => ({
        ...r,
        restante_ms:
          r.estado === 'apartado' && r.expira_en
            ? Math.max(0, Date.parse(r.expira_en) - Date.parse(nowIso))
            : 0,
      }));
      return json({ ok: true, numeros, total: numeros.length });
    }

    if (request.method !== 'POST') return methodNotAllowed(['GET', 'POST']);

    let body;
    try {
      body = await request.json();
    } catch {
      throw new ApiError(400, 'datos_invalidos', 'Datos inválidos.');
    }
    const accion = String(body?.accion || '');
    const nowIso = new Date().toISOString();
    await liberarVencidos(env, nowIso);

    if (accion === 'confirmar') {
      const numero = parseNumeroRifa(body?.numero);
      if (!numero) throw new ApiError(400, 'numero_invalido', 'Número inválido.');
      const actual = await env.DB.prepare('SELECT * FROM numbers WHERE numero = ?')
        .bind(numero)
        .first();
      if (!actual) throw new ApiError(404, 'no_encontrado', 'Ese número no existe.');
      if (actual.estado === 'vendido') {
        throw new ApiError(409, 'ya_vendido', 'Ese número ya está vendido.');
      }
      if (actual.estado !== 'apartado') {
        throw new ApiError(
          409,
          'sin_apartado',
          'El apartado ya venció y el número se liberó. Si recibiste el pago, márcalo como vendido con los datos del comprador.'
        );
      }
      const res = await env.DB.prepare(
        `UPDATE numbers SET estado = 'vendido', vendido_en = ?
         WHERE numero = ? AND estado = 'apartado'`
      )
        .bind(nowIso, numero)
        .run();
      if ((res.meta?.changes || 0) !== 1) {
        throw new ApiError(409, 'sin_apartado', 'El apartado cambió. Actualiza la pantalla e intenta de nuevo.');
      }

      let participanteId = actual.participant_id;
      if (!participanteId && actual.telefono) {
        const p = await env.DB.prepare('SELECT id FROM participants WHERE telefono = ?')
          .bind(actual.telefono)
          .first();
        participanteId = p?.id || null;
      }
      if (participanteId) {
        // 1 giro por cada número confirmado.
        await env.DB.prepare(
          'UPDATE participants SET giros_disponibles = giros_disponibles + 1, ultima_visita = ? WHERE id = ?'
        )
          .bind(nowIso, participanteId)
          .run();
      }
      return json({ ok: true, numero, estado: 'vendido' });
    }

    if (accion === 'rechazar') {
      const numero = parseNumeroRifa(body?.numero);
      if (!numero) throw new ApiError(400, 'numero_invalido', 'Número inválido.');
      const actual = await env.DB.prepare('SELECT estado FROM numbers WHERE numero = ?')
        .bind(numero)
        .first();
      if (!actual) throw new ApiError(404, 'no_encontrado', 'Ese número no existe.');
      if (actual.estado !== 'apartado') {
        throw new ApiError(409, 'sin_apartado', 'Ese número no está apartado.');
      }
      await env.DB.prepare(
        `UPDATE numbers
         SET estado = 'libre', participant_id = NULL, nombre = '', telefono = '',
             apartado_en = NULL, expira_en = NULL, vendido_en = NULL, origen = 'app'
         WHERE numero = ? AND estado = 'apartado'`
      )
        .bind(numero)
        .run();
      return json({ ok: true, numero, estado: 'libre' });
    }

    if (accion === 'manual') {
      const numero = parseNumeroRifa(body?.numero);
      if (!numero) throw new ApiError(400, 'numero_invalido', 'Elige un número entre 1 y 1000.');
      const nombre = limpiarNombre(body?.nombre);
      if (!nombre) throw new ApiError(400, 'nombre_invalido', 'Escribe el nombre (entre 2 y 60 letras).');
      const telefono = normalizarTelefono(body?.telefono);
      if (!telefono) throw new ApiError(400, 'telefono_invalido', 'Escribe un teléfono válido (10 a 15 dígitos).');
      const r = await venderManual(env, numero, nombre, telefono, nowIso);
      if (!r.ok) throw new ApiError(409, 'no_se_pudo', r.motivo);
      return json({ ok: true, numero, estado: 'vendido' });
    }

    if (accion === 'importar') {
      const texto = String(body?.texto ?? '').replace(/^\uFEFF/, '');
      if (texto.length > 250000) {
        throw new ApiError(400, 'texto_largo', 'La lista es demasiado grande.');
      }
      const lineas = texto.split(/\r?\n/).map((l) => l.trim());
      let importados = 0;
      let omitidos = 0;
      const errores = [];
      let procesadas = 0;

      for (let i = 0; i < lineas.length; i++) {
        const linea = lineas[i];
        if (!linea) continue;
        if (procesadas === 0 && /^n[uú]mero\b/i.test(linea)) continue;
        procesadas += 1;
        if (procesadas > TOTAL_NUMEROS + 50) {
          errores.push({ linea: i + 1, texto: linea.slice(0, 80), motivo: 'Se alcanzó el máximo de líneas.' });
          break;
        }
        const parsed = parseLineaImportacion(linea);
        if (parsed.error) {
          errores.push({ linea: i + 1, texto: linea.slice(0, 80), motivo: parsed.error });
          continue;
        }
        const r = await venderManual(env, parsed.numero, parsed.nombre, parsed.telefono, nowIso);
        if (r.ok) importados += 1;
        else {
          omitidos += 1;
          errores.push({ linea: i + 1, texto: linea.slice(0, 80), motivo: r.motivo });
        }
      }
      return json({ ok: true, importados, omitidos, errores: errores.slice(0, 100), total_errores: errores.length });
    }

    throw new ApiError(400, 'accion_invalida', 'Acción no válida.');
  } catch (err) {
    return toErrorResponse(err);
  }
}
