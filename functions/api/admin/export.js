import {
  adminGuard,
  dayKey,
  TZ,
  toErrorResponse,
  methodNotAllowed,
} from '../../../lib/core.js';

function formatoFecha(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('es-VE', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t)?.value || '';
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}`;
}

function csvCell(value) {
  let s = String(value ?? '');
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}

export async function onRequest(context) {
  const { request, env } = context;
  if (request.method !== 'GET') return methodNotAllowed(['GET']);
  try {
    await adminGuard(request, env);
    const day = dayKey();

    const res = await env.DB.prepare(
      `SELECT p.id, p.nombre, p.telefono, p.creado_en, p.ultima_visita,
              p.giros_disponibles, p.giros_totales, p.premios_ganados
       FROM participants p
       ORDER BY p.creado_en ASC`
    ).all();

    const numerosRes = await env.DB.prepare(
      `SELECT participant_id, numero, estado, origen
       FROM numbers
       WHERE participant_id IS NOT NULL AND estado != 'libre'
       ORDER BY participant_id, numero ASC`
    ).all();
    const numerosPorParticipante = new Map();
    for (const row of numerosRes.results || []) {
      const lista = numerosPorParticipante.get(row.participant_id) || [];
      lista.push(row.estado === 'vendido' ? String(row.numero) : '#' + row.numero + ' (apartado)');
      numerosPorParticipante.set(row.participant_id, lista);
    }

    const premiosRes = await env.DB.prepare(
      `SELECT participant_id, prize_nombre, COUNT(*) AS veces
       FROM spins
       WHERE otorgado = 1 AND prize_tipo != 'nada'
       GROUP BY participant_id, prize_nombre
       ORDER BY participant_id, prize_nombre`
    ).all();
    const premiosPorParticipante = new Map();
    for (const row of premiosRes.results || []) {
      const lista = premiosPorParticipante.get(row.participant_id) || [];
      lista.push(row.veces > 1 ? `${row.prize_nombre} (x${row.veces})` : row.prize_nombre);
      premiosPorParticipante.set(row.participant_id, lista);
    }

    const lineas = [
      [
        'Nombre',
        'Teléfono',
        'Fecha de registro',
        'Última visita',
        'Números de la rifa',
        'Giros disponibles',
        'Giros totales',
        'Premios ganados',
        'Premios',
      ]
        .map(csvCell)
        .join(','),
    ];
    for (const p of res.results || []) {
      lineas.push(
        [
          p.nombre,
          p.telefono,
          formatoFecha(p.creado_en),
          formatoFecha(p.ultima_visita),
          (numerosPorParticipante.get(p.id) || []).join(' | '),
          Number(p.giros_disponibles) || 0,
          Number(p.giros_totales) || 0,
          Number(p.premios_ganados) || 0,
          (premiosPorParticipante.get(p.id) || []).join(' | '),
        ]
          .map(csvCell)
          .join(',')
      );
    }

    const csv = '\uFEFF' + lineas.join('\r\n') + '\r\n';
    return new Response(csv, {
      status: 200,
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="compradores-gana-con-gabriela-${day}.csv"`,
        'cache-control': 'no-store',
      },
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}
