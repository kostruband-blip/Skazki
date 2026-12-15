// POST /api/v1/analytics/events — приём продуктовых событий (ЭТАП 9, MASTER §9.1).
// Приватность конструктивно: принимаются ТОЛЬКО коды каталога (событие/язык/тема);
// идентификаторы и свободный текст отклоняются/отбрасываются; логирования тела нет.
import { validateAnalyticsBatch, recordAnalytics } from '../../../../../server/analytics/service';
import { requireDb, isDb, jsonError, jsonOk } from '../../../../../server/auth/http';

const MAX_BODY_BYTES = 8 * 1024;

export async function POST(req: Request): Promise<Response> {
  const db = requireDb();
  if (!isDb(db)) return db;
  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) return jsonError('validation', 'Слишком большой payload.', 413);
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return jsonError('validation', 'Некорректный JSON.', 400);
  }
  const body = (parsed ?? {}) as Record<string, unknown>;
  const batch = validateAnalyticsBatch(body.events);
  if (!batch.ok) return jsonError('validation', batch.error, 400);
  const saved = await recordAnalytics(db, batch.values);
  return jsonOk({ ok: true, saved });
}
