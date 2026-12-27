import {
  ensureSchema,
  liberarVencidos,
  estadosNumeros,
  conteoNumeros,
  json,
  methodNotAllowed,
  toErrorResponse,
} from '../../lib/core.js';

// Estado público de los 1000 números. No expone nombres ni teléfonos.
export async function onRequest(context) {
  const { request, env } = context;
  if (request.method !== 'GET') return methodNotAllowed(['GET']);
  try {
    await ensureSchema(env);
    await liberarVencidos(env);
    const [estados, conteo] = await Promise.all([estadosNumeros(env), conteoNumeros(env)]);
    return json({ ok: true, estados, conteo });
  } catch (err) {
    return toErrorResponse(err);
  }
}
