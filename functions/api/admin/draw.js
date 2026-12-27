import {
  ApiError,
  adminGuard,
  json,
  dayKey,
  toErrorResponse,
  methodNotAllowed,
} from '../../../lib/core.js';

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

// Sorteo final entre todos los números vendidos. Se elige en el servidor.
export async function onRequest(context) {
  const { request, env } = context;
  if (request.method !== 'POST') return methodNotAllowed(['POST']);
  try {
    await adminGuard(request, env);
    const res = await env.DB.prepare(
      "SELECT numero, nombre, telefono FROM numbers WHERE estado = 'vendido' ORDER BY numero ASC"
    ).all();
    const vendidos = res.results || [];
    if (!vendidos.length) {
      throw new ApiError(409, 'sin_vendidos', 'Todavía no hay números vendidos para hacer el sorteo.');
    }
    const ganador = vendidos[enteroAleatorio(vendidos.length)];
    const sorteo = {
      numero: ganador.numero,
      nombre: ganador.nombre,
      telefono: ganador.telefono,
      fecha: new Date().toISOString(),
    };
    await env.DB.prepare(
      "INSERT OR REPLACE INTO config (key, value) VALUES ('ultimo_sorteo', ?)"
    )
      .bind(JSON.stringify(sorteo))
      .run();
    return json({ ok: true, ganador: sorteo, total_vendidos: vendidos.length, dia: dayKey() });
  } catch (err) {
    return toErrorResponse(err);
  }
}
