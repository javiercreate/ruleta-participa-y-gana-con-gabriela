import {
  ApiError,
  adminGuard,
  getConfig,
  json,
  limpiarTexto,
  parsePrecio,
  normalizarWhatsapp,
  toErrorResponse,
  methodNotAllowed,
} from '../../../lib/core.js';

export async function onRequest(context) {
  const { request, env } = context;
  try {
    await adminGuard(request, env);

    if (request.method === 'GET') {
      return json({ ok: true, config: await getConfig(env) });
    }

    if (request.method !== 'PUT') return methodNotAllowed(['GET', 'PUT']);

    let body;
    try {
      body = await request.json();
    } catch {
      throw new ApiError(400, 'datos_invalidos', 'Datos inválidos.');
    }

    const negocio_nombre = String(body?.negocio_nombre ?? '').replace(/\s+/g, ' ').trim();
    const sorteo_texto = String(body?.sorteo_texto ?? '').replace(/\s+/g, ' ').trim();
    if (negocio_nombre.length < 1 || negocio_nombre.length > 80) {
      throw new ApiError(400, 'negocio_invalido', 'El nombre del negocio debe tener entre 1 y 80 caracteres.');
    }
    if (sorteo_texto.length < 1 || sorteo_texto.length > 80) {
      throw new ApiError(400, 'sorteo_invalido', 'El nombre del sorteo debe tener entre 1 y 80 caracteres.');
    }

    const rifa_premio = limpiarTexto(body?.rifa_premio, 160);
    const datos_pago = limpiarTexto(body?.datos_pago, 1200);

    const precioRaw = String(body?.precio_numero ?? '').trim();
    let precio = null;
    if (precioRaw !== '') {
      precio = parsePrecio(precioRaw);
      if (precio === null) {
        throw new ApiError(400, 'precio_invalido', 'El precio del número debe ser un número mayor o igual a 0, o quedar vacío.');
      }
    }

    const whatsappRaw = String(body?.whatsapp ?? '').trim();
    let whatsapp = '';
    if (whatsappRaw !== '') {
      const normalizado = normalizarWhatsapp(whatsappRaw);
      if (!normalizado) {
        throw new ApiError(400, 'whatsapp_invalido', 'Escribe un número de WhatsApp válido (solo números, 10 a 15 dígitos).');
      }
      whatsapp = normalizado;
    }

    const ahora = new Date().toISOString();
    const entradas = {
      negocio_nombre,
      sorteo_texto,
      rifa_premio,
      precio_numero: precio === null ? '' : String(precio),
      datos_pago,
      whatsapp,
      actualizado_en: ahora,
    };
    await env.DB.batch(
      Object.entries(entradas).map(([key, value]) =>
        env.DB.prepare('INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)').bind(key, value)
      )
    );

    return json({ ok: true, config: await getConfig(env) });
  } catch (err) {
    return toErrorResponse(err);
  }
}
