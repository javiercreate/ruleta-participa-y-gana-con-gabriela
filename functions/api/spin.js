import {
  ApiError,
  ensureSchema,
  getConfig,
  dayKey,
  configPublica,
  json,
  participanteSesionIniciada,
  elegirPremio,
  toErrorResponse,
  methodNotAllowed,
} from '../../lib/core.js';

const PREMIOS_BUENOS = ['numero_gratis', 'producto_ropa', 'producto_cuidado', 'credito_hogar'];

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method !== 'POST') return methodNotAllowed(['POST']);
  try {
    await ensureSchema(env);
    const sesion = await participanteSesionIniciada(request, env);
    if (!sesion) {
      throw new ApiError(401, 'sin_sesion', 'Tu sesión terminó. Regístrate o aparta un número de nuevo.');
    }

    const config = await getConfig(env);
    const day = dayKey();
    const nowIso = new Date().toISOString();

    // Reclamo atómico del giro: solo avanza si aún tiene giros disponibles.
    const claim = await env.DB.prepare(
      `UPDATE participants
       SET giros_disponibles = giros_disponibles - 1
       WHERE id = ? AND giros_disponibles > 0`
    )
      .bind(sesion.pid)
      .run();

    if ((claim.meta?.changes || 0) !== 1) {
      const existe = await env.DB.prepare('SELECT id FROM participants WHERE id = ?')
        .bind(sesion.pid)
        .first();
      if (!existe) {
        throw new ApiError(401, 'sin_sesion', 'Tu sesión terminó. Regístrate o aparta un número de nuevo.');
      }
      throw new ApiError(409, 'sin_giros', 'No tienes giros disponibles. Cuando Gabriela confirme tu pago, ganarás tus giros.');
    }

    const participante = await env.DB.prepare('SELECT * FROM participants WHERE id = ?')
      .bind(sesion.pid)
      .first();
    if (!participante) {
      throw new ApiError(401, 'sin_sesion', 'Tu sesión terminó. Regístrate o aparta un número de nuevo.');
    }

    const decision = await elegirPremio(env, participante, config, day, nowIso);
    const premio = decision.premio;
    const esNada = premio.tipo === 'nada';
    const esRonda = premio.tipo === 'ronda';
    const esBueno = PREMIOS_BUENOS.includes(premio.tipo);
    const otorgado = esNada ? 0 : 1;

    const tareas = [
      env.DB.prepare(
        `INSERT INTO spins (participant_id, dia, prize_id, prize_nombre, prize_tipo, otorgado, creado_en)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).bind(sesion.pid, day, premio.id ?? null, premio.nombre, premio.tipo, otorgado, nowIso),
      env.DB.prepare(
        `UPDATE participants
         SET giros_totales = giros_totales + 1,
             premios_ganados = premios_ganados + ?,
             premio_bueno_en = ?,
             ultima_visita = ?
         WHERE id = ?`
      ).bind(
        otorgado,
        esBueno ? nowIso : participante.premio_bueno_en || null,
        nowIso,
        sesion.pid
      ),
    ];
    if (esRonda) {
      tareas.push(
        env.DB.prepare(
          'UPDATE participants SET giros_disponibles = giros_disponibles + 1 WHERE id = ?'
        ).bind(sesion.pid)
      );
    }
    await env.DB.batch(tareas);

    const final = await env.DB.prepare('SELECT giros_disponibles, giros_totales, premios_ganados FROM participants WHERE id = ?')
      .bind(sesion.pid)
      .first();
    const disponibles = Math.max(0, Number(final?.giros_disponibles) || 0);

    return json({
      ok: true,
      premio: {
        id: premio.id ?? null,
        nombre: premio.nombre,
        tipo: premio.tipo,
        otorgado,
      },
      indice: decision.indice,
      ruleta: decision.premios,
      giros: {
        disponibles,
        totales: Math.max(0, Number(final?.giros_totales) || 0),
        premios_ganados: Math.max(0, Number(final?.premios_ganados) || 0),
      },
      terminado: disponibles === 0,
      config: configPublica(config),
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
