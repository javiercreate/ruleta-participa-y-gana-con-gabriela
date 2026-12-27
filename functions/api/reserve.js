import {
  ApiError,
  ensureSchema,
  getConfig,
  APARTADO_MINUTOS,
  parseNumeroRifa,
  limpiarNombre,
  normalizarTelefono,
  liberarVencidos,
  crearSesionParticipante,
  estadoParticipante,
  json,
  methodNotAllowed,
  toErrorResponse,
} from '../../lib/core.js';

// Aparta un número libre durante 30 minutos. La validación de que nadie más
// lo tomó se hace en el servidor con un UPDATE condicional atómico.
export async function onRequest(context) {
  const { request, env } = context;
  if (request.method !== 'POST') return methodNotAllowed(['POST']);
  try {
    await ensureSchema(env);
    await getConfig(env); // valida configuración y secreto de sesiones

    let body;
    try {
      body = await request.json();
    } catch {
      throw new ApiError(400, 'datos_invalidos', 'Envía el número, tu nombre y tu teléfono.');
    }

    const numero = parseNumeroRifa(body?.numero);
    if (!numero) {
      throw new ApiError(400, 'numero_invalido', 'Elige un número entre 1 y 1000.');
    }
    const nombre = limpiarNombre(body?.nombre);
    if (!nombre) {
      throw new ApiError(400, 'nombre_invalido', 'Escribe tu nombre (entre 2 y 60 letras).');
    }
    const telefono = normalizarTelefono(body?.telefono);
    if (!telefono) {
      throw new ApiError(400, 'telefono_invalido', 'Escribe un teléfono válido (solo números, al menos 10 dígitos).');
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const expiraIso = new Date(now.getTime() + APARTADO_MINUTOS * 60 * 1000).toISOString();

    await liberarVencidos(env, nowIso);

    const actual = await env.DB.prepare('SELECT numero, estado FROM numbers WHERE numero = ?')
      .bind(numero)
      .first();
    if (!actual) {
      throw new ApiError(404, 'numero_no_existe', 'Ese número no existe en la rifa.');
    }
    if (actual.estado === 'vendido') {
      throw new ApiError(409, 'numero_vendido', 'Ese número ya está vendido. Elige otro.');
    }
    if (actual.estado === 'apartado') {
      throw new ApiError(409, 'numero_apartado', 'Ese número está apartado por otra persona. Elige otro.');
    }

    // Crea o actualiza al comprador por teléfono.
    const existente = await env.DB.prepare('SELECT * FROM participants WHERE telefono = ?')
      .bind(telefono)
      .first();
    let participanteId;
    if (existente) {
      await env.DB.prepare('UPDATE participants SET nombre = ?, ultima_visita = ? WHERE id = ?')
        .bind(nombre, nowIso, existente.id)
        .run();
      participanteId = existente.id;
    } else {
      const res = await env.DB.prepare(
        `INSERT INTO participants (telefono, nombre, creado_en, ultima_visita)
         VALUES (?, ?, ?, ?)`
      )
        .bind(telefono, nombre, nowIso, nowIso)
        .run();
      participanteId = res.meta?.last_row_id;
    }

    // Reserva atómica: solo toma el número si sigue libre.
    const claim = await env.DB.prepare(
      `UPDATE numbers
       SET estado = 'apartado', participant_id = ?, nombre = ?, telefono = ?,
           apartado_en = ?, expira_en = ?, vendido_en = NULL, origen = 'app'
       WHERE numero = ? AND estado = 'libre'`
    )
      .bind(participanteId, nombre, telefono, nowIso, expiraIso, numero)
      .run();

    if ((claim.meta?.changes || 0) !== 1) {
      const ahora = await env.DB.prepare('SELECT estado FROM numbers WHERE numero = ?')
        .bind(numero)
        .first();
      if (ahora?.estado === 'vendido') {
        throw new ApiError(409, 'numero_vendido', 'Ese número ya está vendido. Elige otro.');
      }
      throw new ApiError(409, 'numero_apartado', 'Otra persona acaba de apartar ese número. Elige otro.');
    }

    const participante = await env.DB.prepare('SELECT * FROM participants WHERE id = ?')
      .bind(participanteId)
      .first();
    const estado = await estadoParticipante(env, participante, nowIso);
    const cookie = await crearSesionParticipante(request, env, participanteId);

    return json(
      { ok: true, numero, expira_en: expiraIso, ...estado },
      200,
      { 'set-cookie': cookie }
    );
  } catch (err) {
    return toErrorResponse(err);
  }
}
