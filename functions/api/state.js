import {
  ensureSchema,
  getConfig,
  getPremiosRuleta,
  premiosPublicos,
  configPublica,
  liberarVencidos,
  conteoNumeros,
  json,
  participanteSesionIniciada,
  estadoParticipante,
  toErrorResponse,
  methodNotAllowed,
} from '../../lib/core.js';

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method !== 'GET') return methodNotAllowed(['GET']);
  try {
    await ensureSchema(env);
    const nowIso = new Date().toISOString();
    await liberarVencidos(env, nowIso);

    const [config, premios, conteo] = await Promise.all([
      getConfig(env),
      getPremiosRuleta(env),
      conteoNumeros(env),
    ]);

    const base = {
      ok: true,
      sesion: false,
      config: configPublica(config),
      premios: premiosPublicos(premios),
      conteo,
    };

    const payload = await participanteSesionIniciada(request, env);
    if (!payload) return json(base);

    const participante = await env.DB.prepare('SELECT * FROM participants WHERE id = ?')
      .bind(payload.pid)
      .first();
    if (!participante) return json(base);

    const estado = await estadoParticipante(env, participante, nowIso);
    return json({ ...base, sesion: true, ...estado });
  } catch (err) {
    return toErrorResponse(err);
  }
}
