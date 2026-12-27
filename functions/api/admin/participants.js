import {
  ApiError,
  adminGuard,
  json,
  limpiarNombre,
  normalizarTelefono,
  toErrorResponse,
  methodNotAllowed,
} from '../../../lib/core.js';

export async function onRequest(context) {
  const { request, env } = context;
  try {
    await adminGuard(request, env);

    if (request.method === 'GET') {
      const url = new URL(request.url);
      const q = String(url.searchParams.get('q') || '').trim().slice(0, 60);
      const limitParam = Number(url.searchParams.get('limit'));
      const limit = Number.isInteger(limitParam) && limitParam > 0 ? Math.min(limitParam, 2000) : 500;
      const like = `%${q}%`;

      const res = await env.DB.prepare(
        `SELECT p.id, p.nombre, p.telefono, p.creado_en, p.ultima_visita,
                p.giros_disponibles, p.giros_totales, p.premios_ganados
         FROM participants p
         WHERE (? = '' OR p.nombre LIKE ? OR p.telefono LIKE ?)
         ORDER BY p.creado_en DESC
         LIMIT ?`
      )
        .bind(q, like, like, limit)
        .all();

      const numerosRes = await env.DB.prepare(
        `SELECT participant_id, numero, estado, vendido_en, origen
         FROM numbers
         WHERE participant_id IS NOT NULL AND estado != 'libre'
         ORDER BY participant_id, numero ASC`
      ).all();
      const numerosPorParticipante = new Map();
      for (const row of numerosRes.results || []) {
        const lista = numerosPorParticipante.get(row.participant_id) || [];
        lista.push({
          numero: row.numero,
          estado: row.estado,
          vendido_en: row.vendido_en,
          origen: row.origen,
        });
        numerosPorParticipante.set(row.participant_id, lista);
      }

      const premiosRes = await env.DB.prepare(
        `SELECT participant_id, prize_nombre, prize_tipo, COUNT(*) AS veces
         FROM spins
         WHERE otorgado = 1 AND prize_tipo != 'nada'
         GROUP BY participant_id, prize_nombre, prize_tipo
         ORDER BY participant_id, prize_nombre`
      ).all();
      const premiosPorParticipante = new Map();
      for (const row of premiosRes.results || []) {
        const lista = premiosPorParticipante.get(row.participant_id) || [];
        lista.push({ nombre: row.prize_nombre, tipo: row.prize_tipo, veces: Number(row.veces) || 0 });
        premiosPorParticipante.set(row.participant_id, lista);
      }

      const totalRes = await env.DB.prepare(
        `SELECT COUNT(*) AS n FROM participants
         WHERE (? = '' OR nombre LIKE ? OR telefono LIKE ?)`
      )
        .bind(q, like, like)
        .first();

      const participantes = (res.results || []).map((p) => ({
        id: p.id,
        nombre: p.nombre,
        telefono: p.telefono,
        creado_en: p.creado_en,
        ultima_visita: p.ultima_visita,
        giros_disponibles: Math.max(0, Number(p.giros_disponibles) || 0),
        giros_totales: Number(p.giros_totales) || 0,
        premios_ganados: Number(p.premios_ganados) || 0,
        numeros: numerosPorParticipante.get(p.id) || [],
        premios: premiosPorParticipante.get(p.id) || [],
      }));

      return json({
        ok: true,
        total: Number(totalRes?.n) || 0,
        mostrados: participantes.length,
        participantes,
      });
    }

    if (request.method === 'PUT') {
      let body;
      try {
        body = await request.json();
      } catch {
        throw new ApiError(400, 'datos_invalidos', 'Datos inválidos.');
      }
      const id = Number(body?.id);
      if (!Number.isInteger(id) || id <= 0) {
        throw new ApiError(400, 'id_invalido', 'Comprador no encontrado.');
      }
      const actual = await env.DB.prepare('SELECT * FROM participants WHERE id = ?').bind(id).first();
      if (!actual) throw new ApiError(404, 'no_encontrado', 'El comprador ya no existe.');

      const nombre = limpiarNombre(body?.nombre);
      if (!nombre) throw new ApiError(400, 'nombre_invalido', 'El nombre debe tener entre 2 y 60 letras.');
      const telefono = normalizarTelefono(body?.telefono);
      if (!telefono) throw new ApiError(400, 'telefono_invalido', 'El teléfono debe tener entre 10 y 15 dígitos.');

      let giros = actual.giros_disponibles;
      if (body?.giros_disponibles !== undefined && body?.giros_disponibles !== null && body?.giros_disponibles !== '') {
        const g = Number(body.giros_disponibles);
        if (!Number.isInteger(g) || g < 0 || g > 1000) {
          throw new ApiError(400, 'giros_invalidos', 'Los giros disponibles deben ser un número entero entre 0 y 1000.');
        }
        giros = g;
      }

      const choque = await env.DB.prepare(
        'SELECT id FROM participants WHERE telefono = ? AND id != ?'
      )
        .bind(telefono, id)
        .first();
      if (choque) {
        throw new ApiError(409, 'telefono_duplicado', 'Ya existe otro comprador con ese teléfono.');
      }

      await env.DB.batch([
        env.DB.prepare(
          'UPDATE participants SET nombre = ?, telefono = ?, giros_disponibles = ? WHERE id = ?'
        ).bind(nombre, telefono, giros, id),
        env.DB.prepare(
          'UPDATE numbers SET nombre = ?, telefono = ? WHERE participant_id = ?'
        ).bind(nombre, telefono, id),
      ]);
      return json({ ok: true, id });
    }

    return methodNotAllowed(['GET', 'PUT']);
  } catch (err) {
    return toErrorResponse(err);
  }
}
