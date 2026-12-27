import {
  ensureSchema,
  getConfig,
  getPremiosRuleta,
  premiosPublicos,
  configPublica,
  json,
  toErrorResponse,
  methodNotAllowed,
} from '../../lib/core.js';

// Lista pública de premios y datos públicos (sin probabilidades ni topes).
export async function onRequest(context) {
  const { request, env } = context;
  if (request.method !== 'GET') return methodNotAllowed(['GET']);
  try {
    await ensureSchema(env);
    const [config, premios] = await Promise.all([getConfig(env), getPremiosRuleta(env)]);
    return json({
      ok: true,
      config: configPublica(config),
      premios: premiosPublicos(premios),
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
