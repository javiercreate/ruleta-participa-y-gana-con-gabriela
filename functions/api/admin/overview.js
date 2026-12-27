import {
  adminGuard,
  dayKey,
  getConfig,
  liberarVencidos,
  NUMERO_GRATIS_MAX_POR_100,
  json,
  toErrorResponse,
  methodNotAllowed,
} from '../../../lib/core.js';

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method !== 'GET') return methodNotAllowed(['GET']);
  try {
    await adminGuard(request, env);
    const day = dayKey();
    const nowIso = new Date().toISOString();
    await liberarVencidos(env, nowIso);

    const [config, premiosRes, winsRes, statsRes, ultimasRes, apartadosRes, sorteoRes] =
      await Promise.all([
        getConfig(env),
        env.DB.prepare(
          'SELECT id, nombre, tipo, peso, tope_diario, activo, orden FROM prizes ORDER BY orden ASC, id ASC'
        ).all(),
        env.DB.prepare(
          'SELECT prize_id, COUNT(*) AS n FROM spins WHERE dia = ? AND otorgado = 1 GROUP BY prize_id'
        )
          .bind(day)
          .all(),
        env.DB.prepare(
          `SELECT
             (SELECT COUNT(*) FROM participants) AS participantes,
             (SELECT COUNT(*) FROM numbers WHERE estado = 'vendido') AS vendidos,
             (SELECT COUNT(*) FROM numbers WHERE estado = 'apartado') AS apartados,
             (SELECT COUNT(*) FROM numbers WHERE estado = 'libre') AS libres,
             (SELECT COUNT(*) FROM spins WHERE dia = ?) AS giros_hoy,
             (SELECT COUNT(*) FROM spins WHERE dia = ? AND otorgado = 1 AND prize_tipo != 'nada') AS premios_hoy`
        )
          .bind(day, day)
          .all(),
        env.DB.prepare(
          "SELECT COUNT(*) AS n FROM (SELECT prize_tipo FROM spins WHERE otorgado = 1 ORDER BY id DESC LIMIT 100) WHERE prize_tipo = 'numero_gratis'"
        ).first(),
        env.DB.prepare(
          `SELECT numero, nombre, telefono, apartado_en, expira_en
           FROM numbers WHERE estado = 'apartado'
           ORDER BY expira_en ASC`
        ).all(),
        env.DB.prepare("SELECT value FROM config WHERE key = 'ultimo_sorteo'").first(),
      ]);

    const wins = new Map();
    for (const row of winsRes.results || []) wins.set(row.prize_id, Number(row.n) || 0);

    const premios = premiosRes.results || [];
    const totalPesosActivos = premios
      .filter((p) => p.activo && p.tipo !== 'nada')
      .reduce((acc, p) => acc + Math.max(0, Number(p.peso) || 0), 0);
    const pesosConNada = premios
      .filter((p) => p.activo)
      .reduce((acc, p) => acc + Math.max(0, Number(p.peso) || 0), 0);

    const stats = statsRes.results?.[0] || {};
    const vendidos = Number(stats.vendidos) || 0;
    const precio = config.precio_numero;

    const pendientes = (apartadosRes.results || []).map((r) => ({
      numero: r.numero,
      nombre: r.nombre,
      telefono: r.telefono,
      apartado_en: r.apartado_en,
      expira_en: r.expira_en,
      restante_ms: r.expira_en ? Math.max(0, Date.parse(r.expira_en) - Date.parse(nowIso)) : 0,
    }));

    let ultimoSorteo = null;
    try {
      if (sorteoRes?.value) ultimoSorteo = JSON.parse(sorteoRes.value);
    } catch {
      ultimoSorteo = null;
    }

    return json({
      ok: true,
      dia: day,
      config,
      premios: premios.map((p) => {
        const peso = Math.max(0, Number(p.peso) || 0);
        let probabilidad = 0;
        if (pesosConNada > 0 && p.activo) probabilidad = (peso / pesosConNada) * 100;
        return {
          ...p,
          ganados_hoy: wins.get(p.id) || 0,
          probabilidad,
          probabilidad_sin_nada:
            p.tipo === 'nada' || !p.activo || totalPesosActivos <= 0
              ? 0
              : (peso / totalPesosActivos) * 100,
        };
      }),
      stats: {
        participantes: Number(stats.participantes) || 0,
        vendidos,
        apartados: Number(stats.apartados) || 0,
        libres: Number(stats.libres) || 0,
        total: 1000,
        precio_numero: precio,
        ingresos: precio === null ? null : Math.round(vendidos * precio * 100) / 100,
        giros_hoy: Number(stats.giros_hoy) || 0,
        premios_hoy: Number(stats.premios_hoy) || 0,
        numeros_gratis_ultimas_100: Number(ultimasRes?.n) || 0,
        limite_numero_gratis_100: NUMERO_GRATIS_MAX_POR_100,
      },
      pendientes,
      ultimo_sorteo: ultimoSorteo,
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
